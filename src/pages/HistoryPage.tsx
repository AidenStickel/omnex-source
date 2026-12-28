// 5.9 (N92/N93): one history across every AI. Omnex chats, Claude Code and Codex sessions, and
// imported claude.ai / ChatGPT exports in one searchable list, with folders, tags, archive and
// "Continue in another AI" (a new chat with a carry-over brief, on the AI you pick).
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api, errorText, NAVIGATE, requestOpenConversation, workspaces, type Conversation, type Project } from "../lib/api";
import { aiLook, aiName } from "../lib/aiColors";
import { useProviders } from "../lib/providers";
import { PREFILL_COMPOSER } from "../components/MissionControl";
import { OpenSharedLink } from "../components/Share";
import { CodeHistoryRows } from "../components/code/CodeBoard";
import { SyncBadge, SyncNowButton } from "../components/LiveSync";
import { EverythingSearch } from "../components/EverythingSearch";
import { EVERYTHING_QUERY, takePendingEverything } from "../lib/everything";

type External = { source: string; id: string; title: string; folder: string | null; updatedAt: number; messages: number };
interface Row {
  key: string;
  kind: "omnex" | "external";
  source: string;
  sourceLabel: string;
  title: string;
  sub: string;
  updatedAt: number;
  messages: number;
  conv?: Conversation;
  ext?: External;
}
const EXT_LABEL: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", claude: "claude.ai", chatgpt: "ChatGPT" };

function ago(ms: number) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : s < 86400 * 30 ? `${Math.round(s / 86400)} d ago` : new Date(ms).toLocaleDateString();
}

/** Starts a new chat on `modelKey` with `text` in the message box. */
export function continueIn(modelKey: string, text: string) {
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
  window.setTimeout(() => {
    requestOpenConversation(null);
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER, { detail: { text, modelKey } })), 150);
  }, 150);
}

/** Folder, tags and archive for one Omnex chat. */
export function OrganizeDialog(props: { conv: Conversation; onClose: () => void; onSaved?: () => void }) {
  const [folder, setFolder] = useState(props.conv.folder ?? "");
  const [tags, setTags] = useState((props.conv.tags ?? []).join(", "));
  const [known, setKnown] = useState<{ folders: string[]; tags: string[] }>({ folders: [], tags: [] });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => void invoke<{ folders: string[]; tags: string[] }>("history_folders").then(setKnown).catch(() => {}), []);
  const save = () =>
    void invoke("conversation_organize", { id: props.conv.id, folder, tags: tags.split(/[,\n]/).map((t) => t.trim()).filter(Boolean), archived: null })
      .then(() => { props.onSaved?.(); props.onClose(); })
      .catch((e) => setErr(errorText(e)));
  return (
    <div className="modal-backdrop" role="presentation" onClick={props.onClose}>
      <div className="modal" role="dialog" aria-labelledby="org-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="org-title">Organize "{props.conv.title}"</h2>
        <label className="field">
          <span>Folder</span>
          <input className="input" list="org-folders" value={folder} maxLength={60} placeholder="No folder" onChange={(e) => setFolder(e.target.value)} autoFocus />
          <datalist id="org-folders">{known.folders.map((f) => <option key={f} value={f} />)}</datalist>
        </label>
        <label className="field">
          <span>Tags (comma separated)</span>
          <input className="input" value={tags} placeholder="e.g. work, ideas" onChange={(e) => setTags(e.target.value)} />
        </label>
        {known.tags.length > 0 && (
          <div className="row wrap small">
            {known.tags.map((t) => (
              <button key={t} className="chip" onClick={() => setTags((x) => (x.split(",").map((s) => s.trim()).includes(t) ? x : x ? `${x}, ${t}` : t))}>#{t}</button>
            ))}
          </div>
        )}
        {err && <div className="alert alert-error">{err}</div>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}

/** "Continue in another AI": pick the AI, then a new chat opens with the brief in the box. */
function MoveDialog(props: { row: Row; onClose: () => void }) {
  const { statuses, models } = useProviders();
  const options = useMemo(
    () =>
      statuses
        .filter((s) => s.available && s.kind !== "mock")
        .flatMap((s) => (models.get(s.id) ?? []).slice(0, 12).map((m) => ({ key: `${s.id}::${m.id}`, label: `${s.label}: ${m.label || m.id}` }))),
    [statuses, models],
  );
  const [pick, setPick] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!pick && options[0]) setPick(options[0].key); }, [options, pick]);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = props.row.kind === "omnex"
        ? await invoke<{ text: string }>("chat_brief", { conversationId: props.row.conv!.id })
        : await invoke<{ text: string }>("handoff_context", { source: props.row.ext!.source, id: props.row.ext!.id });
      continueIn(pick, r.text);
      props.onClose();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop" role="presentation" onClick={props.onClose}>
      <div className="modal" role="dialog" aria-labelledby="mv-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="mv-title">Continue in another AI</h2>
        <p className="muted small">Omnex starts a new chat on the AI you pick, with a summary of "{props.row.title}" in the message box. You check it, then send. The original chat stays where it is.</p>
        <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="AI to continue in">
          {options.length === 0 && <option value="">Loading AIs…</option>}
          {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
        {err && <div className="alert alert-error">{err}</div>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!pick || busy} onClick={() => void go()}>{busy ? "Preparing…" : "Continue there"}</button>
        </div>
      </div>
    </div>
  );
}

