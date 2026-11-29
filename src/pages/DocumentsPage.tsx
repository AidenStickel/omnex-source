// 5.6 Documents: write with AI help. Two kinds of document:
// - Page: rich text like a word processor (bold, headings, lists).
// - Blocks: Notion-style blocks you can add, retype and reorder.
// Select text (or a block) and ask the AI to rewrite, expand, shorten, fix or
// do something custom; its answer appears as a tracked change (struck-through
// old text, highlighted new text) that you accept or reject. Export to
// Markdown, Word, HTML or PDF.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ModelPicker } from "../components/ModelPicker";
import { errorText } from "../lib/api";

type Kind = "rich" | "blocks";
type BlockType = "p" | "h1" | "h2" | "bullet" | "todo" | "quote" | "code";
interface Block {
  id: string;
  type: BlockType;
  text: string;
  done?: boolean;
  /** Pending AI suggestion (tracked change). */
  sug?: { old: string; new: string };
}
interface Summary {
  id: string;
  title: string;
  format: Kind;
  updatedAt: number;
}
interface Doc extends Summary {
  content: string;
  projectId: string;
}

const BLOCK_LABEL: Record<BlockType, string> = { p: "Text", h1: "Heading 1", h2: "Heading 2", bullet: "Bullet", todo: "To-do", quote: "Quote", code: "Code" };
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---------- conversions ----------
export function blocksToMarkdown(bs: Block[]): string {
  return bs
    .map((b) => {
      const t = b.text;
      switch (b.type) {
        case "h1":
          return `# ${t}`;
        case "h2":
          return `## ${t}`;
        case "bullet":
          return `- ${t}`;
        case "todo":
          return `- [${b.done ? "x" : " "}] ${t}`;
        case "quote":
          return `> ${t}`;
        case "code":
          return "```\n" + t + "\n```";
        default:
          return t;
      }
    })
    .join("\n\n");
}
export function blocksToHtml(bs: Block[]): string {
  return bs
    .map((b) => {
      const t = esc(b.text).replace(/\n/g, "<br>");
      switch (b.type) {
        case "h1":
          return `<h1>${t}</h1>`;
        case "h2":
          return `<h2>${t}</h2>`;
        case "bullet":
          return `<ul><li>${t}</li></ul>`;
        case "todo":
          return `<p>${b.done ? "☑" : "☐"} ${t}</p>`;
        case "quote":
          return `<blockquote>${t}</blockquote>`;
        case "code":
          return `<pre><code>${t}</code></pre>`;
        default:
          return `<p>${t}</p>`;
      }
    })
    .join("\n");
}
/** Rich HTML → Markdown (headings, paragraphs, lists, bold, italics, quotes). Pending suggestions keep the old text. */
export function htmlToMarkdown(html: string): string {
  const div = document.createElement("div");
  div.innerHTML = html;
  div.querySelectorAll("ins.sug-ins").forEach((n) => n.remove());
  div.querySelectorAll("del.sug-del").forEach((n) => n.replaceWith(document.createTextNode(n.textContent ?? "")));
  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? "";
    const el = n as HTMLElement;
    const inner = Array.from(el.childNodes).map(inline).join("");
    const tag = el.tagName?.toLowerCase();
    if (tag === "b" || tag === "strong") return `**${inner}**`;
    if (tag === "i" || tag === "em") return `*${inner}*`;
    if (tag === "br") return "\n";
    return inner;
  };
  const out: string[] = [];
  const walk = (n: Node) => {
    const el = n as HTMLElement;
    const tag = el.tagName?.toLowerCase();
    if (n.nodeType === Node.TEXT_NODE) {
      if ((n.textContent ?? "").trim()) out.push((n.textContent ?? "").trim());
      return;
    }
    if (tag === "h1") out.push(`# ${inline(el)}`);
    else if (tag === "h2") out.push(`## ${inline(el)}`);
    else if (tag === "h3") out.push(`### ${inline(el)}`);
    else if (tag === "ul") el.querySelectorAll(":scope > li").forEach((li) => out.push(`- ${inline(li)}`));
    else if (tag === "ol") el.querySelectorAll(":scope > li").forEach((li, i) => out.push(`${i + 1}. ${inline(li)}`));
    else if (tag === "blockquote") out.push(`> ${inline(el)}`);
    else if (tag === "p" || tag === "div") {
      const t = inline(el).trim();
      if (t) out.push(t);
    } else Array.from(el.childNodes).forEach(walk);
  };
  Array.from(div.childNodes).forEach(walk);
  return out.join("\n\n");
}
function htmlToBlocks(html: string): Block[] {
  return htmlToMarkdown(html)
    .split(/\n\n+/)
    .map((line): Block => {
      if (line.startsWith("## ")) return { id: uid(), type: "h2", text: line.slice(3) };
      if (line.startsWith("# ")) return { id: uid(), type: "h1", text: line.slice(2) };
      if (line.startsWith("- [x] ") || line.startsWith("- [ ] ")) return { id: uid(), type: "todo", text: line.slice(6), done: line[3] === "x" };
      if (line.startsWith("- ")) return { id: uid(), type: "bullet", text: line.slice(2) };
      if (line.startsWith("> ")) return { id: uid(), type: "quote", text: line.slice(2) };
      return { id: uid(), type: "p", text: line.replace(/\*\*/g, "").replace(/\*/g, "") };
    });
}
const parseBlocks = (s: string): Block[] => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) && v.length ? v : [{ id: uid(), type: "p", text: "" }];
  } catch {
    return [{ id: uid(), type: "p", text: "" }];
  }
};

