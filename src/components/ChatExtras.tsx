// 5.8: Claude and ChatGPT features in Omnex chat.
// - ChatMarkdown: answers drawn as Markdown, with Copy, Preview (Artifacts) and Canvas on code blocks.
// - ArtifactPanel (N54): live preview of HTML, SVG and small web apps, with versions, served from a private
//   artifact:// address with its own strict security policy (see src-tauri/src/artifacts.rs).
// - CanvasPanel (N54): an editable document you and the AI change together, with undo and Save to Documents.
// - ThinkingPicker (N55): Off / Low / Medium / High reasoning per chat.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { MiniMarkdown } from "../lib/miniMarkdown";
import { errorText } from "../lib/api";
import { ShareDialog } from "./Share";

export const PREVIEWABLE = new Set(["html", "htm", "svg", "xhtml"]);
export interface Artifact { key: string; messageId: string; lang: string; code: string; title: string }

/** Previewable code blocks in a chat, oldest first (each is a version of "the artifact"). */
export function findArtifacts(messages: { id: string; role: string; content: string }[]): Artifact[] {
  const out: Artifact[] = [];
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    const re = /```([a-zA-Z]*)\s*\n([\s\S]*?)```/g;
    let x: RegExpExecArray | null;
    let n = 0;
    while ((x = re.exec(m.content))) {
      const lang = x[1].toLowerCase();
      const code = x[2];
      const svg = code.trim().startsWith("<svg");
      if (!PREVIEWABLE.has(lang) && !svg) continue;
      const title = /<title>([^<]{1,60})<\/title>/i.exec(code)?.[1] ?? /<h1[^>]*>([^<]{1,60})</i.exec(code)?.[1] ?? (svg || lang === "svg" ? "SVG image" : "Web page");
      out.push({ key: `${m.id}#${n++}`, messageId: m.id, lang: svg ? "svg" : lang, code, title });
    }
  }
  return out;
}

const openLink = (url: string) => void openUrl(url).catch(() => {});

/** 5.9: open any chat image full size (ChatPane shows the overlay). */
export const LIGHTBOX = "omnex:lightbox";
export const openLightbox = (src: string, alt = "") => window.dispatchEvent(new CustomEvent(LIGHTBOX, { detail: { src, alt } }));

