/** Returns true when running on a touch/mobile device or inside Capacitor native shell. */
export function isMobileTouch() {
	if (typeof window === "undefined") return false;
	if (window.Capacitor?.isNativePlatform?.()) return true;
	return Boolean(window.matchMedia?.("(pointer: coarse)")?.matches || window.matchMedia?.("(max-width: 768px)")?.matches);
}