export function HistoryPage() {
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [ext, setExt] = useState<External[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [q, setQ] = useState("");
  const [deep, setDeep] = useState<Set<string> | null>(null);
  const [source, setSource] = useState("all");
  const [project, setProject] = useState("all");
  const [folder, setFolder] = useState("all");
  const [tag, setTag] = useState("all");
  const [archived, setArchived] = useState(false);
  const [organize, setOrganize] = useState<Conversation | null>(null);
  const [move, setMove] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  // N195: the palette's "Search everything for …" opens this page on Everything with its words.
  const [pendingQ, setPendingQ] = useState(() => takePendingEverything());
  const [everyKey, setEveryKey] = useState(0);
  const [mode, setMode] = useState<"chats" | "files" | "everything">(pendingQ !== null ? "everything" : "chats");
  useEffect(() => {
    const on = () => {
      const q = takePendingEverything();
      if (q === null) return;
      setPendingQ(q);
      setEveryKey((k) => k + 1);
      setMode("everything");
    };
    window.addEventListener(EVERYTHING_QUERY, on);
    return () => window.removeEventListener(EVERYTHING_QUERY, on);
  }, []);

  const load = () => {
    api.conversations().then(setConvs).catch((e) => setError(errorText(e)));
    invoke<{ items: External[] }>("handoff_list").then((r) => setExt(r.items)).catch(() => setExt([]));
    workspaces.projects().then(setProjects).catch(() => {});
  };
  useEffect(() => {
    load();
    const un = listen("omnex://conversation-updated", () => api.conversations().then(setConvs).catch(() => {}));
    // 5.11: chats synced live from claude.ai / ChatGPT appear without reopening the page.
    const un2 = listen("omnex://conversations-changed", () => api.conversations().then(setConvs).catch(() => {}));
    return () => { void un.then((f) => f()); void un2.then((f) => f()); };
  }, []);
  // Searching inside Omnex messages too (full-text index).
  useEffect(() => {
    const t = q.trim();
    if (t.length < 3) { setDeep(null); return; }
    const h = window.setTimeout(() => {
      workspaces.search(t, null).then((hits) => setDeep(new Set(hits.map((x) => x.conversationId)))).catch(() => setDeep(null));
    }, 250);
    return () => window.clearTimeout(h);
  }, [q]);

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "";
  const rows: Row[] = useMemo(() => {
    const a: Row[] = convs
      .filter((c) => !c.temporary)
      .map((c) => ({
        key: `o:${c.id}`, kind: "omnex", source: c.providerId, sourceLabel: aiName(c.providerId), title: c.title,
        sub: [c.model, projectName(c.projectId), c.folder ? `📁 ${c.folder}` : "", ...(c.tags ?? []).map((t) => `#${t}`)].filter(Boolean).join(" · "),
        updatedAt: c.updatedAt, messages: c.messageCount, conv: c,
      }));
    const b: Row[] = ext.map((e) => ({
      key: `x:${e.source}:${e.id}`, kind: "external", source: e.source, sourceLabel: EXT_LABEL[e.source] ?? e.source, title: e.title,
      sub: [EXT_LABEL[e.source], e.folder].filter(Boolean).join(" · "), updatedAt: e.updatedAt, messages: e.messages, ext: e,
    }));
    return [...a, ...b].sort((x, y) => y.updatedAt - x.updatedAt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convs, ext, projects]);

  const sources = useMemo(() => Array.from(new Set(rows.map((r) => r.source))), [rows]);
  const folders = useMemo(() => Array.from(new Set(convs.map((c) => c.folder ?? "").filter(Boolean))).sort(), [convs]);
  const tags = useMemo(() => Array.from(new Set(convs.flatMap((c) => c.tags ?? []))).sort(), [convs]);
  const term = q.trim().toLowerCase();
  const shown = rows.filter((r) => {
    if (source !== "all" && r.source !== source) return false;
    if (r.kind === "omnex") {
      const c = r.conv!;
      if (!!c.archived !== archived) return false;
      if (project !== "all" && c.projectId !== project) return false;
      if (folder !== "all" && (c.folder ?? "") !== folder) return false;
      if (tag !== "all" && !(c.tags ?? []).includes(tag)) return false;
    } else if (archived || project !== "all" || folder !== "all" || tag !== "all") {
      return false;
    }
    if (!term) return true;
    return `${r.title} ${r.sub}`.toLowerCase().includes(term) || (r.kind === "omnex" && !!deep?.has(r.conv!.id));
  }).slice(0, 300);

  const open = (r: Row) => {
    if (r.kind === "omnex") {
      window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
      window.setTimeout(() => requestOpenConversation(r.conv!.id), 150);
    } else setMove(r);
  };
  const setArchive = (c: Conversation, on: boolean) =>
    void invoke("conversation_organize", { id: c.id, folder: null, tags: null, archived: on }).then(load).catch((e) => setError(errorText(e)));

  return (
    <div className="page history-page">
      <div className="row">
        <h1 className="grow pg-dup">History</h1>
        <div className="seg" role="tablist">
          <button className={mode === "chats" ? "on" : ""} onClick={() => setMode("chats")}>Chats</button>
          <button className={mode === "files" ? "on" : ""} onClick={() => setMode("files")}>Inside files</button>
          <button className={mode === "everything" ? "on" : ""} onClick={() => setMode("everything")}>Everything</button>
        </div>
      </div>
      {mode === "everything" ? <EverythingSearch key={everyKey} initialQuery={pendingQ ?? ""} /> : mode === "files" ? <FileSearchPanel /> : <>
      <div className="row wrap">
        <p className="muted grow">Every chat in one place: Omnex chats on every AI, Claude Code and Codex sessions on this PC, and chats from claude.ai and ChatGPT (synced live by the browser extension, or imported).</p>
        <SyncNowButton onDone={load} />
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      {/* 5.9: a chat link becomes a chat here; an artifact link opens in a new chat to remix. */}
      <OpenSharedLink
        onChat={() => load()}
        onArtifact={(s) => {
          window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
          window.setTimeout(() => {
            requestOpenConversation(null);
            const fence = "```";
            const text = `I want to remix this shared artifact, "${s.title}". Show it first, then ask me what to change.\n\n${fence}${s.lang || "html"}\n${s.code}\n${fence}`;
            window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL_COMPOSER, { detail: text })), 150);
          }, 150);
        }}
      />
      <div className="row wrap history-bar">
        <input className="input grow" placeholder="Search titles, folders, tags and messages" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search history" />
        <select className="select" value={source} onChange={(e) => setSource(e.target.value)} aria-label="AI">
          <option value="all">Every AI</option>
          {sources.map((s) => <option key={s} value={s}>{EXT_LABEL[s] ?? aiName(s)}</option>)}
        </select>
        <select className="select" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="all">Every project</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {folders.length > 0 && (
          <select className="select" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Folder">
            <option value="all">Every folder</option>
            {folders.map((f) => <option key={f} value={f}>📁 {f}</option>)}
          </select>
        )}
        {tags.length > 0 && (
          <select className="select" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
            <option value="all">Every tag</option>
            {tags.map((t) => <option key={t} value={t}>#{t}</option>)}
          </select>
        )}
        <label className="row small"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived</label>
      </div>
      {/* 5.10: Code sessions sit with every chat, tagged Code. */}
      <CodeHistoryRows q={q} />
      <p className="muted small">{shown.length} of {rows.length} chats{deep && term ? " (message text searched too)" : ""}. Import claude.ai or ChatGPT exports from AI Chat → Continue where you left off.</p>
      <ul className="history-list">
        {shown.map((r) => {
          const look = aiLook(r.source);
          return (
            <li key={r.key} className="history-row">
              <span className="conv-av" style={{ background: look[1] }} aria-hidden>{r.kind === "omnex" ? look[0] : (EXT_LABEL[r.source] ?? "?")[0]}</span>
              <button className="history-open grow" onClick={() => open(r)} title={r.kind === "omnex" ? "Open this chat" : "Continue this chat in Omnex"}>
                <span className="conv-title">{r.title || "Untitled"}</span>
                <span className="muted small">{r.conv && <SyncBadge conv={r.conv} />}{r.sub} · {r.messages} messages · {ago(r.updatedAt)}</span>
              </button>
              <span className="history-actions">
                <button className="btn btn-sm" onClick={() => setMove(r)} title="Continue this chat in another AI">⇄ Another AI</button>
                {r.kind === "omnex" && (
                  <>
                    <button className="btn btn-sm btn-ghost" onClick={() => setOrganize(r.conv!)} title="Folder and tags">📁</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => setArchive(r.conv!, !r.conv!.archived)} title={r.conv!.archived ? "Unarchive" : "Archive"}>{r.conv!.archived ? "↩" : "🗄"}</button>
                  </>
                )}
              </span>
            </li>
          );
        })}
        {shown.length === 0 && <li className="muted">Nothing matches.</li>}
      </ul>
      </>}
      {organize && <OrganizeDialog conv={organize} onClose={() => setOrganize(null)} onSaved={load} />}
      {move && <MoveDialog row={move} onClose={() => setMove(null)} />}
    </div>
  );
}