/** Where an image in an answer lives (pure, for tests). */
export function imageSource(src: string): "data" | "web" | "file" {
  if (src.startsWith("data:image/")) return "data";
  if (/^https?:\/\//i.test(src)) return "web";
  return "file";
}

/** 5.8 (N61) / 5.9: an image in an answer: one Omnex made, a file in a folder you allowed, a web picture
 *  (fetched by Omnex, so the window never loads remote content) or an inline data image. */
export function ChatImage(props: { path: string; alt: string }) {
  const kind = imageSource(props.path);
  const [src, setSrc] = useState<string | null>(kind === "data" ? props.path : null);
  const [err, setErr] = useState<string | null>(null);
  // 5.12 (CHAT-05): a web picture in an answer loads only when you click it. An answer shaped by a
  // prompt injection could otherwise put chat data in the image address and have Omnex fetch it.
  const [load, setLoad] = useState(false);
  useEffect(() => {
    if (kind === "data" || (kind === "web" && !load)) return;
    setErr(null);
    invoke<string>(kind === "web" ? "image_fetch" : "image_read", kind === "web" ? { url: props.path } : { path: props.path }).then(setSrc).catch((e) => setErr(errorText(e)));
  }, [props.path, kind, load]);
  if (kind === "web" && !load && !src) {
    let host = props.path;
    try { host = new URL(props.path).host; } catch { /* keep the address */ }
    return (
      <span className="chat-image-missing small muted" title={props.path}>
        🖼 {props.alt || "Web image"} <button className="link-btn" onClick={() => setLoad(true)} title={"Omnex fetches it from " + host}>Load image from {host}</button>
      </span>
    );
  }
  if (err) return <span className="chat-image-missing small muted" title={props.path}>🖼 {props.alt || "Image"}: {err}{kind === "web" && <> <button className="link-btn" onClick={() => openLink(props.path)}>Open in browser</button></>}</span>;
  return src ? (
    <button className="chat-image-btn" onClick={() => openLightbox(src, props.alt)} title={props.alt ? `${props.alt} (click to enlarge)` : "Click to enlarge"}>
      <img className="chat-image" src={src} alt={props.alt} />
    </button>
  ) : <span className="small muted">Loading image…</span>;
}

/** An answer as Markdown; code blocks get Copy, Preview (when it's a page or image) and Canvas. */
export function ChatMarkdown(props: { text: string; messageId: string; onPreview?: (key: string) => void; onCanvas?: (text: string, lang: string) => void }) {
  const img = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(props.text.trim());
  if (img) return <ChatImage alt={img[1]} path={img[2]} />;
  let n = 0;
  return (
    <MiniMarkdown
      text={props.text}
      raw
      onLink={openLink}
      onImage={(alt, src, k) => <ChatImage key={k} alt={alt} path={src} />}
      onCode={(lang, code, k) => {
        const idx = n++;
        const canPreview = PREVIEWABLE.has(lang) || code.trim().startsWith("<svg");
        return (
          <div key={k} className="md-codeblock">
            <div className="md-codehead">
              <span className="grow">{lang || "code"}</span>
              <button className="link-btn" onClick={() => void navigator.clipboard.writeText(code)} title="Copy code">⧉ Copy</button>
              {canPreview && props.onPreview && <button className="link-btn" onClick={() => props.onPreview!(`${props.messageId}#${idx}`)} title="Open in the preview panel">▶ Preview</button>}
              {props.onCanvas && <button className="link-btn" onClick={() => props.onCanvas!(code, lang)} title="Edit this in Canvas with the AI">✎ Canvas</button>}
            </div>
            <pre className="md-code">{code}</pre>
          </div>
        );
      }}
    />
  );
}

const artifactUrl = (id: string) => (navigator.userAgent.includes("Windows") ? `http://artifact.localhost/${id}` : `artifact://localhost/${id}`);

/** Side panel: live preview and code of the chat's artifacts, with < n / m > between versions. */
/** 5.9: a stable id for an artifact's saved data: the chat plus the artifact's title. */
function appKey(conversationId: string, title: string) {
  let h = 0;
  for (const ch of `${conversationId}|${title}`) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return `a${(h >>> 0).toString(16)}`;
}

export function ArtifactPanel(props: { artifacts: Artifact[]; openKey: string; conversationId: string; providerId: string; model: string; onClose: () => void; onCanvas: (text: string, lang: string) => void }) {
  const [idx, setIdx] = useState(() => Math.max(0, props.artifacts.findIndex((a) => a.key === props.openKey)));
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [publish, setPublish] = useState(false);
  // 5.9 AI-powered artifacts: asks once per artifact before it may use the AI.
  const [aiAsk, setAiAsk] = useState<{ prompt: string; resolve: (ok: boolean) => void } | null>(null);
  const allowed = useRef(new Set<string>());
  const frameRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => { const i = props.artifacts.findIndex((a) => a.key === props.openKey); if (i >= 0) setIdx(i); }, [props.openKey, props.artifacts]);
  const a = props.artifacts[Math.min(idx, props.artifacts.length - 1)];
  useEffect(() => {
    if (!a) return;
    setErr(null);
    invoke<string>("artifact_put", { lang: a.lang, code: a.code }).then((id) => setSrc(artifactUrl(id))).catch((e) => setErr(errorText(e)));
  }, [a?.key, a?.code]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = a ? appKey(props.conversationId, a.title) : "";
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const f = frameRef.current;
      const d = e.data as { omnexBridge?: number; id?: number; op?: string; args?: { prompt?: string; system?: string; key?: string; value?: unknown } };
      if (!f || e.source !== f.contentWindow || d?.omnexBridge !== 1 || typeof d.id !== "number") return;
      const reply = (value: unknown, error?: string) => f.contentWindow?.postMessage({ omnexBridge: 2, id: d.id, value, error }, "*");
      const args = d.args ?? {};
      if (d.op === "get") {
        invoke("artifact_data_get", { appKey: key, key: String(args.key ?? "") }).then((v) => reply(v)).catch((x) => reply(null, errorText(x)));
      } else if (d.op === "set") {
        invoke("artifact_data_set", { appKey: key, key: String(args.key ?? ""), value: args.value ?? null }).then(() => reply(true)).catch((x) => reply(null, errorText(x)));
      } else if (d.op === "ask") {
        const ask = () =>
          invoke<string>("artifact_ask", { providerId: props.providerId, model: props.model, prompt: String(args.prompt ?? ""), system: args.system || null, conversationId: props.conversationId || null })
            .then((t) => reply(t))
            .catch((x) => reply(null, errorText(x)));
        if (allowed.current.has(key)) return void ask();
        new Promise<boolean>((resolve) => setAiAsk({ prompt: String(args.prompt ?? "").slice(0, 400), resolve })).then((ok) => {
          if (ok) { allowed.current.add(key); void ask(); } else reply(null, "You didn't allow this artifact to use the AI.");
        });
      } else reply(null, "Unknown request.");
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [key, props.providerId, props.model, props.conversationId]);
  if (!a) return null;
  return (
    <aside className="side-panel artifact-panel" aria-label="Artifact preview">
      <div className="sp-head">
        <strong className="grow" title={a.title}>{a.title}</strong>
        {props.artifacts.length > 1 && (
          <span className="ver-nav">
            <button className="link-btn" disabled={idx === 0} onClick={() => setIdx(idx - 1)} aria-label="Previous version">‹</button>
            <span className="small muted">{idx + 1} / {props.artifacts.length}</span>
            <button className="link-btn" disabled={idx >= props.artifacts.length - 1} onClick={() => setIdx(idx + 1)} aria-label="Next version">›</button>
          </span>
        )}
        <div className="seg sp-tabs" role="tablist">
          <button className={tab === "preview" ? "on" : ""} onClick={() => setTab("preview")}>Preview</button>
          <button className={tab === "code" ? "on" : ""} onClick={() => setTab("code")}>Code</button>
        </div>
        <button className="link-btn" onClick={() => void navigator.clipboard.writeText(a.code)} title="Copy code">⧉</button>
        <button className="link-btn" onClick={() => props.onCanvas(a.code, a.lang)} title="Edit in Canvas">✎</button>
        <button className="link-btn" onClick={() => setPublish(true)} title="Publish: a link anyone can open">↗</button>
        <button className="link-btn" onClick={props.onClose} aria-label="Close preview">✕</button>
      </div>
      {err && <p className="small tone-warn">{err}</p>}
      {tab === "preview" ? (
        src ? <iframe ref={frameRef} key={src} className="artifact-frame" src={src} sandbox="allow-scripts allow-modals" title={a.title} /> : <p className="muted small">Preparing preview…</p>
      ) : (
        <pre className="md-code artifact-code">{a.code}</pre>
      )}
      {aiAsk && (
        <div className="artifact-ai-ask">
          <p className="small"><b>{a.title}</b> wants to ask the AI ({props.model || "this chat's model"}):</p>
          <pre className="small">{aiAsk.prompt}</pre>
          <div className="row">
            <button className="btn btn-sm" onClick={() => { aiAsk.resolve(false); setAiAsk(null); }}>Don't allow</button>
            <button className="btn btn-sm btn-primary" onClick={() => { aiAsk.resolve(true); setAiAsk(null); }}>Allow for this artifact</button>
          </div>
        </div>
      )}
      <p className="small muted sp-foot">Runs in a sealed preview: no internet and no access to your files. It can ask the AI only when you allow it, and keeps its own saved data.</p>
      {publish && <ShareDialog kind="artifact" title={a.title} lang={a.lang} code={a.code} onClose={() => setPublish(false)} />}
    </aside>
  );
}

