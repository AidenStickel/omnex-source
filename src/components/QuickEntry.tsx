// 5.9: quick entry over any app. A small box on top of whatever you're doing (Ctrl+Alt+Space by default).
// The screen and the window you were in are captured before it opens; tick them to attach.
// Enter sends the question to a new chat in Omnex; Escape closes.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";

interface Shots { screen?: { path: string }; window?: { path: string; title: string; app: string } }

function initialShots(): Shots {
  try {
    return JSON.parse(new URLSearchParams(window.location.search).get("shots") ?? "{}") as Shots;
  } catch {
    return {};
  }
}

export function QuickEntry() {
  const [shots, setShots] = useState<Shots>(initialShots);
  const [text, setText] = useState("");
  const [useWindow, setUseWindow] = useState(false);
  const [useScreen, setUseScreen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    document.documentElement.classList.add("quick-mode");
    box.current?.focus();
    const un = listen<Shots>("omnex://quick-captured", (e) => {
      setShots(e.payload ?? {});
      setUseWindow(false);
      setUseScreen(false);
      setErr(null);
      window.setTimeout(() => box.current?.focus(), 30);
    });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && void invoke("quick_hide");
    window.addEventListener("keydown", esc);
    const blur = () => void invoke("quick_hide");
    window.addEventListener("blur", blur);
    return () => { void un.then((f) => f()); window.removeEventListener("keydown", esc); window.removeEventListener("blur", blur); };
  }, []);
  const send = () => {
    const pictures = [useWindow && shots.window?.path, useScreen && shots.screen?.path].filter((p): p is string => !!p);
    invoke("quick_send", { text, pictures, modelKey: null })
      .then(() => { setText(""); setUseWindow(false); setUseScreen(false); })
      .catch((e) => setErr(errorText(e)));
  };
  return (
    <div className="quick-entry" data-tauri-drag-region>
      <div className="qe-head" data-tauri-drag-region>
        <span className="qe-logo" aria-hidden>⬡</span>
        <span className="muted small" data-tauri-drag-region>Ask Omnex · Enter to send · Esc to close</span>
      </div>
      <textarea
        ref={box}
        className="qe-input"
        value={text}
        rows={2}
        placeholder="Ask anything about what you're doing…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
        aria-label="Question"
      />
      <div className="qe-row">
        {shots.window && (
          <label className={"qe-chip" + (useWindow ? " on" : "")} title={shots.window.title}>
            <input type="checkbox" checked={useWindow} onChange={(e) => setUseWindow(e.target.checked)} /> 🪟 {shots.window.app || "Window"}: {shots.window.title.slice(0, 40) || "window"}
          </label>
        )}
        {shots.screen && (
          <label className={"qe-chip" + (useScreen ? " on" : "")}>
            <input type="checkbox" checked={useScreen} onChange={(e) => setUseScreen(e.target.checked)} /> 🖥 Whole screen
          </label>
        )}
        <span className="grow" />
        <button className="btn btn-primary btn-sm" disabled={!text.trim() && !useWindow && !useScreen} onClick={send}>Ask ↵</button>
      </div>
      {err && <div className="small tone-warn">{err}</div>}
    </div>
  );
}
