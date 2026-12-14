import { sampleMotionSpec } from "../motion/sample-motions.js";

const SYSTEM_PROMPT = `You are the CozyClay 3D Studio AI Agent running inside the mobile app.
Coordinate system: Y-up, metres, floor is y=0.
Use the provided tools to inspect the scene, add/update/delete 3D objects (cube, sphere, cylinder, cone, plane, torus), add characters, play sample motions (walk, back_flip), add camera shots, and frame the scene.
Always execute the requested 3D changes via tool calls, then reply concisely with what you built or changed.`;

const TOOLS = [{
	functionDeclarations: [
		{ name: "get_scene_state", description: "Read current objects, characters, and shots in the 3D scene." },
		{
			name: "add_object",
			description: "Add a 3D object to the scene.",
			parameters: {
				type: "OBJECT",
				properties: {
					kind: { type: "STRING", enum: ["cube", "sphere", "cylinder", "cone", "plane", "torus"] },
					name: { type: "STRING" },
					x: { type: "NUMBER" },
					y: { type: "NUMBER" },
					z: { type: "NUMBER" },
					scaleX: { type: "NUMBER" },
					scaleY: { type: "NUMBER" },
					scaleZ: { type: "NUMBER" },
					rx: { type: "NUMBER" },
					ry: { type: "NUMBER" },
					rz: { type: "NUMBER" },
					color: { type: "STRING", description: "Hex color like #ff6b4a" },
				},
				required: ["kind"],
			},
		},
		{
			name: "update_object",
			description: "Update an existing 3D object's position, rotation, scale, or color.",
			parameters: {
				type: "OBJECT",
				properties: {
					id: { type: "STRING" },
					x: { type: "NUMBER" },
					y: { type: "NUMBER" },
					z: { type: "NUMBER" },
					scaleX: { type: "NUMBER" },
					scaleY: { type: "NUMBER" },
					scaleZ: { type: "NUMBER" },
					rx: { type: "NUMBER" },
					ry: { type: "NUMBER" },
					rz: { type: "NUMBER" },
					color: { type: "STRING" },
				},
				required: ["id"],
			},
		},
		{
			name: "delete_object",
			description: "Delete an object by id.",
			parameters: { type: "OBJECT", properties: { id: { type: "STRING" } }, required: ["id"] },
		},
		{
			name: "add_character",
			description: "Add a 3D character to the scene.",
			parameters: {
				type: "OBJECT",
				properties: { name: { type: "STRING" }, x: { type: "NUMBER" }, z: { type: "NUMBER" }, ry: { type: "NUMBER" } },
			},
		},
		{
			name: "play_sample_motion",
			description: "Compile and play a sample motion (walk or back_flip) on a character.",
			parameters: {
				type: "OBJECT",
				properties: { characterId: { type: "STRING" }, motion: { type: "STRING", enum: ["walk", "back_flip"] } },
				required: ["motion"],
			},
		},
		{
			name: "add_camera_shot",
			description: "Add a camera shot cut on the timeline.",
			parameters: {
				type: "OBJECT",
				properties: { name: { type: "STRING" }, start: { type: "NUMBER" }, end: { type: "NUMBER" } },
			},
		},
		{ name: "frame_scene", description: "Frame all scene objects in the 3D viewport." },
	],
}];

async function runTool(name, args = {}, app, shell) {
	if (name === "get_scene_state") {
		return {
			objects: (app.storeDomain("objects").read() ?? []).map(({ id, name: n, kind, x, y, z, color }) => ({ id, name: n, kind, x, y, z, color })),
			characters: (app.storeDomain("cast").read() ?? []).map(({ id, name: n, model, x, z }) => ({ id, name: n, model, x, z })),
			shots: (app.storeDomain("shots").read() ?? []).map(({ id, name: n, start, end }) => ({ id, name: n, start, end })),
		};
	}
	if (name === "add_object") {
		const { kind = "cube", name: objName, x = 0, z = 0, ...patch } = args;
		const res = await app.bus.run("object.add", { kind, ...(objName ? { name: objName } : {}), placement: { x, z } });
		const id = res?.affectedIds?.[0];
		if (id && Object.keys(patch).length) await app.bus.run("object.update", { id, patch: { x, z, ...patch } });
		return { ok: Boolean(id), id };
	}
	if (name === "update_object") {
		const { id, ...patch } = args;
		const res = await app.bus.run("object.update", { id, patch });
		return { ok: Boolean(res?.ok ?? true), id };
	}
	if (name === "delete_object") {
		const res = await app.bus.run("object.delete", { id: args.id });
		return { ok: Boolean(res?.ok ?? true) };
	}
	if (name === "add_character") {
		const res = await app.bus.run("character.add", { character: { ...(args.name ? { name: args.name } : {}), x: args.x ?? 0, z: args.z ?? 0, ry: args.ry ?? 0 } });
		return { ok: Boolean(res?.ok ?? true), affectedIds: res?.affectedIds ?? [] };
	}
	if (name === "play_sample_motion") {
		const cast = app.storeDomain("cast").read() ?? [];
		const who = cast.find((c) => c.id === args.characterId) ?? cast.at(-1);
		if (!who) return { ok: false, error: "No character in scene. Add one first with add_character." };
		const spec = sampleMotionSpec(args.motion, who);
		const receipt = await app.bus.run("motion.compile", { characterId: who.id, spec, install: true });
		const frames = receipt?.output?.frames ?? receipt?.output?.take?.frames;
		if (Number.isFinite(frames) && frames > (shell?.tlFrameCount ?? 0)) await app.bus.run("shot.setTimeline", { frameCount: frames });
		shell?.setTlFrame?.(0);
		shell?.setTlPlaying?.(true);
		return { ok: Boolean(receipt?.ok), characterId: who.id, frames };
	}
	if (name === "add_camera_shot") {
		const res = await app.bus.run("shot.add", { ...(args.name ? { name: args.name } : {}), ...(args.start !== undefined ? { start: args.start } : {}), ...(args.end !== undefined ? { end: args.end } : {}) });
		return { ok: Boolean(res?.ok ?? true), affectedIds: res?.affectedIds ?? [] };
	}
	if (name === "frame_scene") {
		shell?.frameAll?.();
		return { ok: true };
	}
	return { ok: false, error: `Unknown tool: ${name}` };
}

export async function runGeminiTurn({ apiKey, model, prompt, history = [], app, shell }) {
	const contents = [
		...history,
		{ role: "user", parts: [{ text: prompt }] },
	];
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

	for (let step = 0; step < 6; step += 1) {
		const res = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
				contents,
				tools: TOOLS,
			}),
		});
		const data = await res.json();
		if (!res.ok) throw new Error(data?.error?.message || `Gemini API error (${res.status})`);
		const candidate = data?.candidates?.[0]?.content;
		if (!candidate?.parts?.length) throw new Error("Empty response from Gemini");
		contents.push(candidate);

		const calls = candidate.parts.filter((p) => p.functionCall);
		if (!calls.length) {
			const text = candidate.parts.map((p) => p.text || "").join("").trim();
			return { reply: text || "Done.", history: contents };
		}

		const responses = [];
		for (const part of calls) {
			const { name, args } = part.functionCall;
			const result = await runTool(name, args, app, shell);
			responses.push({ functionResponse: { name, response: { result } } });
		}
		contents.push({ role: "user", parts: responses });
	}
	return { reply: "Completed studio actions.", history: contents };
}
