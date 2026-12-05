// 5.9: Share a chat by link, publish an artifact, and open a shared link (remix).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { errorText, type Message } from "../lib/api";

/** One kind of sensitive data the privacy firewall found (src-tauri/src/firewall.rs). */
interface Finding { kind: string; label: string; count: number; sample: string }
import { artifactLink, chatLink, decodeShared, shareHash, type Shared } from "../lib/share";

export function ShareDialog(props: { kind: "chat"; title: string; messages: Message[]; onClose: () => void } | { kind: "artifact"; title: string; lang: string; code: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [cut, setCut] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [title, setTitle] = useState(props.title);
  // 5.12 (CHAT-33): the privacy firewall checks the chat before it goes into a public link; matches can be
  // replaced with placeholders like [EMAIL] in the link (the chat itself is not changed).
  const [findings, setFindings] = useState<Finding[] | null>(props.kind === "chat" ? null : []);
  const [redact, setRedact] = useState(true);
  const shared = props.kind === "chat" ? props.messages.filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim()) : [];
  useEffect(() => {
    if (props.kind !== "chat") return;
    invoke<Finding[]>("share_scan", { texts: shared.map((m) => m.content) }).then(setFindings).catch(() => setFindings([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setUrl(null);
    if (findings === null) return;
    const t = window.setTimeout(() => {
      const clean = props.kind === "chat" && findings.length > 0 && redact;
      const make = props.kind === "chat"
        ? (clean ? invoke<string[]>("share_redact", { texts: shared.map((m) => m.content) }) : Promise.resolve(shared.map((m) => m.content)))
            .then((texts) => chatLink(title, shared.map((m, i) => ({ r: m.role === "user" ? ("u" as const) : ("a" as const), c: texts[i] ?? m.content, ...(m.role === "assistant" && m.model ? { m: m.model } : {}) }))))
            .then((r) => { setCut(r.cut); return r.url; })
        : artifactLink(title, props.lang, props.code);
      make.then(setUrl).catch((e) => setErr(errorText(e)));
    }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, findings, redact]);
  const copy = () => url && void navigator.clipboard.writeText(url).then(() => setCopied(true));
  return (
    <div className="modal-backdrop" role="presentation" onClick={props.onClose}>
      <div className="modal share-dialog" role="dialog" aria-labelledby="sh-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="sh-title">{props.kind === "chat" ? "Share this chat" : "Publish this artifact"}</h2>
        <label className="field">
          <span>Title</span>
          <input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <p className="small">
          {props.kind === "chat" ? "Anyone with the link can read this chat" : "Anyone with the link can open and use this artifact"} on your download site. The {props.kind} is packed into the link itself, so nothing is uploaded or stored.
        </p>
        <p className="small tone-warn">A link can't be taken back once you send it. Check that the {props.kind} holds nothing private.</p>
        {findings && findings.length > 0 && (
          <div className="alert small" role="status">
            🛡 The privacy firewall found: {findings.map((f) => `${f.label} × ${f.count}`).join(", ")}.
            <label className="row" style={{ gap: 6, marginTop: 4 }}>
              <input type="checkbox" checked={redact} onChange={(e) => setRedact(e.target.checked)} />
              Replace them with placeholders like [EMAIL] in the link
            </label>
          </div>
        )}
        {cut > 0 && <p className="small muted">The {cut} oldest messages were left out so the link stays short enough for other apps.</p>}
        {err && <div className="alert alert-error">{err}</div>}
        <input className="input mono small" readOnly value={url ?? "Making the link…"} onFocus={(e) => e.target.select()} aria-label="Share link" />
        {url && <p className="muted small">{(url.length / 1000).toFixed(1)}k characters</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={props.onClose}>Close</button>
          <button className="btn" disabled={!url} onClick={() => url && void openUrl(url)}>Open</button>
          <button className="btn btn-primary" disabled={!url} onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
        </div>
      </div>
    </div>
  );
}

/** Paste a share link: a chat becomes a new Omnex chat; an artifact opens in Canvas to remix. */
export function OpenSharedLink(props: { onChat: (conversationId: string | null) => void; onArtifact: (s: Extract<Shared, { t: "artifact" }>) => void }) {
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    const h = shareHash(link);
    if (!h) return setMsg("Paste a link that starts with https://aidenstickel.github.io/Omnex/s.html#");
    setBusy(true);
    setMsg(null);
    try {
      const s = await decodeShared(h);
      if (s.t === "artifact") {
        props.onArtifact(s);
      } else {
        const r = await invoke<{ imported: number; skippedDuplicates: number }>("conversation_import_shared", {
          projectId: null,
          title: s.title,
          messages: s.msgs.map((m) => ({ role: m.r === "u" ? "user" : "assistant", text: m.c, model: m.m ?? null })),
          // 5.12 (CHAT-34): the whole payload identifies the chat (a long shared opening no longer collides).
          linkHash: h,
        });
        setMsg(r.imported ? `Added "${s.title} (shared)" to your chats.` : "You already opened this shared chat; it's in your chats.");
        props.onChat(null);
      }
      setLink("");
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="row wrap open-shared">
      <input className="input grow" placeholder="Open a shared link (chat or artifact)" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void go()} aria-label="Shared link" />
      <button className="btn btn-sm" disabled={busy || !link.trim()} onClick={() => void go()}>Open</button>
      {msg && <span className="small muted">{msg}</span>}
    </div>
  );
}