interface FileHit { attachmentId: string; name: string; kind: string; conversationId: string | null; conversationTitle: string | null; snippet: string; createdAt: number }

/** 5.9: search inside the files attached in your chats (text, PDFs, Office files, and pictures with OCR on Windows). */
export function FileSearchPanel() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ hits: FileHit[]; searched: number; pendingOcr: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setErr(null);
    invoke<{ hits: FileHit[]; searched: number; pendingOcr: number }>("files_search", { query: q }).then(setRes).catch((e) => setErr(errorText(e))).finally(() => setBusy(false));
  };
  const open = (h: FileHit) => {
    if (!h.conversationId) return;
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
    window.setTimeout(() => requestOpenConversation(h.conversationId), 150);
  };
  return (
    <div className="card">
      <div className="row">
        <input className="input grow" placeholder="Search inside attached files: text, PDFs, Word, Excel, PowerPoint and the words in pictures" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} aria-label="Search inside files" />
        <button className="btn btn-sm btn-primary" disabled={busy || q.trim().length < 2} onClick={go}>{busy ? "Searching…" : "Search"}</button>
      </div>
      <p className="muted small">Text is read on this PC (pictures with Windows' built-in text recognition) and remembered, so the first search takes longest.</p>
      {err && <div className="alert alert-error">{err}</div>}
      {res && (
        <>
          <p className="muted small">{res.hits.length} match{res.hits.length === 1 ? "" : "es"} in {res.searched} files{res.pendingOcr > 0 ? ` · ${res.pendingOcr} pictures still to read: search again to include them` : ""}.</p>
          <ul className="history-list">
            {res.hits.map((h) => (
              <li key={h.attachmentId} className="history-row">
                <span aria-hidden>{h.kind === "picture" ? "🖼" : h.kind === "document" ? "📕" : "📄"}</span>
                <button className="history-open grow" onClick={() => open(h)} disabled={!h.conversationId}>
                  <span className="conv-title">{h.name}</span>
                  <span className="muted small">{h.snippet}</span>
                  <span className="muted small">{h.conversationTitle ?? "(not in a chat)"} · {new Date(h.createdAt).toLocaleDateString()}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
