// Companion chat: offline knowledge (which source it learns from; it asks when new knowledge is added), saved
// prompts (/commands) and the chat's settings (where answers show, coding requests, the global shortcut, the plan
// wait, spoken requests).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { parsePrompts, encodePrompts, savePrompt } from "../../../lib/companion/chat/prompts";
import type { ShowAt } from "../../../lib/companion/chat/settings";
import type { ChatCtl } from "./useCompanionChat";

const fileLabel = (f: string) => f.replace(/\.zim$/i, "").replace(/_/g, " ");

/** Library files on this PC (offline wikis). */
function useSources(): string[] {
  const [files, setFiles] = useState<string[]>([]);
  useEffect(() => {
    void invoke<{ owned: { file: string }[] }>("library_shelf").then((s) => setFiles((s.owned ?? []).map((o) => o.file))).catch(() => {});
  }, []);
  return files;
}

export function Knowledge(props: { c: ChatCtl }) {
  const { c } = props;
  const files = useSources();
  const known: string[] = (() => {
    try {
      return JSON.parse(c.cs.known || "[]");
    } catch {
      return [];
    }
  })();
  const fresh = c.loaded ? files.filter((f) => !known.includes(f)) : [];
  const pick = (v: string) => {
    void c.setChat("knowledge", v);
    void c.setChat("known", JSON.stringify(files));
  };
  return (
    <section className="cc-card" aria-label="Offline knowledge">
      <div className="sc-head"><b>Offline knowledge</b></div>
      {fresh.length > 0 && (
        <div className="sc-alert" role="status">
          <span>New offline knowledge: {fresh.map(fileLabel).join(", ")}. Which source should I learn from?</span>
          <div className="sc-row">
            {fresh.map((f) => <button key={f} className="sc-btn" onClick={() => pick(f)}>{fileLabel(f)}</button>)}
            <button className="sc-btn ghost" onClick={() => pick("all")}>All of it</button>
            <button className="sc-btn ghost" onClick={() => pick(c.cs.knowledge)}>Not now</button>
          </div>
        </div>
      )}
      <select className="input cc-in" value={c.cs.knowledge} onChange={(e) => pick(e.target.value)} aria-label="Learn from">
        <option value="">Don't use offline knowledge</option>
        <option value="all">All offline knowledge</option>
        {files.map((f) => <option key={f} value={f}>{fileLabel(f)}</option>)}
      </select>
      <small className="sc-muted">{c.cs.knowledge ? "Answers check your offline library first and show the passages used." : files.length ? "Pick a source to answer from your offline library first." : "Add wikis on the Library page to answer offline."}</small>
    </section>
  );
}

export function Prompts(props: { c: ChatCtl; onRun: (text: string) => void }) {
  const { c } = props;
  const list = parsePrompts(c.cs.prompts);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const add = () => {
    const next = savePrompt(list, name, text);
    if (!next) return setErr("Use a short name (letters, digits, dashes) that isn't a built-in like /web.");
    void c.setChat("prompts", encodePrompts(next));
    setName("");
    setText("");
    setErr("");
  };
  return (
    <section className="cc-card" aria-label="Saved prompts">
      <div className="sc-head"><b>Saved prompts</b><span className="grow" /><small className="sc-muted">type /name in the box</small></div>
      <div className="cc-prompts">
        {list.map((p) => (
          <div key={p.name} className="cc-prompt">
            <button className="sc-ico" onClick={() => props.onRun(`/${p.name}`)} title={p.text}>/{p.name}</button>
            <span className="sc-jt">{p.text}</span>
            <button className="sc-link" onClick={() => void c.setChat("prompts", encodePrompts(list.filter((x) => x.name !== p.name)))} aria-label={`Remove /${p.name}`}>✕</button>
          </div>
        ))}
      </div>
      <div className="cc-addp">
        <input className="input cc-in" value={name} onChange={(e) => setName(e.target.value)} placeholder="name" aria-label="Prompt name" />
        <input className="input cc-in grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="What it asks ({input} = words after the command)" aria-label="Prompt text" />
        <button className="sc-btn" disabled={!name.trim() || !text.trim()} onClick={add}>Save</button>
      </div>
      {err && <small className="tone-warn">{err}</small>}
    </section>
  );
}

const SHOW: [keyof ShowAt, string][] = [
  ["page", "This chat (opens it for the Companion page's line)"],
  ["bubble", "The companion's bubble and voice"],
  ["app", "The app it came from (AI Chat)"],
  ["stage", "The companion acts it out"],
];

export function Options(props: { c: ChatCtl }) {
  const { c } = props;
  const s = c.cs;
  return (
    <section className="cc-card" aria-label="Chat settings">
      <div className="sc-head"><b>Settings</b></div>
      <div className="cc-opt">
        <span>Answers to spoken and desktop requests show in</span>
        {SHOW.map(([k, label]) => (
          <label key={k} className="cc-check">
            <input type="checkbox" checked={s.show[k]} onChange={(e) => void c.setChat("show", { ...s.show, [k]: e.target.checked })} /> {label}
          </label>
        ))}
      </div>
      <label className="cc-opt">
        <span>Coding requests</span>
        <select className="input cc-in" value={s.coding} onChange={(e) => void c.setChat("coding", e.target.value as "session" | "ask")} aria-label="Coding requests">
          <option value="session">Start or continue a Code session in the right project</option>
          <option value="ask">Ask which project and tool first</option>
        </select>
      </label>
      <label className="cc-opt">
        <span>Global shortcut (Quick entry's key)</span>
        <select className="input cc-in" value={s.box} onChange={(e) => void c.setChat("box", e.target.value as "companion" | "quick")} aria-label="Global shortcut">
          <option value="companion">Opens a small box next to the companion (while it's on)</option>
          <option value="quick">Opens Quick entry as before</option>
        </select>
      </label>
      <label className="cc-opt">
        <span>Plans wait {s.planSecs ? `${s.planSecs} s` : "no time (run at once)"} for a change</span>
        <input type="range" min={0} max={10} step={1} value={s.planSecs} onChange={(e) => void c.setChat("planSecs", Number(e.target.value))} aria-label="Plan wait seconds" />
      </label>
      <label className="cc-check">
        <input type="checkbox" checked={s.voice} onChange={(e) => void c.setChat("voice", e.target.checked)} /> Spoken requests and the desktop companion's box use this chat
      </label>
    </section>
  );
}