/** Side panel: an editable document you and the AI change together (ChatGPT Canvas style). */
export function CanvasPanel(props: { initial: string; lang: string; providerId: string; model: string; onClose: () => void; onSendToChat: (text: string) => void }) {
  const [text, setText] = useState(props.initial);
  const [history, setHistory] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setText(props.initial); setHistory([]); }, [props.initial]);
  const isCode = !!props.lang && !["md", "markdown", "text", "txt"].includes(props.lang);

  const run = async (action: string, instruction?: string) => {
    const el = area.current;
    const s = el && el.selectionEnd > el.selectionStart ? [el.selectionStart, el.selectionEnd] : [0, text.length];
    const selection = text.slice(s[0], s[1]);
    if (!selection.trim()) return;
    setBusy(action); setMsg(null);
    try {
      const out = await invoke<string>("doc_ai", { providerId: props.providerId, model: props.model, action, selection, context: text.slice(0, 12000), instruction: instruction ?? null });
      setHistory((h) => [...h, text]);
      setText(text.slice(0, s[0]) + out + text.slice(s[1]));
      if (action === "custom") setAsk("");
    } catch (e) { setMsg(errorText(e)); }
    setBusy(null);
  };
  const save = async () => {
    try {
      const title = (text.split("\n").find((l) => l.trim()) ?? "Canvas").replace(/^#+\s*/, "").slice(0, 80);
      await invoke("doc_save", { id: null, title, format: "rich", content: isCode ? "```" + props.lang + "\n" + text + "\n```" : text, projectId: null });
      setMsg("Saved to Documents.");
    } catch (e) { setMsg(errorText(e)); }
  };
  const words = useMemo(() => text.trim().split(/\s+/).filter(Boolean).length, [text]);

  return (
    <aside className="side-panel canvas-panel" aria-label="Canvas">
      <div className="sp-head">
        <strong className="grow">Canvas</strong>
        <span className="small muted">{isCode ? props.lang : `${words} words`}</span>
        <button className="link-btn" disabled={!history.length} onClick={() => { setText(history[history.length - 1]); setHistory((h) => h.slice(0, -1)); }} title="Undo the last change">↶ Undo</button>
        <button className="link-btn" onClick={() => void navigator.clipboard.writeText(text).then(() => setMsg("Copied."))} title="Copy">⧉</button>
        <button className="link-btn" onClick={props.onClose} aria-label="Close canvas">✕</button>
      </div>
      <textarea ref={area} className={"canvas-text" + (isCode ? " mono" : "")} value={text} onChange={(e) => setText(e.target.value)} spellCheck={!isCode} />
      <div className="canvas-tools">
        {(isCode ? [["fix", "Fix bugs"], ["rewrite", "Clean up"]] : [["rewrite", "Rewrite"], ["shorten", "Shorter"], ["expand", "Longer"], ["fix", "Fix grammar"]]).map(([a, label]) => (
          <button key={a} className="btn btn-sm" disabled={!!busy} onClick={() => void run(a)}>{busy === a ? "Working…" : label}</button>
        ))}
      </div>
      <div className="row canvas-ask">
        <input className="input grow" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask the AI to change the selection (or everything)…" onKeyDown={(e) => e.key === "Enter" && ask.trim() && void run("custom", ask)} />
        <button className="btn btn-primary btn-sm" disabled={!ask.trim() || !!busy} onClick={() => void run("custom", ask)}>{busy === "custom" ? "Working…" : "Apply"}</button>
      </div>
      <div className="row sp-foot">
        <span className="small muted grow">{msg ?? "Select text to change just that part."}</span>
        <button className="btn btn-sm" onClick={() => props.onSendToChat(isCode ? "```" + props.lang + "\n" + text + "\n```" : text)}>Send to chat</button>
        <button className="btn btn-sm" onClick={() => void save()}>Save to Documents</button>
      </div>
    </aside>
  );
}

