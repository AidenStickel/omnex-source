// 5.11 live sync (Rust: src-tauri/src/chatsync.rs and src-tauri/src/code/live.rs): claude.ai and ChatGPT
// chats, and Claude Code / Codex sessions, synced into Omnex. Badges for synced chats, the "from claude.ai"
// label on messages, the bar at the top of a synced chat, "Sync now" and the Settings → Live sync cards.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText, type Conversation } from "../lib/api";
import "../livesync.css";

export type SyncSource = "claude" | "chatgpt" | "claude-code" | "codex";
/** Short names for badges. */
export const SOURCE_LABEL: Record<SyncSource, string> = { claude: "Claude", chatgpt: "ChatGPT", "claude-code": "Claude Code", codex: "Codex" };
/** Where a message was written. */
export const SITE_LABEL: Record<string, string> = { claude: "claude.ai", chatgpt: "chatgpt.com", "claude-code": "Claude Code", codex: "Codex" };

/** Which app a synced chat comes from (null: an Omnex chat). */
export function syncSource(c?: Pick<Conversation, "source"> | null): SyncSource | null {
  const s = c?.source ?? "";
  if (s.startsWith("web:claude:")) return "claude";
  if (s.startsWith("web:chatgpt:")) return "chatgpt";
  if (s.startsWith("claude-code:")) return "claude-code";
  if (s.startsWith("codex:")) return "codex";
  return null;
}

export function syncedAgo(ms?: number | null) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}

const openUrl = (u: string) => void invoke("plugin:opener|open_url", { url: u }).catch(() => window.open(u, "_blank"));

/** Small Claude / ChatGPT badge and "Synced <time>" for a synced chat in a list. */
export function SyncBadge({ conv, when = true }: { conv: Conversation; when?: boolean }) {
  const src = syncSource(conv);
  if (!src) return null;
  return (
    <span className="ls-tag" title={`Synced from ${SITE_LABEL[src]}${conv.syncedAt ? ` · last synced ${new Date(conv.syncedAt).toLocaleString()}` : ""}`}>
      <span className={"ls-badge ls-" + src}>{SOURCE_LABEL[src]}</span>
      {when && conv.syncedAt ? <span className="ls-when">Synced {syncedAgo(conv.syncedAt)}</span> : null}
    </span>
  );
}

/** Where one message was written, in a synced chat ("from claude.ai" or "in Omnex"). */
export function OriginTag({ origin, synced }: { origin?: string | null; synced: boolean }) {
  if (origin) {
    const where = SITE_LABEL[origin] ?? origin;
    return <span className={"ls-origin ls-" + origin} title={`Written in ${where}, synced into Omnex`}>from {where}</span>;
  }
  return synced ? <span className="ls-origin ls-omnex" title="Written in Omnex">in Omnex</span> : null;
}

/** The note at the top of a synced chat: where it comes from, that it stays live, and a link to the original. */
export function SyncedChatBar({ conv, continuesOn }: { conv: Conversation; continuesOn?: string }) {
  const src = syncSource(conv);
  if (!src) return null;
  const web = src === "claude" || src === "chatgpt";
  return (
    <div className="ls-bar" role="note">
      <span className={"ls-badge ls-" + src}>{SOURCE_LABEL[src]}</span>
      <span className="ls-bar-text">
        Synced from {SITE_LABEL[src]}{conv.syncedAt ? ` · ${syncedAgo(conv.syncedAt)}` : ""}.{" "}
        {web ? "New messages there keep arriving here. " : ""}
        What you send here continues it{continuesOn ? ` on ${continuesOn}` : ""} with the whole conversation as context.
      </span>
      {conv.syncUrl && <button className="link-btn ls-open" onClick={() => openUrl(conv.syncUrl!)} title={conv.syncUrl}>Open original ↗</button>}
    </div>
  );
}