export function DocumentsPage() {
  const [list, setList] = useState<Summary[]>([]);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [focusBlock, setFocusBlock] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [saved, setSaved] = useState(true);
  const editor = useRef<HTMLDivElement>(null);
  const saveTimer = useRef(0);

  const loadList = useCallback(() => void invoke<Summary[]>("doc_list").then(setList).catch(() => {}), []);
  useEffect(loadList, [loadList]);

  const open = async (id: string) => {
    const d = await invoke<Doc>("doc_get", { id });
    setDoc(d);
    setMsg(null);
    if (d.format === "blocks") setBlocks(parseBlocks(d.content));
    else window.setTimeout(() => editor.current && (editor.current.innerHTML = d.content || "<p><br></p>"), 0);
  };
  const create = async (format: Kind) => {
    const d = await invoke<Doc>("doc_save", { id: null, title: "Untitled", format, content: format === "blocks" ? JSON.stringify([{ id: uid(), type: "h1", text: "" }]) : "<h1><br></h1><p><br></p>", projectId: null });
    loadList();
    await open(d.id);
  };

  const persist = useCallback(
    async (d: Doc | null = doc) => {
      if (!d) return;
      const c = d.format === "blocks" ? JSON.stringify(blocks) : editor.current?.innerHTML ?? d.content;
      try {
        const s = await invoke<Doc>("doc_save", { id: d.id, title: d.title, format: d.format, content: c, projectId: d.projectId });
        setSaved(true);
        setList((l) => l.map((x) => (x.id === s.id ? { ...x, title: s.title, updatedAt: s.updatedAt } : x)));
      } catch (e) {
        setMsg(errorText(e));
      }
    },
    [doc, blocks],
  );
  const changed = () => {
    setSaved(false);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void persist(), 900);
  };
  useEffect(() => {
    if (doc?.format === "blocks") changed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks]);

  const switchKind = async () => {
    if (!doc) return;
    if (doc.format === "rich") {
      const bs = htmlToBlocks(editor.current?.innerHTML ?? "");
      setBlocks(bs);
      const d = { ...doc, format: "blocks" as Kind };
      setDoc(d);
      await invoke("doc_save", { id: d.id, title: d.title, format: "blocks", content: JSON.stringify(bs), projectId: d.projectId });
    } else {
      const html = blocksToHtml(blocks);
      const d = { ...doc, format: "rich" as Kind };
      setDoc(d);
      window.setTimeout(() => editor.current && (editor.current.innerHTML = html), 0);
      await invoke("doc_save", { id: d.id, title: d.title, format: "rich", content: html, projectId: d.projectId });
    }
    loadList();
  };

  // ---------- AI with tracked changes ----------
  const ask = async (action: string) => {
    if (!doc) return;
    const [providerId, m] = model.split("::");
    if (!providerId || !m) return setMsg("Choose a model for AI help.");
    const md = doc.format === "blocks" ? blocksToMarkdown(blocks) : htmlToMarkdown(editor.current?.innerHTML ?? "");
    let selection = "";
    let range: Range | null = null;
    if (doc.format === "rich") {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && editor.current?.contains(sel.anchorNode)) {
        range = sel.getRangeAt(0).cloneRange();
        selection = sel.toString();
      }
    } else {
      selection = blocks.find((b) => b.id === focusBlock)?.text ?? "";
    }
    if (!selection.trim() && action !== "continue") return setMsg(doc.format === "rich" ? "Select some text first." : "Click into a block first.");
    setBusy(action);
    setMsg(null);
    try {
      const text = await invoke<string>("doc_ai", { providerId, model: m, action, selection, context: md, instruction: action === "custom" ? custom : null });
      if (doc.format === "blocks") {
        if (action === "continue") setBlocks((bs) => [...bs, { id: uid(), type: "p", text: "", sug: { old: "", new: text } }]);
        else setBlocks((bs) => bs.map((b) => (b.id === focusBlock ? { ...b, sug: { old: b.text, new: text } } : b)));
      } else {
        const ed = editor.current!;
        const wrap = document.createElement("span");
        wrap.className = "sug";
        wrap.dataset.sug = uid();
        wrap.innerHTML = `${selection ? `<del class="sug-del">${esc(selection)}</del>` : ""}<ins class="sug-ins">${esc(text).replace(/\n/g, "<br>")}</ins>`;
        if (range && action !== "continue") {
          range.deleteContents();
          range.insertNode(wrap);
        } else {
          const p = document.createElement("p");
          p.appendChild(wrap);
          ed.appendChild(p);
        }
        changed();
      }
      setMsg("AI suggestion added as a tracked change: accept or reject it.");
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(null);
  };
  const resolveRich = (accept: boolean, el?: HTMLElement) => {
    const ed = editor.current;
    if (!ed) return;
    const spans = el ? [el] : Array.from(ed.querySelectorAll<HTMLElement>("span.sug"));
    for (const s of spans) {
      const keep = s.querySelector(accept ? "ins.sug-ins" : "del.sug-del");
      const frag = document.createDocumentFragment();
      if (keep) Array.from(keep.childNodes).forEach((c) => frag.appendChild(c.cloneNode(true)));
      s.replaceWith(frag);
    }
    changed();
  };
  const pendingRich = () => editor.current?.querySelectorAll("span.sug").length ?? 0;
  const resolveBlock = (id: string, accept: boolean) => setBlocks((bs) => bs.map((b) => (b.id === id && b.sug ? { ...b, text: accept ? b.sug.new : b.sug.old, sug: undefined } : b)).filter((b) => !(b.id === id && !accept && b.text === "" && b.type === "p" && bs.length > 1)));

  // ---------- export ----------
  const exportAs = async (kind: "md" | "docx" | "html" | "pdf") => {
    if (!doc) return;
    const markdown = doc.format === "blocks" ? blocksToMarkdown(blocks.map((b) => ({ ...b, sug: undefined }))) : htmlToMarkdown(editor.current?.innerHTML ?? "");
    const html = doc.format === "blocks" ? blocksToHtml(blocks) : editor.current?.innerHTML ?? "";
    if (kind === "pdf") {
      const holder = document.createElement("div");
      holder.className = "doc-print";
      holder.innerHTML = `<h1>${esc(doc.title)}</h1>${html}`;
      document.body.appendChild(holder);
      document.body.classList.add("printing-doc");
      window.print();
      document.body.classList.remove("printing-doc");
      holder.remove();
      setMsg('Choose "Save as PDF" (or "Microsoft Print to PDF") in the print window.');
      return;
    }
    try {
      const p = await invoke<string | null>("doc_export", { title: doc.title, kind, markdown, html });
      if (p) setMsg(`Saved ${p}`);
    } catch (e) {
      setMsg(errorText(e));
    }
  };

  const fmt = (cmd: string, arg?: string) => {
    editor.current?.focus();
    document.execCommand(cmd, false, arg);
    changed();
  };

  return (
    <div className="page docs-page">
      <h1>Documents</h1>
      <div className="docs-layout">
        <aside className="card docs-list">
          <div className="row wrap">
            <button className="btn btn-sm btn-primary" onClick={() => void create("rich")} title="A page like a word processor">
              ＋ Page
            </button>
            <button className="btn btn-sm" onClick={() => void create("blocks")} title="Notion-style blocks you can reorder">
              ＋ Blocks
            </button>
          </div>
          {list.length === 0 && <p className="muted small">No documents yet.</p>}
          {list.map((d) => (
            <button key={d.id} className={"wf-item" + (doc?.id === d.id ? " on" : "")} onClick={() => void open(d.id)}>
              {d.title}
              <span className="muted small"> · {d.format === "blocks" ? "blocks" : "page"}</span>
            </button>
          ))}
        </aside>

        {!doc ? (
          <div className="card docs-empty">
            <h3>Write with AI help</h3>
            <p className="muted">Start a Page (like Google Docs) or Blocks (like Notion). Select text and ask the AI to rewrite, expand, shorten or fix it; its changes show as suggestions you accept or reject. Export to Word, PDF, Markdown or HTML.</p>
          </div>
        ) : (
          <div className="docs-main">
            <div className="row wrap docs-bar">
              <input
                className="input grow docs-title"
                value={doc.title}
                onChange={(e) => {
                  setDoc({ ...doc, title: e.target.value });
                  changed();
                }}
                aria-label="Document title"
              />
              <span className="muted small">{saved ? "Saved" : "Saving…"}</span>
              <button className="btn btn-sm btn-ghost" onClick={() => void switchKind()} title="Convert between a page and blocks">
                {doc.format === "rich" ? "⇄ Use blocks" : "⇄ Use page"}
              </button>
              <select className="select" value="" onChange={(e) => e.target.value && void exportAs(e.target.value as "md")} aria-label="Export">
                <option value="">Export…</option>
                <option value="docx">Word (.docx)</option>
                <option value="pdf">PDF</option>
                <option value="md">Markdown (.md)</option>
                <option value="html">Web page (.html)</option>
              </select>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  if (window.confirm(`Delete "${doc.title}"?`)) void invoke("doc_delete", { id: doc.id }).then(() => { setDoc(null); loadList(); });
                }}
              >
                Delete
              </button>
            </div>

            <div className="card docs-ai">
              <div className="row wrap">
                <ModelPicker value={model} onChange={setModel} emptyLabel="Choose a model for AI help…" />
                {[
                  ["rewrite", "Rewrite"],
                  ["expand", "Expand"],
                  ["shorten", "Shorten"],
                  ["fix", "Fix grammar"],
                  ["continue", "Continue writing"],
                ].map(([a, l]) => (
                  <button key={a} className="btn btn-sm" disabled={!!busy} onClick={() => void ask(a)}>
                    {busy === a ? "…" : l}
                  </button>
                ))}
              </div>
              <div className="row">
                <input className="input grow" placeholder="Or tell the AI what to do with the selection…" value={custom} onChange={(e) => setCustom(e.target.value)} />
                <button className="btn btn-sm" disabled={!!busy || !custom.trim()} onClick={() => void ask("custom")}>
                  {busy === "custom" ? "…" : "Ask"}
                </button>
              </div>
              {doc.format === "rich" && (
                <div className="row">
                  <span className="muted small grow">Tracked changes: struck-through = removed, highlighted = added.</span>
                  <button className="btn btn-sm" onClick={() => resolveRich(true)}>
                    Accept all
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => resolveRich(false)}>
                    Reject all
                  </button>
                </div>
              )}
              {msg && (
                <p className="small" role="status">
                  {msg}
                </p>
              )}
            </div>

            {doc.format === "rich" ? (
              <>
                <div className="row docs-tools" role="toolbar" aria-label="Formatting">
                  <button className="btn btn-sm" onClick={() => fmt("bold")} title="Bold">
                    <b>B</b>
                  </button>
                  <button className="btn btn-sm" onClick={() => fmt("italic")} title="Italic">
                    <i>I</i>
                  </button>
                  <button className="btn btn-sm" onClick={() => fmt("underline")} title="Underline">
                    <u>U</u>
                  </button>
                  <button className="btn btn-sm" onClick={() => fmt("formatBlock", "H1")}>H1</button>
                  <button className="btn btn-sm" onClick={() => fmt("formatBlock", "H2")}>H2</button>
                  <button className="btn btn-sm" onClick={() => fmt("formatBlock", "P")}>Text</button>
                  <button className="btn btn-sm" onClick={() => fmt("insertUnorderedList")}>• List</button>
                  <button className="btn btn-sm" onClick={() => fmt("insertOrderedList")}>1. List</button>
                  <button className="btn btn-sm" onClick={() => fmt("formatBlock", "BLOCKQUOTE")}>❝ Quote</button>
                </div>
                <div
                  ref={editor}
                  className="card docs-page-editor"
                  contentEditable
                  suppressContentEditableWarning
                  onInput={changed}
                  onClick={(e) => {
                    const t = e.target as HTMLElement;
                    const s = t.closest("span.sug") as HTMLElement | null;
                    if (s && (e.altKey || e.ctrlKey)) resolveRich(!e.altKey, s);
                  }}
                  aria-label="Document"
                  title={pendingRich() ? "Ctrl+click a suggestion to accept it, Alt+click to reject it" : undefined}
                />
              </>
            ) : (
              <div className="docs-blocks">
                {blocks.map((b, i) => (
                  <div key={b.id} className={"doc-block t-" + b.type + (focusBlock === b.id ? " on" : "")}>
                    <div className="doc-block-tools">
                      <select className="select" value={b.type} onChange={(e) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, type: e.target.value as BlockType } : x)))} aria-label="Block type">
                        {(Object.keys(BLOCK_LABEL) as BlockType[]).map((t) => (
                          <option key={t} value={t}>
                            {BLOCK_LABEL[t]}
                          </option>
                        ))}
                      </select>
                      <button className="btn btn-sm btn-ghost" disabled={i === 0} onClick={() => setBlocks((bs) => { const c = [...bs]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; return c; })} title="Move up">
                        ↑
                      </button>
                      <button className="btn btn-sm btn-ghost" disabled={i === blocks.length - 1} onClick={() => setBlocks((bs) => { const c = [...bs]; [c[i + 1], c[i]] = [c[i], c[i + 1]]; return c; })} title="Move down">
                        ↓
                      </button>
                      <button className="btn btn-sm btn-ghost" onClick={() => setBlocks((bs) => { const c = [...bs]; c.splice(i + 1, 0, { id: uid(), type: "p", text: "" }); return c; })} title="Add a block below">
                        ＋
                      </button>
                      <button className="btn btn-sm btn-ghost" disabled={blocks.length <= 1} onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== b.id))} title="Delete block">
                        ×
                      </button>
                    </div>
                    {b.type === "todo" && (
                      <input type="checkbox" checked={!!b.done} onChange={(e) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, done: e.target.checked } : x)))} aria-label="Done" />
                    )}
                    {b.sug ? (
                      <div className="doc-sug">
                        {b.sug.old && <del className="sug-del">{b.sug.old}</del>}
                        <ins className="sug-ins">{b.sug.new}</ins>
                        <div className="row">
                          <button className="btn btn-sm btn-primary" onClick={() => resolveBlock(b.id, true)}>
                            Accept
                          </button>
                          <button className="btn btn-sm btn-ghost" onClick={() => resolveBlock(b.id, false)}>
                            Reject
                          </button>
                        </div>
                      </div>
                    ) : (
                      <textarea
                        className="doc-block-text"
                        rows={Math.max(1, b.text.split("\n").length)}
                        value={b.text}
                        placeholder={b.type === "p" ? "Type something…" : BLOCK_LABEL[b.type]}
                        onFocus={() => setFocusBlock(b.id)}
                        onChange={(e) => setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, text: e.target.value } : x)))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey && b.type !== "code") {
                            e.preventDefault();
                            const nb: Block = { id: uid(), type: b.type === "bullet" || b.type === "todo" ? b.type : "p", text: "" };
                            setBlocks((bs) => { const c = [...bs]; c.splice(i + 1, 0, nb); return c; });
                            window.setTimeout(() => (document.querySelector(`[data-block="${nb.id}"]`) as HTMLTextAreaElement | null)?.focus(), 0);
                          }
                        }}
                        data-block={b.id}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
            <p className="muted small">Saved automatically and synced to your other devices.</p>
          </div>
        )}
      </div>
    </div>
  );
}
