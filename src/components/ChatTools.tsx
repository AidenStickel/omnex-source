// 5.9: chat tools. Tone buttons and grammar for your draft, Translate on answers, export a chat
// (Markdown or PDF), and slash commands in the message box.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, type Message } from "../lib/api";
import { toolModel } from "../lib/smartTool";

const LANGS = ["English", "Spanish", "French", "German", "Italian", "Portuguese", "Dutch", "Polish", "Ukrainian", "Russian", "Arabic", "Hindi", "Chinese (Simplified)", "Japanese", "Korean", "Vietnamese", "Turkish"];
const lastLang = () => { try { return localStorage.getItem("omnex.translateTo") || "English"; } catch { return "English"; } };
const saveLang = (l: string) => { try { localStorage.setItem("omnex.translateTo", l); } catch { /* ignore */ } };

// 5.12 (CHAT-04): the chat's id goes along, so an offline-only project keeps the rewrite on local models.
// 2026-12-28: Smart pick is resolved to a real local model first (lib/smartTool.ts).
export const textTool = async (op: string, text: string, providerId: string, model: string, lang?: string, conversationId?: string | null) => {
  const m = await toolModel(providerId, model, text);
  return invoke<string>("text_tool", { op, text, lang: lang ?? null, providerId: m.providerId, model: m.model, conversationId: conversationId ?? null });
};

/** "Aa" next to the message box: rewrite your draft. */
export function TextToolsMenu(props: { text: string; providerId: string; model: string; conversationId?: string | null; onResult: (t: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [lang, setLang] = useState(lastLang);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const run = (op: string) => {
    setBusy(op);
    setErr(null);
    textTool(op, props.text, props.providerId, props.model, op === "translate" ? lang : undefined, props.conversationId)
      .then((t) => { props.onResult(t); setOpen(false); })
      .catch((e) => setErr(errorText(e)))
      .finally(() => setBusy(null));
  };
  return (
    <div className="tt-wrap" ref={ref}>
      <button className={"btn btn-ghost" + (open ? " btn-active" : "")} onClick={() => setOpen((v) => !v)} disabled={props.disabled || !props.text.trim()} title="Fix grammar, change the tone or translate your message" aria-label="Writing tools">Aa</button>
      {open && (
        <div className="tt-menu" role="menu">
          {[["fix", "Fix grammar"], ["formal", "More formal"], ["friendly", "Friendlier"], ["shorter", "Shorter"], ["longer", "Longer"]].map(([op, label]) => (
            <button key={op} role="menuitem" disabled={!!busy} onClick={() => run(op)}>{busy === op ? "Working…" : label}</button>
          ))}
          <div className="tt-translate">
            <select value={lang} onChange={(e) => { setLang(e.target.value); saveLang(e.target.value); }} aria-label="Language">
              {LANGS.map((l) => <option key={l}>{l}</option>)}
            </select>
            <button disabled={!!busy} onClick={() => run("translate")}>{busy === "translate" ? "Working…" : "Translate"}</button>
          </div>
          {err && <div className="small tone-warn">{err}</div>}
          <div className="muted small">Uses {props.model}.</div>
        </div>
      )}
    </div>
  );
}

/** "Translate" on an answer: shows the translation under it. */
export function TranslateButton(props: { text: string; providerId: string; model: string; conversationId?: string | null }) {
  const [out, setOut] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lang, setLang] = useState(lastLang);
  const [pick, setPick] = useState(false);
  const go = (l: string) => {
    setPick(false);
    setBusy(true);
    saveLang(l);
    setLang(l);
    textTool("translate", props.text, props.providerId, props.model, l, props.conversationId).then(setOut).catch((e) => setOut(`(${errorText(e)})`)).finally(() => setBusy(false));
  };
  return (
    <>
      <button className="link-btn" onClick={() => setPick((v) => !v)} title="Translate this answer" disabled={busy}>{busy ? "…" : "🌐 Translate"}</button>
      {pick && (
        <select className="select tt-inline" autoFocus value={lang} onChange={(e) => go(e.target.value)} onBlur={() => setPick(false)} aria-label="Translate to">
          {LANGS.map((l) => <option key={l}>{l}</option>)}
        </select>
      )}
      {out && (
        <div className="tt-result">
          <div className="muted small row"><span className="grow">Translated to {lang}</span><button className="link-btn" onClick={() => setOut(null)}>✕</button></div>
          <div className="tt-text">{out}</div>
        </div>
      )}
    </>
  );
}

// ---------- export ----------

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function chatMarkdown(title: string, messages: Message[]): string {
  const lines = [`# ${title}`, "", `_Exported from Omnex on ${new Date().toLocaleString()}_`, ""];
  for (const m of messages) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    lines.push(m.role === "user" ? "## You" : `## ${m.model ?? "AI"}`, "", m.content.trim(), "");
    if (m.attachments.length) lines.push(`_Attached: ${m.attachments.map((a) => a.name).join(", ")}_`, "");
  }
  return lines.join("\n");
}

