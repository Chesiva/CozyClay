import { useContext, useState } from "react";
import { FiKey, FiSend } from "react-icons/fi";
import { AppContext } from "../app-context.js";
import { ko } from "../locale.js";
import { useStudioShell } from "../shell/studio-shell-context.js";
import { runGeminiTurn } from "./gemini-mobile-agent.js";

const KEY_STORAGE = "cozyclay.gemini.key.v1";
const MODEL_STORAGE = "cozyclay.gemini.model.v1";
const DEFAULT_MODEL = "gemini-2.5-flash-lite";

function readStored(key, fallback) {
	try { return globalThis.localStorage?.getItem(key) || fallback; } catch { return fallback; }
}

export default function MobileGeminiAgent() {
	const app = useContext(AppContext);
	const shell = useStudioShell();
	const [apiKey, setApiKey] = useState(() => readStored(KEY_STORAGE, ""));
	const [model, setModel] = useState(() => readStored(MODEL_STORAGE, DEFAULT_MODEL));
	const [showKey, setShowKey] = useState(() => !readStored(KEY_STORAGE, ""));
	const [prompt, setPrompt] = useState("");
	const [busy, setBusy] = useState(false);
	const [messages, setMessages] = useState([]);
	const [history, setHistory] = useState([]);

	function saveConfig(nextKey, nextModel) {
		try {
			globalThis.localStorage?.setItem(KEY_STORAGE, nextKey.trim());
			globalThis.localStorage?.setItem(MODEL_STORAGE, nextModel.trim() || DEFAULT_MODEL);
		} catch { /* ignore storage errors */ }
	}

	async function send(event) {
		event.preventDefault();
		const text = prompt.trim();
		if (!text || busy) return;
		if (!apiKey.trim()) {
			setShowKey(true);
			setMessages((m) => [...m, { role: "error", text: ko("Enter your Google AI Studio Gemini API key first.", "Gemini API 키를 먼저 입력하세요.") }]);
			return;
		}
		saveConfig(apiKey, model);
		setPrompt("");
		setBusy(true);
		setMessages((m) => [...m, { role: "user", text }]);
		try {
			const res = await runGeminiTurn({ apiKey: apiKey.trim(), model: model.trim() || DEFAULT_MODEL, prompt: text, history, app, shell });
			setHistory(res.history);
			setMessages((m) => [...m, { role: "assistant", text: res.reply }]);
		} catch (error) {
			setMessages((m) => [...m, { role: "error", text: String(error?.message || error) }]);
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="agent-state-card" data-agent-card="mobile-gemini" style={{ display: "flex", flexDirection: "column", gap: 8, textAlign: "left" }}>
			<div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
				<strong style={{ fontSize: 13 }}>Gemini AI Agent</strong>
				<button type="button" className="agent-ghost-button" onClick={() => setShowKey((v) => !v)} style={{ minHeight: 32, padding: "0 10px" }}>
					<FiKey size={12} aria-hidden="true" /> {apiKey ? (showKey ? "Hide Key" : "API Key") : "Set Key"}
				</button>
			</div>
			{showKey && (
				<div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
					<input
						type="password"
						value={apiKey}
						onChange={(e) => { setApiKey(e.target.value); saveConfig(e.target.value, model); }}
						placeholder="Google AI Studio API Key (AIza...)"
						style={{ minHeight: 36, padding: "6px 10px", borderRadius: 8, border: "1px solid var(--line2)", background: "var(--surface-0)", color: "var(--text-1)", fontSize: 13 }}
					/>
					<input
						type="text"
						value={model}
						onChange={(e) => { setModel(e.target.value); saveConfig(apiKey, e.target.value); }}
						placeholder="Model ID (e.g. gemini-2.5-flash-lite)"
						style={{ minHeight: 36, padding: "6px 10px", borderRadius: 8, border: "1px solid var(--line2)", background: "var(--surface-0)", color: "var(--text-1)", fontSize: 12 }}
					/>
				</div>
			)}
			{messages.length > 0 && (
				<div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 160, overflowY: "auto", fontSize: 12.5 }}>
					{messages.map((msg, i) => (
						<div key={i} style={{ padding: "6px 8px", borderRadius: 8, background: msg.role === "user" ? "var(--surface-active)" : "var(--surface-0)", color: msg.role === "error" ? "#ef4444" : "var(--text-1)" }}>
							{msg.text}
						</div>
					))}
				</div>
			)}
			<form onSubmit={send} style={{ display: "flex", gap: 6 }}>
				<input
					type="text"
					value={prompt}
					onChange={(e) => setPrompt(e.target.value)}
					placeholder="Ask Gemini (e.g. Add a character and walk)…"
					disabled={busy}
					style={{ flex: 1, minWidth: 0, minHeight: 38, padding: "6px 10px", borderRadius: 10, border: "1px solid var(--line2)", background: "var(--surface-0)", color: "var(--text-1)", fontSize: 13 }}
				/>
				<button type="submit" className="agent-primary-button" disabled={busy || !prompt.trim()} style={{ minWidth: 40, minHeight: 38, padding: "0 12px" }}>
					<FiSend size={14} aria-hidden="true" />
				</button>
			</form>
		</div>
	);
}