/** "Sync now": Claude Code / Codex right away, and the extension is asked to send claude.ai and ChatGPT again. */
export function SyncNowButton({ className, onDone, compact }: { className?: string; onDone?: () => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = window.setTimeout(() => setMsg(null), 7000);
    return () => window.clearTimeout(t);
  }, [msg]);
  const run = () => {
    setBusy(true);
    setMsg(null);
    invoke<{ local: number; code: number }>("chatsync_now")
      .then((r) => {
        const n = r.local + r.code;
        setMsg(`${n ? `${n} new from Claude Code and Codex` : "Claude Code and Codex are up to date"}; the browser extension sends claude.ai and ChatGPT chats.`);
        onDone?.();
      })
      .catch((e) => setMsg(errorText(e)))
      .finally(() => setBusy(false));
  };
  return (
    <span className="ls-now">
      <button className={className ?? "btn btn-ghost btn-sm"} disabled={busy} onClick={run} title="Sync Claude and ChatGPT chats and Claude Code and Codex sessions now">
        {busy ? "Syncing…" : compact ? "⟳ Sync" : "⟳ Sync now"}
      </button>
      {msg && <span className="muted small ls-msg" role="status">{msg}</span>}
    </span>
  );
}

interface SourceStatus { id: SyncSource; label: string; kind: "chat" | "code"; on: boolean; last: number | null; chats?: number; messages?: number; sessions?: number }
interface SyncStatus { sources: SourceStatus[]; ignored: number; requested: number | null }

function SourceRow({ s, onToggle }: { s: SourceStatus; onToggle: (id: SyncSource, on: boolean) => void }) {
  const what = s.kind === "chat" ? `${s.chats ?? 0} chat${s.chats === 1 ? "" : "s"} · ${s.messages ?? 0} messages` : `${s.sessions ?? 0} session${s.sessions === 1 ? "" : "s"} in Code`;
  return (
    <label className="row toggle ls-row">
      <input type="checkbox" checked={s.on} onChange={(e) => onToggle(s.id, e.target.checked)} />
      <span className={"ls-badge ls-" + s.id}>{s.label}</span>
      <span className="grow small">{what}</span>
      <span className="muted small">{s.on ? (s.last ? `Last sync ${syncedAgo(s.last)}` : "Not synced yet") : "Off"}</span>
    </label>
  );
}

/** Settings → Live sync. */
export function LiveSyncSettings() {
  const [st, setSt] = useState<SyncStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = () => void invoke<SyncStatus>("chatsync_status").then((s) => { setSt(s); setErr(null); }).catch((e) => setErr(errorText(e)));
  useEffect(() => {
    load();
    const un = listen("omnex://chatsync", load);
    const t = window.setInterval(load, 15_000);
    return () => { window.clearInterval(t); void un.then((f) => f()); };
  }, []);
  const toggle = (id: SyncSource, on: boolean) => void invoke<SyncStatus>("chatsync_set", { source: id, on }).then(setSt).catch((e) => setErr(errorText(e)));
  const chats = st?.sources.filter((s) => s.kind === "chat") ?? [];
  const code = st?.sources.filter((s) => s.kind === "code") ?? [];
  return (
    <>
      <div className="card ls-card">
        <h3>Claude and ChatGPT chats</h3>
        <p className="muted small">
          The Omnex browser extension sends the chats you use on claude.ai and chatgpt.com into AI Chat as they happen: every message, in order, never twice.
          Open one in AI Chat to continue it on your Claude or ChatGPT account with the whole conversation as context. Messages written there and in Omnex both show, each labeled.
        </p>
        {err && <div className="alert alert-error">{err}</div>}
        {chats.map((s) => <SourceRow key={s.id} s={s} onToggle={toggle} />)}
      </div>
      <div className="card ls-card">
        <h3>Claude Code and Codex sessions</h3>
        <p className="muted small">
          Sessions the Claude Code or Codex app is writing in one of your Code environments show up on the Code page by themselves and update live: messages, tool calls and file edits.
          Send a message there to continue one in Omnex with its full history.
        </p>
        {code.map((s) => <SourceRow key={s.id} s={s} onToggle={toggle} />)}
      </div>
      <div className="card ls-card">
        <h3>Sync now</h3>
        <div className="row wrap">
          <SyncNowButton className="btn" onDone={load} />
          {!!st?.ignored && (
            <button className="btn btn-ghost btn-sm" onClick={() => void invoke<number>("chatsync_forget_deleted").then((n) => { setNote(`${n} deleted chat${n === 1 ? "" : "s"} will sync again.`); load(); }).catch((e) => setErr(errorText(e)))} title="Synced chats you deleted stay deleted until you do this">
              Let {st.ignored} deleted chat{st.ignored === 1 ? "" : "s"} sync again
            </button>
          )}
        </div>
        {note && <p className="muted small">{note}</p>}
        <p className="muted small">Live sync only reads: Omnex never changes your chats on claude.ai or chatgpt.com, or the Claude Code and Codex session files.</p>
      </div>
    </>
  );
}