/** Saves a chat as Markdown or PDF where you choose. Returns the path, or null when cancelled. */
export async function exportChat(title: string, messages: Message[], kind: "md" | "pdf"): Promise<string | null> {
  const safe = title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 80) || "Chat";
  if (kind === "md") {
    return invoke<string | null>("file_save_as", { name: `${safe}.md`, base64: toBase64(new TextEncoder().encode(chatMarkdown(title, messages))) });
  }
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 48;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const bottom = doc.internal.pageSize.getHeight() - margin;
  let y = margin;
  const write = (text: string, size: number, bold = false, gap = 6) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    // jsPDF's built-in fonts cover Latin text; other characters are replaced so the PDF still opens.
    const clean = text.replace(/[^\u0009\u000A -ÿ–—‘’“”•…]/g, "?");
    for (const line of doc.splitTextToSize(clean, width) as string[]) {
      if (y + size > bottom) { doc.addPage(); y = margin; }
      doc.text(line, margin, y + size);
      y += size * 1.35;
    }
    y += gap;
  };
  write(title, 18, true, 4);
  write(`Exported from Omnex on ${new Date().toLocaleString()}`, 9, false, 14);
  for (const m of messages) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    write(m.role === "user" ? "You" : m.model ?? "AI", 11, true, 2);
    write(m.content.trim(), 10.5, false, 12);
  }
  return invoke<string | null>("file_save_as", { name: `${safe}.pdf`, base64: toBase64(new Uint8Array(doc.output("arraybuffer"))) });
}

// ---------- slash commands ----------

export interface Slash { cmd: string; args?: string; help: string }
export const SLASH: Slash[] = [
  { cmd: "/web", help: "Research the web for the next message" },
  { cmd: "/deep", help: "Deep research with a cited report" },
  { cmd: "/image", help: "Make a picture from the next message" },
  { cmd: "/code", help: "Code & files: run code, charts, Word/Excel/PowerPoint/PDF" },
  { cmd: "/new", help: "Start a new chat" },
  { cmd: "/share", help: "Share this chat by link" },
  { cmd: "/export", args: "md | pdf", help: "Save this chat as Markdown or PDF" },
  { cmd: "/fix", args: "text", help: "Fix the grammar of the text after it" },
  { cmd: "/formal", args: "text", help: "Make the text more formal" },
  { cmd: "/friendly", args: "text", help: "Make the text friendlier" },
  { cmd: "/shorter", args: "text", help: "Make the text shorter" },
  { cmd: "/translate", args: "language: text", help: "Translate the text (e.g. /translate Spanish: hello)" },
  { cmd: "/summary", help: "Show this chat's summary" },
];

/** Parses "/cmd rest" into the command and the rest (pure, for tests). */
export function parseSlash(input: string): { cmd: string; rest: string } | null {
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(input.trim());
  return m ? { cmd: `/${m[1].toLowerCase()}`, rest: (m[2] ?? "").trim() } : null;
}

/** The menu shown while you type a slash command. */
export function SlashMenu(props: { input: string; onPick: (cmd: string) => void }) {
  const p = parseSlash(props.input);
  if (!p || props.input.includes("\n")) return null;
  const typed = props.input.trim().split(/\s/)[0].toLowerCase();
  const list = SLASH.filter((s) => s.cmd.startsWith(typed));
  if (!list.length || (list.length === 1 && list[0].cmd === typed && props.input.includes(" "))) return null;
  return (
    <div className="slash-menu" role="listbox" aria-label="Commands">
      {list.map((s) => (
        <button key={s.cmd} role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); props.onPick(s.cmd); }}>
          <b>{s.cmd}</b>{s.args && <span className="muted"> {s.args}</span>} <span className="muted small">{s.help}</span>
        </button>
      ))}
    </div>
  );
}
