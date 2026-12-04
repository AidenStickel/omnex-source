// 5.9: note formatting. Markdown in notes: a small toolbar (bold, italic, heading, list, checklist,
// quote, code, link) that wraps the selection, and a Preview that draws it. Stored as plain Markdown,
// so the phone and older versions still read it.
import { useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { MiniMarkdown } from "../lib/miniMarkdown";

type Tool = { id: string; label: string; title: string; wrap?: [string, string]; line?: string };
const TOOLS: Tool[] = [
  { id: "b", label: "B", title: "Bold (Ctrl+B)", wrap: ["**", "**"] },
  { id: "i", label: "I", title: "Italic (Ctrl+I)", wrap: ["*", "*"] },
  { id: "h", label: "H", title: "Heading", line: "## " },
  { id: "ul", label: "•", title: "Bullet list", line: "- " },
  { id: "todo", label: "☐", title: "Checklist item", line: "- [ ] " },
  { id: "q", label: "❝", title: "Quote", line: "> " },
  { id: "code", label: "</>", title: "Code", wrap: ["`", "`"] },
  { id: "link", label: "🔗", title: "Link", wrap: ["[", "](https://)"] },
];

/** Applies a tool to the text and selection (pure, for tests). Returns the new text and selection. */
export function applyTool(text: string, start: number, end: number, t: Pick<Tool, "wrap" | "line">): { text: string; start: number; end: number } {
  if (t.wrap) {
    const [a, b] = t.wrap;
    const sel = text.slice(start, end);
    return { text: text.slice(0, start) + a + sel + b + text.slice(end), start: start + a.length, end: end + a.length };
  }
  const prefix = t.line ?? "";
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = text.indexOf("\n", end) === -1 ? text.length : text.indexOf("\n", end);
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const all = lines.every((l) => l.startsWith(prefix));
  const next = lines.map((l) => (all ? l.slice(prefix.length) : prefix + l)).join("\n");
  const delta = next.length - (lineEnd - lineStart);
  return { text: text.slice(0, lineStart) + next + text.slice(lineEnd), start: Math.max(lineStart, start + (all ? -prefix.length : prefix.length)), end: end + delta };
}

export function NoteEditor(props: { value: string; onChange: (v: string) => void }) {
  const [preview, setPreview] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const use = (t: Tool) => {
    const el = ta.current;
    if (!el) return;
    const r = applyTool(props.value, el.selectionStart, el.selectionEnd, t);
    props.onChange(r.text);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(r.start, r.end); });
  };
  return (
    <div className="note-editor">
      <div className="note-tools" role="toolbar" aria-label="Formatting">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className={`note-tool nt-${t.id}`} title={t.title} disabled={preview} onMouseDown={(e) => e.preventDefault()} onClick={() => use(t)}>{t.label}</button>
        ))}
        <span className="grow" />
        <button type="button" className={"note-tool" + (preview ? " on" : "")} onClick={() => setPreview((v) => !v)}>{preview ? "Edit" : "Preview"}</button>
      </div>
      {preview ? (
        <div className="note-preview md-body">{props.value.trim() ? <MiniMarkdown text={props.value} onLink={(u) => void openUrl(u).catch(() => {})} /> : <p className="muted small">Nothing to preview yet.</p>}</div>
      ) : (
        <textarea
          ref={ta}
          className="input note-body"
          placeholder="Write your note… (Markdown: **bold**, *italic*, ## heading, - list)"
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            if (e.key === "b") { e.preventDefault(); use(TOOLS[0]); }
            if (e.key === "i") { e.preventDefault(); use(TOOLS[1]); }
          }}
          rows={8}
        />
      )}
    </div>
  );
}
