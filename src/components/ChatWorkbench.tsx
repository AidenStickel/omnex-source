// 5.7 AI Chat toolbar + right-side panels (owner's design, 2026-11-30):
// ☰ hide session rail · >_ Terminal · ± Changes · 🌐 Browser · 📁 Files · … More.
// Click a button to open its panel on the right, click again to hide it. Each chat remembers its panel.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { errorText } from "../lib/api";
import { hunks, lineDiff, workbench, type ChangeDiff, type ChangeRow, type ChatFile, type FolderEntry, type PanelId, type Preview } from "../lib/workbench";
import { ChatSidePanel } from "./ChatSidePanel";
import { ConfirmDialog } from "./ConfirmDialog";
import { BrowserAgent } from "./BrowserAgent";

// ---------- icons (line icons in the style of the reference) ----------
const I = {
  rail: <svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9 4.5v15M5.8 8.5h1.4M5.8 11.5h1.4M5.8 14.5h1.4" /></svg>,
  terminal: <svg viewBox="0 0 24 24"><path d="M5 7l5 5-5 5M12.5 17H19" /></svg>,
  changes: <svg viewBox="0 0 24 24"><rect x="4.5" y="3.5" width="15" height="17" rx="2.5" /><path d="M12 7.5v6M9 10.5h6M9 16.5h6" /></svg>,
  browser: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.6 2.4 3.9 5.2 3.9 8.5s-1.3 6.1-3.9 8.5c-2.6-2.4-3.9-5.2-3.9-8.5s1.3-6.1 3.9-8.5z" /></svg>,
  files: <svg viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 012-2h4l2 2.2h7a2 2 0 012 2v8.8a2 2 0 01-2 2h-13a2 2 0 01-2-2z" /></svg>,
  more: <svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="18" cy="12" r="1.3" /></svg>,
};
export const PANEL_INFO: Record<PanelId, { label: string; keys: string }> = {
  details: { label: "Chat details", keys: "" },
  terminal: { label: "Terminal", keys: "Ctrl+`" },
  changes: { label: "Changes", keys: "Ctrl+Shift+G" },
  browser: { label: "Browser", keys: "Ctrl+Shift+O" },
  files: { label: "Files", keys: "Ctrl+Shift+E" },
};

