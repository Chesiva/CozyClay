import * as THREE from "three";

const ORBIT_SENS = 0.006;
const PAN_SENS = 0.0018;
const PINCH_DOLLY_SENS = 0.015;
const MIN_ORBIT_RADIUS = 0.5;
const PITCH_LIMIT = Math.PI / 2 - 0.05;
const DRAG_THRESHOLD_SQ = 16;

function forwardFrom(yaw, pitch) {
	return new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(pitch, yaw, 0, "YXZ"));
}

function aimAt(from, target) {
	const dir = target.clone().sub(from);
	const horiz = Math.hypot(dir.x, dir.z);
	return {
		yaw: Math.atan2(-dir.x, -dir.z),
		pitch: THREE.MathUtils.clamp(Math.atan2(dir.y, horiz), -PITCH_LIMIT, PITCH_LIMIT),
	};
}

function pairMetrics(a, b) {
	const mx = (a.x + b.x) / 2;
	const my = (a.y + b.y) / 2;
	const dist = Math.hypot(a.x - b.x, a.y - b.y);
	return { mx, my, dist };
}

/**
 * Installs 1-finger orbit and 2-finger pan + pinch-zoom on the 3D canvas for touch pointers.
 */
export function installTouchCamera({ element, camRef, look, pivotRef, cameraLocked, announceNav, onCameraChange, scheduleInvalidate }) {
	const touches = new Map();
	let single = null;
	let pair = null;

	const resolvePivot = (cam) => {
		const supplied = pivotRef.current?.();
		if (supplied) return new THREE.Vector3(supplied.x, supplied.y, supplied.z);
		return cam.position.clone().addScaledVector(forwardFrom(look.current.yaw, look.current.pitch), 3);
	};

	const endTouch = (e) => {
		if (e.pointerType !== "touch") return;
		touches.delete(e.pointerId);
		if (touches.size < 2) pair = null;
		if (touches.size === 1) {
			const [id, pt] = touches.entries().next().value;
			const cam = camRef.current;
			single = { id, startX: pt.x, startY: pt.y, x: pt.x, y: pt.y, dragging: false, pivot: cam ? resolvePivot(cam) : null };
		} else if (touches.size === 0) {
			single = null;
			if (typeof window !== "undefined") window.__cozyclayCameraGesture = false;
		}
	};

	const onPointerDown = (e) => {
		if (e.pointerType !== "touch" || cameraLocked) return;
		touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (touches.size === 1) {
			const cam = camRef.current;
			single = { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, dragging: false, pivot: cam ? resolvePivot(cam) : null };
			pair = null;
		} else if (touches.size === 2) {
			const [a, b] = [...touches.values()];
			pair = pairMetrics(a, b);
			single = null;
			if (typeof window !== "undefined") window.__cozyclayCameraGesture = true;
			announceNav("pan");
		}
	};

	const onPointerMove = (e) => {
		if (e.pointerType !== "touch" || cameraLocked || !touches.has(e.pointerId)) return;
		touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
		const cam = camRef.current;
		if (!cam) return;

		if (touches.size >= 2 && pair) {
			const [a, b] = [...touches.values()];
			const next = pairMetrics(a, b);
			const dx = next.mx - pair.mx;
			const dy = next.my - pair.my;
			const ddist = next.dist - pair.dist;
			pair = next;

			const distance = Math.max(cam.position.distanceTo(resolvePivot(cam)), 1);
			const right = new THREE.Vector3(Math.cos(look.current.yaw), 0, -Math.sin(look.current.yaw));
			const up = new THREE.Vector3(0, 1, 0);
			cam.position.addScaledVector(right, -dx * PAN_SENS * distance);
			cam.position.addScaledVector(up, dy * PAN_SENS * distance);
			cam.position.addScaledVector(forwardFrom(look.current.yaw, look.current.pitch), ddist * PINCH_DOLLY_SENS);
			cam.position.y = Math.max(cam.position.y, 0.12);
			if (Math.abs(ddist) > 1.5) announceNav("dolly");
			onCameraChange.current?.();
			scheduleInvalidate();
			return;
		}

		if (touches.size === 1 && single && single.id === e.pointerId) {
			if (!single.dragging) {
				const movedSq = (e.clientX - single.startX) ** 2 + (e.clientY - single.startY) ** 2;
				if (movedSq < DRAG_THRESHOLD_SQ) return;
				single.dragging = true;
				if (typeof window !== "undefined") window.__cozyclayCameraGesture = true;
				announceNav("orbit");
			}
			const dx = e.clientX - single.x;
			const dy = e.clientY - single.y;
			single.x = e.clientX;
			single.y = e.clientY;

			const pivot = single.pivot ?? resolvePivot(cam);
			const offset = cam.position.clone().sub(pivot);
			const spherical = new THREE.Spherical().setFromVector3(offset);
			spherical.radius = Math.max(offset.length(), MIN_ORBIT_RADIUS);
			spherical.theta -= dx * ORBIT_SENS;
			spherical.phi = THREE.MathUtils.clamp(spherical.phi + dy * ORBIT_SENS, 0.08, Math.PI - 0.08);
			cam.position.copy(pivot).add(new THREE.Vector3().setFromSpherical(spherical));
			cam.position.y = Math.max(cam.position.y, 0.12);
			const angles = aimAt(cam.position, pivot);
			look.current.yaw = angles.yaw;
			look.current.pitch = angles.pitch;
			onCameraChange.current?.();
			scheduleInvalidate();
		}
	};

	element.addEventListener("pointerdown", onPointerDown);
	element.addEventListener("pointermove", onPointerMove);
	element.addEventListener("pointerup", endTouch);
	element.addEventListener("pointercancel", endTouch);
	window.addEventListener("pointerup", endTouch);
	window.addEventListener("pointercancel", endTouch);

	return () => {
		touches.clear();
		single = null;
		pair = null;
		element.removeEventListener("pointerdown", onPointerDown);
		element.removeEventListener("pointermove", onPointerMove);
		element.removeEventListener("pointerup", endTouch);
		element.removeEventListener("pointercancel", endTouch);
		window.removeEventListener("pointerup", endTouch);
		window.removeEventListener("pointercancel", endTouch);
	};
}