/** 5.8 (N62): the answer without its ">> " follow-up lines, and those follow-ups. */
export function splitFollowups(text: string): { body: string; followups: string[] } {
  const lines = text.replace(/\s+$/, "").split(/\r?\n/);
  const followups: string[] = [];
  while (lines.length && /^\s*>>\s+\S/.test(lines[lines.length - 1])) followups.unshift(lines.pop()!.replace(/^\s*>>\s+/, "").trim());
  // Streaming: a half-written ">>" line shouldn't flash in the answer.
  if (lines.length && /^\s*>>?\s*$/.test(lines[lines.length - 1])) lines.pop();
  return { body: lines.join("\n").replace(/\s+$/, ""), followups: followups.slice(0, 3) };
}

const STYLE_PRESETS: [string, string][] = [["normal", "Normal"], ["concise", "Concise"], ["explanatory", "Explanatory"], ["formal", "Formal"], ["casual", "Casual"]];
interface OwnStyle { id: string; name: string; prompt: string }

/** 5.8 (N62): response style for every chat (presets and your own, made from a writing sample). */
export function StylePicker(props: { providerId: string; model: string; disabled?: boolean }) {
  const [style, setStyle] = useState("normal");
  const [own, setOwn] = useState<OwnStyle[]>([]);
  const [making, setMaking] = useState(false);
  const [name, setName] = useState("");
  const [sample, setSample] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    invoke<Record<string, string>>("settings_get_all").then((s) => {
      setStyle(s["chat.style"] || "normal");
      try { setOwn(JSON.parse(s["chat.styles"] || "[]")); } catch { setOwn([]); }
    }).catch(() => {});
  }, []);
  const choose = async (v: string) => {
    if (v === "__new") { setMaking(true); return; }
    setStyle(v);
    await invoke("settings_set", { key: "chat.style", value: v }).catch(() => {});
  };
  const create = async () => {
    setBusy(true); setErr(null);
    try {
      const prompt = await invoke<string>("style_from_sample", { providerId: props.providerId, model: props.model, sample });
      const s: OwnStyle = { id: `own-${Date.now()}`, name: name.trim() || "My style", prompt };
      const next = [...own, s];
      await invoke("settings_set", { key: "chat.styles", value: JSON.stringify(next) });
      setOwn(next);
      await choose(s.id);
      setMaking(false); setName(""); setSample("");
    } catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };
  return (
    <>
      <label className="think-pick" title="Response style for every chat">
        <span aria-hidden>✎</span>
        <select value={style} disabled={props.disabled} onChange={(e) => void choose(e.target.value)} aria-label="Response style">
          {STYLE_PRESETS.map(([v, l]) => <option key={v} value={v}>Style: {l}</option>)}
          {own.map((s) => <option key={s.id} value={s.id}>Style: {s.name}</option>)}
          <option value="__new">New style from my writing…</option>
        </select>
      </label>
      {making && (
        <div className="modal-backdrop" onMouseDown={() => !busy && setMaking(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="New style" onMouseDown={(e) => e.stopPropagation()} style={{ width: "min(560px, 92vw)" }}>
            <h2>New style from your writing</h2>
            <p className="muted small">Paste a few paragraphs you wrote. The AI in this chat describes the style once, and every AI then writes that way when you pick it.</p>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Style name, e.g. My emails" style={{ width: "100%", marginBottom: 8 }} />
            <textarea className="input" rows={8} value={sample} onChange={(e) => setSample(e.target.value)} placeholder="Paste your writing here…" style={{ width: "100%" }} />
            {err && <p className="small tone-warn">{err}</p>}
            <div className="modal-actions">
              <button className="btn" disabled={busy} onClick={() => setMaking(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={busy || sample.trim().length < 80} onClick={() => void create()}>{busy ? "Reading your style…" : "Create style"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** 5.8 (N53): the AI suggests what to remember from this chat; you pick what to keep. */
export function MemorySuggest(props: { conversationId: string; providerId: string; model: string; onClose: () => void }) {
  const [items, setItems] = useState<{ text: string; on: boolean }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    invoke<string[]>("memory_suggest", { conversationId: props.conversationId, providerId: props.providerId, model: props.model })
      .then((v) => setItems(v.map((text) => ({ text, on: true }))))
      .catch((e) => setErr(errorText(e)));
  }, [props.conversationId, props.providerId, props.model]);
  const save = async () => {
    const keep = (items ?? []).filter((i) => i.on && i.text.trim());
    try {
      for (const i of keep) await invoke("memory_save", { id: null, projectId: null, kind: "fact", content: i.text.trim(), access: "all", source: "chat" });
      setDone(`Saved ${keep.length} memor${keep.length === 1 ? "y" : "ies"}. Every AI gets them from your next message (Memory page to edit).`);
    } catch (e) { setErr(errorText(e)); }
  };
  return (
    <div className="modal-backdrop" onMouseDown={props.onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Remember from this chat" onMouseDown={(e) => e.stopPropagation()} style={{ width: "min(560px, 92vw)" }}>
        <h2>Remember from this chat</h2>
        {!items && !err && <p className="muted small">Reading the chat…</p>}
        {items && items.length === 0 && <p className="muted small">Nothing in this chat looks worth remembering.</p>}
        {items && items.map((it, i) => (
          <label key={i} className="row toggle mem-sugg">
            <input type="checkbox" checked={it.on} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
            <input className="input grow" value={it.text} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
          </label>
        ))}
        {err && <p className="small tone-warn">{err}</p>}
        {done && <p className="small tone-ok">{done}</p>}
        <div className="modal-actions">
          <button className="btn" onClick={props.onClose}>{done ? "Close" : "Cancel"}</button>
          {!done && <button className="btn btn-primary" disabled={!items?.some((i) => i.on)} onClick={() => void save()}>Save to memory</button>}
        </div>
      </div>
    </div>
  );
}

export const THINKING: [string, string][] = [["", "Default"], ["off", "Off"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]];

/** Thinking level for this chat (how long the AI reasons before answering). */
export function ThinkingPicker(props: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label className="think-pick" title="Thinking: how long the AI reasons before it answers. Higher is slower and uses more of your plan.">
      <span aria-hidden>✦</span>
      <select value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value)} aria-label="Thinking">
        {THINKING.map(([v, l]) => <option key={v} value={v}>{v ? `Thinking: ${l}` : "Thinking: default"}</option>)}
      </select>
    </label>
  );
}

/** "< 2 / 3 >" for answers that have earlier versions; Use this restores one. */
export function VersionNav(props: { count: number; index: number; onIndex: (i: number) => void; onUse?: () => void }): ReactNode {
  if (props.count < 2) return null;
  return (
    <span className="ver-nav">
      <button className="link-btn" disabled={props.index === 0} onClick={() => props.onIndex(props.index - 1)} aria-label="Previous version">‹</button>
      <span className="small muted">{props.index + 1} / {props.count}</span>
      <button className="link-btn" disabled={props.index >= props.count - 1} onClick={() => props.onIndex(props.index + 1)} aria-label="Next version">›</button>
      {props.onUse && <button className="link-btn" onClick={props.onUse} title="Make this version the answer">Use this</button>}
    </span>
  );
}