export function ChatToolbar(props: {
  railHidden: boolean;
  onToggleRail: () => void;
  panel: PanelId | null;
  onPanel: (p: PanelId) => void;
  more: { label: string; onClick: () => void; on?: boolean }[];
}) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);
  const btn = (id: PanelId, icon: React.ReactNode) => (
    <button className={"cw-btn" + (props.panel === id ? " on" : "")} onClick={() => props.onPanel(id)} title={`${PANEL_INFO[id].label} (${PANEL_INFO[id].keys})`} aria-label={PANEL_INFO[id].label} aria-pressed={props.panel === id}>
      {icon}
    </button>
  );
  return (
    <div className="cw-bar" role="toolbar" aria-label="Chat tools" ref={ref}>
      <button className={"cw-btn" + (props.railHidden ? " on" : "")} onClick={props.onToggleRail} title={`${props.railHidden ? "Show" : "Hide"} session rail (Ctrl+Shift+L)`} aria-label="Hide session rail" aria-pressed={props.railHidden}>{I.rail}</button>
      {btn("terminal", I.terminal)}
      {btn("changes", I.changes)}
      {btn("browser", I.browser)}
      {btn("files", I.files)}
      <button className={"cw-btn" + (menu ? " on" : "")} onClick={() => setMenu((m) => !m)} title="More" aria-label="More" aria-haspopup="menu" aria-expanded={menu}>{I.more}</button>
      {menu && (
        <div className="cw-menu" role="menu">
          <button role="menuitemcheckbox" aria-checked={props.panel === "details"} onClick={() => { props.onPanel("details"); setMenu(false); }}>
            <span className="grow">Chat details</span>{props.panel === "details" && <span aria-hidden>✓</span>}
          </button>
          {props.more.map((m) => (
            <button key={m.label} role="menuitem" onClick={() => { m.onClick(); setMenu(false); }}>
              <span className="grow">{m.label}</span>{m.on && <span aria-hidden>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- the panel host ----------
type Ctx = { conversationId: string | null; projectId: string; projectName?: string };

export function WorkPanel(props: Ctx & { panel: PanelId; onClose: () => void; mountedTerminal: boolean }) {
  const [folder, setFolder] = useState<string | null>(null);
  const loadFolder = useCallback(() => void workbench.folder(props.projectId).then(setFolder).catch(() => setFolder(null)), [props.projectId]);
  useEffect(loadFolder, [loadFolder]);
  const pick = () => void workbench.pickFolder(props.projectId).then((f) => f && setFolder(f)).catch(() => {});
  const title = PANEL_INFO[props.panel].label;
  return (
    <aside className={"chat-side cw-panel cw-" + props.panel} aria-label={title}>
      {props.panel !== "details" && (
        <div className="cw-head">
          <span className="cw-title grow">{title}</span>
          {props.panel !== "browser" && (
            <button className="link-btn small" onClick={pick} title={folder ?? "Choose the folder this project's chats work in"}>
              {folder ? `📁 ${folder.split(/[\\/]/).filter(Boolean).pop()}` : "Choose project folder"}
            </button>
          )}
          <button className="cw-x" onClick={props.onClose} aria-label={`Hide ${title}`}>✕</button>
        </div>
      )}
      {props.panel === "details" && <ChatSidePanel projectName={props.projectName} />}
      {props.panel === "changes" && <ChangesPanel {...props} folder={folder} />}
      {props.panel === "files" && <FilesPanel {...props} folder={folder} onPick={pick} />}
      {props.panel === "browser" && <BrowserPanel />}
      {/* The terminal stays mounted (hidden) once opened, so the shell keeps running while you look at other panels. */}
      {props.mountedTerminal && <TerminalPanel folder={folder} hidden={props.panel !== "terminal"} />}
    </aside>
  );
}

// ---------- Terminal ----------
type Session = { id: string; title: string; term: Terminal; fit: FitAddon; el: HTMLDivElement; exited: boolean };

export function TerminalPanel(props: { folder: string | null; hidden: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sessionsRef = useRef<Session[]>([]);
  sessionsRef.current = sessions;

  const opening = useRef(false);
  const open = useCallback(async () => {
    if (opening.current) return;
    opening.current = true;
    setError(null);
    const el = document.createElement("div");
    el.className = "cw-term-view";
    host.current?.appendChild(el);
    const term = new Terminal({
      fontFamily: "'Cascadia Mono', 'Cascadia Code', Consolas, 'SF Mono', Menlo, monospace",
      fontSize: 13, cursorBlink: true, allowTransparency: true, scrollback: 5000,
      theme: { background: "#00000000", foreground: "#ece8ff", cursor: "#5eead4", selectionBackground: "#7c3aed66", black: "#1e1a30", brightBlack: "#6b6585", magenta: "#f472b6", cyan: "#5eead4", blue: "#a78bfa", green: "#86efac", yellow: "#fcd34d", red: "#fca5a5" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    try { fit.fit(); } catch { /* not visible yet */ }
    try {
      const r = await workbench.termOpen(props.folder, term.cols || 80, term.rows || 24);
      const s: Session = { id: r.id, title: `${r.shell} · ${r.cwd.split(/[\\/]/).filter(Boolean).pop() ?? r.cwd}`, term, fit, el, exited: false };
      term.onData((d) => void workbench.termWrite(r.id, d).catch(() => {}));
      term.onResize(({ cols, rows }) => void workbench.termResize(r.id, cols, rows).catch(() => {}));
      setSessions((ss) => [...ss, s]);
      setActive(r.id);
      window.setTimeout(() => term.focus(), 30);
    } catch (e) {
      term.dispose(); el.remove();
      setError(errorText(e));
    } finally {
      opening.current = false;
    }
  }, [props.folder]);

  useEffect(() => {
    const a = workbench.onTermData(({ id, data }) => sessionsRef.current.find((s) => s.id === id)?.term.write(data));
    const b = workbench.onTermExit(({ id }) => setSessions((ss) => ss.map((s) => (s.id === id ? (s.term.write("\r\n\x1b[2m[process exited]\x1b[0m\r\n"), { ...s, exited: true }) : s))));
    return () => {
      void a.then((f) => f()); void b.then((f) => f());
      sessionsRef.current.forEach((s) => { void workbench.termClose(s.id).catch(() => {}); s.term.dispose(); });
    };
  }, []);
  useEffect(() => { if (!props.hidden && sessionsRef.current.length === 0) void open(); }, [props.hidden, open]);
  // show only the active session, refit on show/resize
  useEffect(() => {
    sessions.forEach((s) => (s.el.style.display = s.id === active ? "block" : "none"));
    const s = sessions.find((x) => x.id === active);
    if (s && !props.hidden) window.setTimeout(() => { try { s.fit.fit(); s.term.focus(); } catch { /* hidden */ } }, 20);
  }, [active, sessions, props.hidden]);
  useEffect(() => {
    if (!host.current) return;
    const ro = new ResizeObserver(() => sessionsRef.current.forEach((s) => { if (s.el.style.display !== "none") try { s.fit.fit(); } catch { /* hidden */ } }));
    ro.observe(host.current);
    return () => ro.disconnect();
  }, []);
  const close = (id: string) => {
    const s = sessions.find((x) => x.id === id);
    void workbench.termClose(id).catch(() => {});
    s?.term.dispose(); s?.el.remove();
    const rest = sessions.filter((x) => x.id !== id);
    setSessions(rest);
    setActive(rest[rest.length - 1]?.id ?? null);
  };

  return (
    <div className="cw-term" style={{ display: props.hidden ? "none" : "flex" }}>
      <div className="cw-tabs">
        {sessions.map((s) => (
          <span key={s.id} className={"cw-tab" + (s.id === active ? " on" : "") + (s.exited ? " off" : "")}>
            <button onClick={() => setActive(s.id)}>{s.title}</button>
            <button className="cw-tab-x" onClick={() => close(s.id)} aria-label={`Close ${s.title}`}>✕</button>
          </span>
        ))}
        <button className="cw-tab-add" onClick={() => void open()} title="New terminal" aria-label="New terminal">＋</button>
      </div>
      {error && <p className="tone-warn small cw-pad">{error}</p>}
      <div className="cw-term-host" ref={host} />
      <p className="muted small cw-pad cw-foot">You type here; the AI can't. AI commands still need your approval in the chat.</p>
    </div>
  );
}

// ---------- Changes ----------
const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const SOURCE: Record<string, string> = { "ai-action": "AI", studio: "Developer Studio", revert: "Undo" };
const base = (p: string) => p.split(/[\\/]/).pop() ?? p;

function ChangesPanel(props: Ctx & { folder: string | null }) {
  const [rows, setRows] = useState<ChangeRow[] | null>(null);
  const [scope, setScope] = useState<"chat" | "all">("chat");
  const [open, setOpen] = useState<{ row: ChangeRow; diff: ChangeDiff } | null>(null);
  const [git, setGit] = useState<{ status: string; diff: string } | { error: string } | null>(null);
  const [confirm, setConfirm] = useState<ChangeRow | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    void workbench.changes(scope === "chat" ? props.conversationId : null, scope === "chat" ? props.projectId : null).then(setRows).catch((e) => setMsg(errorText(e)));
  }, [scope, props.conversationId, props.projectId]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!props.folder) { setGit(null); return; }
    void Promise.all([workbench.gitView(props.folder, "status"), workbench.gitView(props.folder, "diff")])
      .then(([s, d]) => setGit(s.success ? { status: s.stdout, diff: d.stdout } : { error: s.stderr || "Not a Git repository." }))
      .catch((e) => setGit({ error: errorText(e) }));
  }, [props.folder, rows]);
  const show = (row: ChangeRow) => void workbench.diff(row.id).then((diff) => setOpen({ row, diff })).catch((e) => setMsg(errorText(e)));
  const revert = (row: ChangeRow) => void workbench.revert(row.id).then(() => { setOpen(null); setMsg(`Put ${base(row.path)} back the way it was.`); load(); }).catch((e) => setMsg(errorText(e)));

  if (open) {
    const d = open.diff;
    const lines = d.before != null && d.after != null ? hunks(lineDiff(d.before, d.after)) : null;
    return (
      <div className="cw-body">
        <div className="row cw-pad"><button className="link-btn" onClick={() => setOpen(null)}>← All changes</button><span className="grow" />
          {open.row.revertable && <button className="btn btn-sm" onClick={() => setConfirm(open.row)}>↶ Undo this change</button>}</div>
        <div className="cw-path cw-pad" title={d.path}>{d.path}</div>
        {!d.beforeKept && <p className="muted small cw-pad">The original was over 2 MB, so only the current file is shown.</p>}
        {d.binary && <p className="muted small cw-pad">Binary file: no text diff.</p>}
        {!d.exists && <p className="tone-warn small cw-pad">The file no longer exists.</p>}
        {lines && (
          <pre className="cw-diff">{lines.map((l, k) => ("gap" in l ? <div key={k} className="gap">⋯ {l.gap} unchanged lines</div> : <div key={k} className={l.t === "+" ? "add" : l.t === "-" ? "del" : ""}>{l.t} {l.s}</div>))}</pre>
        )}
        {confirm && <ConfirmDialog title="Undo this change?" body={`${base(confirm.path)} goes back to how it was before Omnex changed it${confirm.isNew ? " (it was new, so it will be deleted)" : ""}.`} confirmLabel="Undo change" onConfirm={() => { revert(confirm); setConfirm(null); }} onCancel={() => setConfirm(null)} />}
      </div>
    );
  }
  return (
    <div className="cw-body">
      <div className="seg cw-seg">
        <button className={scope === "chat" ? "on" : ""} onClick={() => setScope("chat")}>This chat & project</button>
        <button className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>Everything</button>
      </div>
      {msg && <p className="small cw-pad">{msg}</p>}
      {rows === null ? <p className="muted small cw-pad">Loading…</p> : rows.length === 0 ? (
        <p className="muted small cw-pad">Nothing yet. Files the AI writes (with your approval) and saves from Developer Studio show up here with a diff, and you can undo them.</p>
      ) : (
        <ul className="cw-list">
          {rows.map((r) => (
            <li key={r.id}>
              <button className="cw-item" onClick={() => show(r)} title={r.path}>
                <span className={"cw-badge " + (r.isNew ? "new" : r.source === "revert" ? "undo" : "mod")}>{r.isNew ? "A" : r.source === "revert" ? "↶" : "M"}</span>
                <span className="grow cw-name">{base(r.path)}<small>{r.path.replace(/[\\/][^\\/]*$/, "")}</small></span>
                <span className="muted small">{SOURCE[r.source] ?? r.source} · {ago(r.at)}{r.state === "edited" ? " · edited since" : r.state === "missing" ? " · deleted" : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {props.folder && git && (
        <section className="cw-git">
          <div className="cw-sub">Git · {base(props.folder)}</div>
          {"error" in git ? <p className="muted small cw-pad">{git.error.split("\n")[0]}</p> : (
            <>
              <pre className="cw-diff small">{git.status || "Clean."}</pre>
              {git.diff && <pre className="cw-diff">{git.diff.split("\n").slice(0, 400).map((l, k) => <div key={k} className={l.startsWith("+") && !l.startsWith("+++") ? "add" : l.startsWith("-") && !l.startsWith("---") ? "del" : l.startsWith("@@") ? "gap" : ""}>{l}</div>)}</pre>}
            </>
          )}
        </section>
      )}
    </div>
  );
}

// ---------- Files ----------
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function FilesPanel(props: Ctx & { folder: string | null; onPick: () => void }) {
  const [chat, setChat] = useState<ChatFile[]>([]);
  const [changed, setChanged] = useState<string[]>([]);
  const [rel, setRel] = useState("");
  const [entries, setEntries] = useState<FolderEntry[] | null>(null);
  const [preview, setPreview] = useState<{ path: string; p: Preview } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (props.conversationId) void workbench.chatFiles(props.conversationId).then(setChat).catch(() => setChat([]));
    else setChat([]);
    void workbench.changes(props.conversationId, props.projectId).then((r) => setChanged([...new Set(r.filter((x) => x.state !== "missing").map((x) => x.path))].slice(0, 30))).catch(() => {});
  }, [props.conversationId, props.projectId]);
  useEffect(() => {
    if (!props.folder) { setEntries(null); return; }
    void workbench.folderFiles(props.folder, rel).then(setEntries).catch((e) => { setEntries([]); setMsg(errorText(e)); });
  }, [props.folder, rel]);
  const join = (r: string) => (props.folder ? `${props.folder.replace(/[\\/]$/, "")}${props.folder.includes("\\") ? "\\" : "/"}${r.replace(/\//g, props.folder.includes("\\") ? "\\" : "/")}` : r);
  const look = (path: string) => void workbench.preview(path).then((p) => setPreview({ path, p })).catch((e) => setMsg(errorText(e)));
  const acts = (path: string) => (
    <span className="cw-acts">
      <button className="link-btn small" onClick={() => look(path)}>Preview</button>
      <button className="link-btn small" onClick={() => void workbench.open(path).catch((e) => setMsg(errorText(e)))}>Open</button>
      <button className="link-btn small" onClick={() => void workbench.open(path, true).catch((e) => setMsg(errorText(e)))}>Reveal</button>
    </span>
  );
  const crumbs = useMemo(() => (rel ? rel.split("/") : []), [rel]);
  return (
    <div className="cw-body">
      {msg && <p className="tone-warn small cw-pad">{msg}</p>}
      <div className="cw-sub">In this chat</div>
      {chat.length ? (
        <ul className="cw-list">{chat.map((f) => <li key={f.path} className="cw-file"><span className="grow cw-name">{f.kind === "image" ? "🖼" : "📄"} {f.name}<small>{size(f.bytes)}</small></span>{acts(f.path)}</li>)}</ul>
      ) : <p className="muted small cw-pad">{props.conversationId ? "Files you attach with ＋ appear here." : "Start or open a chat to see its files."}</p>}
      {changed.length > 0 && (
        <>
          <div className="cw-sub">Changed through Omnex</div>
          <ul className="cw-list">{changed.map((p) => <li key={p} className="cw-file"><span className="grow cw-name">✎ {base(p)}<small>{p.replace(/[\\/][^\\/]*$/, "")}</small></span>{acts(p)}</li>)}</ul>
        </>
      )}
      <div className="cw-sub">Project folder</div>
      {!props.folder ? (
        <div className="cw-pad"><p className="muted small">Pick the folder this project's chats work in. The terminal starts there, and its files and Git changes show here.</p><button className="btn btn-sm" onClick={props.onPick}>Choose project folder</button></div>
      ) : (
        <>
          <div className="cw-crumbs cw-pad">
            <button className="link-btn small" onClick={() => setRel("")}>{base(props.folder)}</button>
            {crumbs.map((c, k) => <span key={k}> / <button className="link-btn small" onClick={() => setRel(crumbs.slice(0, k + 1).join("/"))}>{c}</button></span>)}
          </div>
          <ul className="cw-list">
            {(entries ?? []).map((e) => (
              <li key={e.path} className="cw-file">
                {e.directory ? (
                  <button className="cw-item grow" onClick={() => setRel(e.path)}><span className="grow cw-name">📁 {base(e.path)}</span></button>
                ) : (
                  <><span className="grow cw-name">📄 {base(e.path)}<small>{size(e.bytes)}</small></span>{acts(join(e.path))}</>
                )}
              </li>
            ))}
            {entries?.length === 0 && <li className="muted small cw-pad">Empty folder.</li>}
          </ul>
        </>
      )}
      {preview && (
        <div className="cw-preview">
          <div className="row cw-pad"><span className="grow cw-path">{base(preview.path)}</span><button className="cw-x" onClick={() => setPreview(null)} aria-label="Close preview">✕</button></div>
          {preview.p.kind === "text" ? <pre className="cw-diff">{preview.p.text.slice(0, 60000)}</pre> : preview.p.kind === "image" ? <img src={preview.p.src} alt={base(preview.path)} /> : <p className="muted small cw-pad">{preview.p.kind === "large" ? `Too large to preview (${size(preview.p.bytes)}). Use Open.` : "No preview for this kind of file. Use Open."}</p>}
        </div>
      )}
    </div>
  );
}

// ---------- Browser ----------
/** 5.10: `start` opens a page (the Code page's Preview passes the dev server's address). */
export function BrowserPanel(props: { start?: string | null } = {}) {
  const view = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const last = useRef<string | null>(null);
  const rect = () => {
    const r = view.current?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  };
  const place = useCallback((go: string | null) => {
    const r = rect();
    // Hidden (another page, or the panel collapsed): hide the web view so it never floats over the app.
    if (!r || r.w < 20 || r.h < 20 || !view.current?.offsetParent) { void workbench.browserHide().catch(() => {}); return; }
    void workbench.browserShow(go, r).then((x) => { setError(null); if (x.url) { setUrl(x.url); setTyped(x.url); } }).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("omnex.browserUrl"); } catch { /* ignore */ }
    place(props.start ?? saved);
    const un = workbench.onBrowserUrl((u) => { setUrl(u); setTyped(u); last.current = u; try { localStorage.setItem("omnex.browserUrl", u); } catch { /* ignore */ } });
    const ro = new ResizeObserver(() => place(null));
    if (view.current) ro.observe(view.current);
    const onWin = () => place(null);
    window.addEventListener("resize", onWin);
    return () => { void un.then((f) => f()); ro.disconnect(); window.removeEventListener("resize", onWin); void workbench.browserHide().catch(() => {}); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place]);
  useEffect(() => { if (props.start) place(props.start); }, [props.start, place]);
  const nav = (a: "back" | "forward" | "reload" | "external") => void workbench.browserNav(a).catch((e) => setError(errorText(e)));
  return (
    <div className="cw-browser">
      <form className="cw-addr" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) void workbench.browserNav("go", typed.trim()).then((x) => setUrl(x.url)).catch((er) => setError(errorText(er))); }}>
        <button type="button" className="cw-btn sm" onClick={() => nav("back")} aria-label="Back">‹</button>
        <button type="button" className="cw-btn sm" onClick={() => nav("forward")} aria-label="Forward">›</button>
        <button type="button" className="cw-btn sm" onClick={() => nav("reload")} aria-label="Reload">↻</button>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search or enter a web address" aria-label="Address" spellCheck={false} />
        <button type="button" className="cw-btn sm" onClick={() => nav("external")} title="Open in your browser" aria-label="Open in your browser">↗</button>
      </form>
      {error && <p className="tone-warn small cw-pad">{error}</p>}
      <BrowserAgent />
      <div className="cw-view" ref={view} data-url={url}>
        <p className="muted small">Loading the page…</p>
      </div>
    </div>
  );
}
