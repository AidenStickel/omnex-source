// 5.6.5: Continue where you left off. Lists recent chats from Claude Code and Codex (this PC)
// and from claude.ai and ChatGPT (imported data exports). Continuing puts a carry-over brief
// into a new chat's message box, ready to review and send to any AI.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";

export const OPEN_HANDOFF = "omnex:open-handoff";
type Item = { source: string; id: string; title: string; folder: string | null; updatedAt: number; messages: number };
type Source = "all" | "claude-code" | "codex" | "claude" | "chatgpt";
const LABEL: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", claude: "Claude", chatgpt: "ChatGPT" };
const ICON: Record<string, string> = { "claude-code": "⌨", codex: "⌘", claude: "✳", chatgpt: "◎" };
const ago = (ms: number) => {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : s < 86400 * 30 ? `${Math.round(s / 86400)} d ago` : new Date(ms).toLocaleDateString();
};

export function ContinueDialog(props: { onClose: () => void; onContinue: (text: string, title: string) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [imported, setImported] = useState<Record<string, number>>({});
  const [source, setSource] = useState<Source>("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () =>
    invoke<{ items: Item[]; imported: Record<string, number> }>("handoff_list")
      .then((r) => { setItems(r.items); setImported(r.imported ?? {}); })
      .catch((e) => { setItems([]); setError(errorText(e)); });
  useEffect(() => {
    void load();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(() => (items ?? []).filter((i) => (source === "all" || i.source === source) && (!q.trim() || `${i.title} ${i.folder ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 120), [items, source, q]);
  const count = (s: string) => (items ?? []).filter((i) => i.source === s).length;

  const go = (i: Item) => {
    setBusy(i.id);
    setError(null);
    invoke<{ text: string; title: string }>("handoff_context", { source: i.source, id: i.id })
      .then((r) => props.onContinue(r.text, r.title))
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(null));
  };
  const importExport = () => {
    setBusy("import");
    setError(null);
    invoke<{ cancelled?: boolean; label?: string; count?: number }>("handoff_import")
      .then((r) => { if (!r.cancelled) { setNotice(`Imported ${r.count} chats from ${r.label}. They stay on this computer.`); void load(); } })
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(null));
  };
  const forget = (s: "claude" | "chatgpt") =>
    void invoke("handoff_forget", { source: s }).then(() => { setNotice(`Removed the imported ${LABEL[s]} chats from this computer.`); void load(); }).catch((e) => setError(errorText(e)));

  return (
    <div className="modal-backdrop ho-backdrop" role="dialog" aria-modal="true" aria-label="Continue where you left off" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="ho-dialog">
        <div className="row ho-head">
          <div className="grow">
            <h2>↺ Continue where you left off</h2>
            <p className="muted small">Pick up a chat from Claude Code, Codex, Claude or ChatGPT here. Omnex starts a new chat with a summary of it in the message box: the title, the folder and the latest messages. You check it, then send it to any AI.</p>
          </div>
          <button className="btn btn-ghost" onClick={props.onClose} aria-label="Close">✕</button>
        </div>
        <div className="row ho-bar">
          <div className="seg" role="radiogroup" aria-label="Source">
            {(["all", "claude-code", "codex", "claude", "chatgpt"] as Source[]).map((s) => (
              <button key={s} role="radio" aria-checked={source === s} className={source === s ? "on" : ""} onClick={() => setSource(s)}>
                {s === "all" ? "All" : `${ICON[s]} ${LABEL[s]}`} {items && <span className="muted small">{s === "all" ? items.length : count(s)}</span>}
              </button>
            ))}
          </div>
          <input className="input grow" placeholder="Search titles and folders" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats to continue" />
        </div>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {notice && <div className="alert alert-ok" role="status">{notice}</div>}
        <div className="ho-list">
          {items === null && <p className="muted">Looking for recent chats…</p>}
          {items !== null && shown.length === 0 && (
            <p className="muted">
              {source === "claude" || source === "chatgpt" ? `No ${LABEL[source]} chats imported yet. Import your data export below.` : source === "all" ? "No chats found yet. Claude Code and Codex sessions on this PC show up automatically; import a Claude or ChatGPT export below." : `No ${LABEL[source]} sessions found on this PC.`}
            </p>
          )}
          {shown.map((i) => (
            <div className="ho-item" key={`${i.source}:${i.id}`}>
              <span className="ho-icon" aria-hidden>{ICON[i.source] ?? "•"}</span>
              <div className="grow ho-text">
                <strong className="ell">{i.title}</strong>
                <span className="muted small ell">{LABEL[i.source]}{i.folder ? ` · ${i.folder}` : ""} · {i.messages} messages · {ago(i.updatedAt)}</span>
              </div>
              <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => go(i)}>{busy === i.id ? "…" : "Continue here"}</button>
            </div>
          ))}
        </div>
        <div className="ho-import">
          <div className="grow">
            <strong>Claude and ChatGPT chats</strong>
            <p className="muted small">They're stored in the cloud, so bring them over with the official export: in Claude, Settings → Privacy → Export data; in ChatGPT, Settings → Data controls → Export data. You'll get an email with a .zip. Choose it here (or its conversations.json). Omnex keeps the latest messages of each chat on this computer only.</p>
            <div className="row wrap">
              {(["claude", "chatgpt"] as const).map((s) => imported[s] ? <span key={s} className="chip static">{LABEL[s]}: {imported[s]} chats <button className="link-btn" onClick={() => forget(s)}>Remove</button></span> : null)}
            </div>
          </div>
          <button className="btn" disabled={busy === "import"} onClick={importExport}>{busy === "import" ? "Importing…" : "Import an export…"}</button>
        </div>
      </div>
    </div>
  );
}
