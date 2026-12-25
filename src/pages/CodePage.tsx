// 5.10 Coding cockpit (N143–N156): the Code page. Its own page next to Chat, with the same side panel
// (Settings → Appearance picks the look and the menu; default look 7 Split Panel with menu 10 Icon
// launcher). Environments are local folders; each session is Claude Code or Codex in its own worktree.
import { GlassRing } from "../components/GlassRing";
import { useGreeting } from "../lib/greeting";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { agentName, codeCall, OPEN_CODE_SESSION, stateOf, useCodeState, type Environment, type ExternalSession, type Host, type Mode, type Session, type Snapshot } from "../lib/code";
import { agentOptions, isAcp } from "../lib/acp";
import { useLook } from "../lib/looks";
import { errorText } from "../lib/api";
import { SidePanel } from "../components/code/SidePanel";
import { EnvDialog, EnvList, EnvPicker, ImportDialog, SyncBanner } from "../components/code/Envs";
import { Composer, KeepGoingDialog, ModeChip, PickChip, SessionComposer, Transcript } from "../components/code/SessionView";
import { ProofCard } from "../components/code/ProofCard";
import { boardLabel } from "../lib/proof";
import { PrPanel, ReviewPanel } from "../components/code/Review";
import { FilesPanel, InstructionsPanel, RunPanel, TermPanel, ToolsPanel } from "../components/code/Panels";
// Voice lines panel: loaded when opened (keeps start-up small).
const VoicePanel = lazy(() => import("../components/code/VoicePanel").then((m) => ({ default: m.VoicePanel })));
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Ico } from "../components/code/Ico";
import "../code.css";
import "../code2.css";
import { TOGGLE_SIDE_PANEL } from "../lib/shellEvents";
import { HomeAiBar, PlaceChip, useHomeCheck } from "../components/code/HomeAi";
import { loadHomeAi, otherPlace, placeName, placeOf, placeTitle, saveHomeAi, startDecision, type HomeAi, type HomeCheck, type Place } from "../lib/homeAi";

type Panel = "changes" | "terminal" | "files" | "run" | "test" | "pr" | "instructions" | "tools" | "voice";
const ENV_KEY = "omnex.codeEnv";
const SES_KEY = "omnex.codeSession";
const SIDE_KEY = "omnex.codeSideHidden";
const OPTS_KEY = "omnex.codeStart";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage unavailable */ } };

/** agent: claude | codex | acp:<id> (N182). */
interface StartOpts { agent: string; account: string; model: string; effort: string; mode: Mode; worktree: boolean; place: Place }
const DEFAULT_OPTS: StartOpts = { agent: "claude", account: "", model: "smart", effort: "high", mode: "ask", worktree: true, place: "cloud" };

function useHosts() {
  const [h, setH] = useState<{ server: { name: string } | null; isServer: boolean }>({ server: null, isServer: false });
  useEffect(() => { void invoke<typeof h>("code_hosts").then(setH).catch(() => {}); }, []);
  return h;
}

function Board({ snap, onOpen }: { snap: Snapshot; onOpen: (id: string) => void }) {
  const need = snap.sessions.filter((s) => stateOf(s) === "need");
  const run = snap.sessions.filter((s) => stateOf(s) === "run");
  if (!need.length && !run.length) return null;
  return (
    <div className="cx-board" aria-label="Session board">
      {need.map((s) => <button key={s.id} className="cx-bchip cx-need" onClick={() => onOpen(s.id)} title={s.waiting ?? "Needs you"}><i className="cx-dot cx-need" />{s.title}</button>)}
      {run.map((s) => <button key={s.id} className="cx-bchip" onClick={() => onOpen(s.id)}><i className="cx-dot cx-run" />{s.title}</button>)}
    </div>
  );
}

export function CodePage() {
  const look = useLook();
  const greeting = useGreeting();
  const hosts = useHosts();
  const [host, setHost] = useState<Host>("local");
  const { state: snap, error, reload } = useCodeState(host);
  const [envId, setEnvId] = useState<string | null>(() => read(ENV_KEY));
  const [sessionId, setSessionId] = useState<string | null>(() => read(SES_KEY));
  const [dialog, setDialog] = useState<null | "new" | "import" | { edit: Environment }>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  // 5.12: Ctrl+B (from App) hides or shows the side panel, remembered on this device.
  const [sideHidden, setSideHidden] = useState(() => read(SIDE_KEY) === "1");
  useEffect(() => {
    const t = () => setSideHidden((h) => { write(SIDE_KEY, h ? null : "1"); return !h; });
    window.addEventListener(TOGGLE_SIDE_PANEL, t);
    return () => window.removeEventListener(TOGGLE_SIDE_PANEL, t);
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const [keepGoing, setKeepGoing] = useState<false | true | Place>(false);
  // 5.14 (N181): the Home AI preset and the server check (only while Home is picked).
  const [homeAi, setHomeAiRaw] = useState<HomeAi>(loadHomeAi);
  const setHomeAi = (h: HomeAi) => { setHomeAiRaw(h); saveHomeAi(h); };
  const [homeWarned, setHomeWarned] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; body: string; label: string; danger?: boolean; run: () => void } | null>(null);
  const [opts, setOpts] = useState<StartOpts>(() => { try { return { ...DEFAULT_OPTS, ...JSON.parse(read(OPTS_KEY) ?? "{}") }; } catch { return DEFAULT_OPTS; } });
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const home = opts.place === "home";
  const { check: homeCheck, recheck } = useHomeCheck(home && !sessionId, homeAi, host);

  useEffect(() => { write(ENV_KEY, envId); }, [envId]);
  useEffect(() => { write(SES_KEY, sessionId); }, [sessionId]);
  useEffect(() => { write(OPTS_KEY, JSON.stringify(opts)); }, [opts]);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const h = (e: Event) => { const id = (e as CustomEvent<string>).detail; setHost("local"); setSessionId(id); };
    window.addEventListener(OPEN_CODE_SESSION, h);
    return () => window.removeEventListener(OPEN_CODE_SESSION, h);
  }, []);
  // Detected folders from the last two weeks are added on open (when that's on in Settings).
  useEffect(() => { if (host === "local") void codeCall({ type: "autoAdd" }).catch(() => {}); }, [host]);
  // New session: Ctrl+N on this page.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "n") {
        if (!(document.querySelector(".code-page") as HTMLElement | null)?.offsetParent) return;
        e.preventDefault();
        setSessionId(null);
        setPanel(null);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const session: Session | null = useMemo(() => snap?.sessions.find((s) => s.id === sessionId) ?? null, [snap, sessionId]);
  const env: Environment | null = useMemo(() => {
    if (!snap) return null;
    // 5.12: a session whose environment was removed has none (never another project's).
    if (session) return snap.envs.find((e) => e.id === session.envId) ?? null;
    return snap.envs.find((e) => e.id === envId) ?? snap.envs[0] ?? null;
  }, [snap, session, envId]);

  const call = useCallback(<T,>(a: Record<string, unknown>, done?: string) => codeCall<T>(a, host).then((r) => { if (done) setToast(done); reload(); return r; }).catch((e) => { setToast(errorText(e)); throw e; }), [host, reload]);

  const envAction = (e: Environment, a: string) => {
    switch (a) {
      case "open": void call({ type: "openFolder", path: e.folders[0] ?? "" }); break;
      case "edit": setDialog({ edit: e }); break;
      case "commands": setEnvId(e.id); setSessionId(null); setPanel("run"); break;
      case "instructions": setEnvId(e.id); setPanel("instructions"); break;
      case "tools": setEnvId(e.id); setPanel("tools"); break;
      case "export": void call<{ path: string | null }>({ type: "envExport", id: e.id }).then((r) => r.path && setToast(`Saved ${r.path}`)); break;
      // 5.12: opening the CLI no longer rewrites CLAUDE.md and AGENTS.md (Instructions → Save does that).
      case "useclaude": void call({ type: "envUse", id: e.id, agent: "claude" }, "Opened Claude Code there"); break;
      case "usecodex": void call({ type: "envUse", id: e.id, agent: "codex" }, "Opened Codex there"); break;
      case "pin": void call({ type: "envPin", id: e.id }); break;
      case "deleteFinished":
        setConfirm({ title: `Delete finished sessions in ${e.name}?`, body: "Removes merged, kept, discarded and moved sessions and their logs from Omnex. Branches you kept stay in git. This can't be undone.", label: "Delete", danger: true, run: () => void call<{ deleted: number }>({ type: "deleteFinished", envId: e.id }).then((r) => setToast(`Deleted ${r.deleted} finished session${r.deleted === 1 ? "" : "s"}`)) });
        break;
      case "remove":
        setConfirm({ title: `Remove ${e.name} from Omnex?`, body: "The folder and its files stay on your PC. Sessions in it stay in Claude Code and Codex.", label: "Remove", run: () => void call({ type: "envRemove", id: e.id }, "Removed from Omnex. The folder stays on your PC.") });
        break;
    }
  };
  const adopt = (e: Environment, x: ExternalSession) => void call<Session>({ type: "adopt", envId: e.id, tool: x.tool, sessionId: x.sessionId, title: x.title }).then((s) => setSessionId(s.id));

  const start = async (prompt: string) => {
    if (!env) { setDialog("new"); return; }
    setErr(null);
    // 5.14 (N181): Home asks the server first; a missing one stops, a loading one asks once.
    let force = false;
    if (home) {
      const c = await codeCall<HomeCheck>({ type: "homeCheck", url: homeAi.baseUrl, model: homeAi.model }, host).catch(() => null);
      const msg = c?.warning || c?.message || "Omnex couldn't reach the home AI server.";
      const d = c ? startDecision(c, homeWarned === msg) : "stop";
      if (d === "stop") { setErr(msg); throw new Error(msg); }
      if (d === "ask") { setHomeWarned(msg); setErr(`${msg} Send again to start anyway.`); throw new Error(msg); }
      force = d === "force";
    }
    try {
      const s = await codeCall<Session>({ type: "start", envId: env.id, prompt, agent: home ? "claude" : opts.agent, account: home ? null : opts.account || null, model: opts.model, effort: opts.effort, mode: opts.mode, worktree: opts.worktree, place: opts.place, homeAi: home ? homeAi : null, force }, host);
      setHomeWarned(null);
      setSessionId(s.id);
      reload();
    } catch (e) {
      setErr(errorText(e));
      throw e;
    }
  };

  const local = host === "local";
  const actions = (
    <>
      <button className="cx-row-a" onClick={() => { setSessionId(null); setPanel(null); }}><Ico n="plus" /><span>New session</span><kbd>Ctrl N</kbd></button>
      <button className="cx-row-a" onClick={() => setDialog("new")}><Ico n="laptop" /><span>New environment</span></button>
      <button className="cx-row-a" onClick={() => setDialog("import")}><Ico n="imp" /><span>Import from Claude Code or Codex</span></button>
    </>
  );
  const counts = snap ? { run: snap.sessions.filter((s) => stateOf(s) === "run").length, need: snap.sessions.filter((s) => stateOf(s) === "need").length } : { run: 0, need: 0 };
  const footer = (
    <div className="cx-acct">
      <span className="cx-av"><Ico n={local ? "laptop" : "server"} s={14} /></span>
      <span className="cx-acn">
        <b>{local ? snap?.device ?? "This PC" : hosts.server?.name ?? "Server PC"}</b>
        <small>{counts.need ? `${counts.need} need${counts.need === 1 ? "s" : ""} you · ` : ""}{counts.run} running</small>
      </span>
      {hosts.server && (
        <button className="cx-ib cx-sm" onClick={() => { setHost(local ? "server" : "local"); setSessionId(null); setEnvId(null); }} title={local ? `Switch to sessions on ${hosts.server.name}` : "Back to this PC"}><Ico n={local ? "server" : "laptop"} s={15} /></button>
      )}
      <button className="cx-ib cx-sm" onClick={() => window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "settings" }))} title="Code settings: notifications and how many run at once"><Ico n="edit" s={15} /></button>
    </div>
  );

  const picker = (place: "composer" | "topbar" | "breadcrumb" | "home", big = false) =>
    snap ? <EnvPicker place={place} big={big} snap={snap} envId={env?.id ?? null} onPick={(id) => { setEnvId(id); setSessionId(null); }} onNew={() => setDialog("new")} onImport={() => setDialog("import")} /> : null;

  const pbtn = (p: Panel, icon: string, title: string, badge?: string | number) => (
    <button className={"cx-ib" + (panel === p ? " cx-on" : "")} onClick={() => setPanel(panel === p ? null : p)} title={title} aria-pressed={panel === p}>
      <Ico n={icon} />{badge ? <em className="cx-ibadge">{badge}</em> : null}
    </button>
  );

  const header = () => {
    const s = session;
    const left = look.picker === "breadcrumb" ? (
      <div className="cx-crumbs">{picker("breadcrumb")}{s?.branch && <><span className="cx-sl">/</span><span className="cx-crumb"><Ico n="branch" s={13} />{s.branch}</span></>}{s && <><span className="cx-sl">/</span><span className="cx-crumb cx-t">{s.title}</span></>}</div>
    ) : (
      <div className="cx-h-t">
        {renaming !== null && s ? (
          <input className="cx-in cx-rename" autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onBlur={() => { void call({ type: "rename", id: s.id, title: renaming }); setRenaming(null); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} aria-label="Session name" />
        ) : (
          <b onDoubleClick={() => s && setRenaming(s.title)} title={s ? "Double-click to rename" : undefined}>{s ? s.title : "New session"}</b>
        )}
        {s?.branch && <span className="cx-chip cx-ghost"><Ico n="branch" s={12} />{s.branch}</span>}
        {s?.worktree && <span className="cx-chip cx-ghost" title={s.worktree}><Ico n="worktree" s={12} />worktree</span>}
        {s && <span className={"cx-chip cx-ghost cx-st-" + stateOf(s)}>{s.status === "waiting" ? "Needs you" : s.status === "limited" ? "Out of usage" : s.finished ? s.finished === "handedOff" ? "Moved" : s.finished : s.status === "idle" ? boardLabel(s) : s.status}</span>}
      </div>
    );
    return (
      <header className="cx-mh">
        {left}
        <span className="cx-sp" />
        {look.picker === "topbar" && picker("topbar")}
        {s && <span className="cx-chip cx-ghost" title={s.accountLabel ?? "This computer's sign-in"}><Ico n="code" s={12} />{agentName(s.agent)}</span>}
        {s && <span className="cx-chip cx-ghost" title={placeTitle(placeOf(s), s.homeAi?.model)}><Ico n={placeOf(s) === "home" ? "laptop" : "globe"} s={12} />{placeName(placeOf(s))}</span>}
        {s && !s.finished && <button className="cx-chip cx-ghost" onClick={() => setKeepGoing(otherPlace(placeOf(s)))} title="Carry this task over with a short written handoff">Move to {placeName(otherPlace(placeOf(s)))}</button>}
        {s && (s.costUsd > 0 || s.planPct != null || s.contextPct != null) && (
          <span className="cx-chip cx-ghost" title="Cost, plan used and context in use">
            {s.costUsd > 0 ? `$${s.costUsd.toFixed(2)}` : ""}{s.planPct != null ? `${s.costUsd > 0 ? " · " : ""}plan ${Math.round(s.planPct)}%` : ""}{s.tokensOut ? ` · ${s.tokensOut < 1000 ? s.tokensOut : (s.tokensOut / 1000).toFixed(1) + "k"} out` : ""}{s.contextPct != null ? ` · ctx ${Math.round(s.contextPct)}%` : ""}
          </span>
        )}
        <div className="cx-panels">
          {pbtn("changes", "diff", "Changes (review)", session?.filesChanged || undefined)}
          {pbtn("terminal", "terminal", "Terminal")}
          {pbtn("files", "folder", "Files")}
          {pbtn("run", "play", "Run and preview")}
          {pbtn("test", "test", "Tests")}
          {session?.branch && pbtn("pr", "pr", "Pull request", session.pr ? `#${session.pr.number}` : undefined)}
          {pbtn("instructions", "docs", "Instructions (CLAUDE.md and AGENTS.md)")}
          {pbtn("tools", "plug", "Skills and connectors for this project")}
          {local && (env || session) && pbtn("voice", "mic", "Voice lines for this game (Voice Studio)")}
          {session && local && placeOf(session) === "cloud" && <button className="cx-ib" onClick={() => void call({ type: "openTerminal", id: session.id })} title="Open in terminal (the CLI, resumed)"><Ico n="open" /></button>}
          {session?.agentSession && <button className="cx-ib" onClick={() => void call<Session>({ type: "fork", id: session.id }, "Side chat opened").then((s) => setSessionId(s.id))} title="Side chat: a fork of this session"><Ico n="side" /></button>}
          {session && <button className="cx-ib" onClick={() => {
            const s = session;
            setConfirm({ title: `Delete "${s.title}"?`, body: s.worktree && !s.shared && !s.finished ? "Finish it first (Merge, Keep as branch or Discard) so its worktree isn't left behind; Omnex will say so if it's still open." : "Removes the session and its log from Omnex. Files and branches stay. This can't be undone.", label: "Delete", danger: true, run: () => void call({ type: "delete", id: s.id }, "Session deleted").then(() => setSessionId(null)) });
          }} title="Delete this session"><Ico n="x" /></button>}
        </div>
      </header>
    );
  };

  const startScreen = () => {
    const accounts = snap?.accounts.filter((a) => a.agent === opts.agent) ?? [];
    const modelOpts = opts.agent === "claude"
      ? [{ id: "smart", label: "Smart pick", desc: "The agent's best default for your plan" }, { id: "opus", label: "Opus" }, { id: "sonnet", label: "Sonnet" }, { id: "haiku", label: "Haiku" }]
      : [{ id: "smart", label: "Smart pick", desc: "Codex's default for your plan" }];
    const chips = (
      <>
        {look.picker === "composer" && picker("composer")}
        <PlaceChip place={opts.place} onPick={(p) => { setOpts({ ...opts, place: p, ...(p === "home" ? { agent: "claude" as const, account: "", model: "smart" } : {}) }); setErr(null); setHomeWarned(null); }} />
        <ModeChip mode={opts.mode} worktree={opts.worktree} onPick={(m) => setOpts({ ...opts, mode: m })} />
        <button className="cx-chip cx-ghost" onClick={() => setMore((m) => !m)} aria-expanded={more}>{more ? "Fewer options" : "More options"}<Ico n={more ? "chevU" : "chevD"} s={12} /></button>
      </>
    );
    return (
      <div className="cx-home">
        {/* 5.11 (N168): the AI Chat start screen look, carried over. */}
        <GlassRing size={92} glow animated className="chat-start-logo cx-home-logo" />
        <h1 className="cx-hello">{greeting}</h1>
        <p className="cx-hello-sub">What should we work on today?</p>
        <p className="cx-m">{env ? <>Working in <b>{env.name}</b>{env.folders[0] ? <> · <code>{env.folders[0]}</code></> : null}</> : "Pick an environment, then describe the task."}</p>
        {look.picker === "home" && <div className="cx-home-pk">{picker("home", true)}</div>}
        {err && <p className="cx-err">{err}</p>}
        {home && <HomeAiBar value={homeAi} onChange={(h) => { setHomeAi(h); setHomeWarned(null); }} check={homeCheck} onRecheck={recheck} />}
        <Composer autoFocus host={host} envId={env?.id} placeholder={home ? "Ask your home AI to build or change something…  Type @ for files, folders, notes, chats or web pages" : `Ask ${agentName(opts.agent)} to build or change something…  Type @ for files, folders, notes, chats or web pages`} onSend={start} extra={chips} />
        {more && (
          <div className="cx-more">
            {/* N181: Home is Claude Code only. N182: ACP agents run on Cloud with their own sign-in, model and effort. */}
            <PickChip icon="code" label={agentName(opts.agent)} value={opts.agent} options={agentOptions(snap?.agents, snap?.acp)} onPick={(a) => setOpts({ ...opts, agent: a, account: "", model: "smart", place: a === "claude" ? opts.place : "cloud" })} title="Agent" up={false} />
            {!home && !isAcp(opts.agent) && <PickChip icon="key" label={accounts.find((a) => a.id === opts.account)?.label ?? "This computer's sign-in"} value={opts.account} options={[{ id: "", label: "This computer's sign-in" }, ...accounts.map((a) => ({ id: a.id, label: a.label }))]} onPick={(v) => setOpts({ ...opts, account: v })} title="Account" up={false} />}
            {!home && !isAcp(opts.agent) && <PickChip icon="spark" label={modelOpts.find((m) => m.id === opts.model)?.label ?? opts.model} value={opts.model} options={modelOpts} onPick={(v) => setOpts({ ...opts, model: v })} title="Model" up={false} />}
            {!home && !isAcp(opts.agent) && <PickChip label={`Effort: ${opts.effort}`} value={opts.effort} options={["low", "medium", "high", "xhigh", "max"].map((e) => ({ id: e, label: e[0].toUpperCase() + e.slice(1) }))} onPick={(v) => setOpts({ ...opts, effort: v })} title="Thinking effort" up={false} />}
            <label className="cx-chip cx-tglchip"><input type="checkbox" checked={opts.worktree} onChange={(e) => setOpts({ ...opts, worktree: e.target.checked, mode: !e.target.checked && opts.mode === "auto" ? "ask" : opts.mode })} />Own worktree</label>
            {hosts.server && (
              <PickChip icon={local ? "laptop" : "server"} label={local ? "Runs on this PC" : `Runs on ${hosts.server.name}`} value={host} options={[{ id: "local", label: "This PC" }, { id: "server", label: hosts.server.name, desc: "Keeps working when this computer sleeps; steer it from anywhere" }]} onPick={(h) => { setHost(h as Host); setEnvId(null); }} up={false} />
            )}
          </div>
        )}
        {snap && snap.envs.length > 0 && (
          <>
            <div className="cx-cap">Recent environments</div>
            <div className="cx-hcards">
              {[...snap.envs].sort((a, b) => b.lastUsed - a.lastUsed).slice(0, 4).map((e) => {
                const last = snap.sessions.find((s) => s.envId === e.id);
                return (
                  <button key={e.id} className={"cx-hcard" + (env?.id === e.id ? " cx-on" : "")} onClick={() => setEnvId(e.id)}>
                    <Ico n="laptop" /><b>{e.name}</b><small>{e.folders[0] ?? "No folder"}</small><span>{last ? last.title : "No sessions yet"}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  };

  const finishBar = () => {
    const s = session;
    if (!s || !s.worktree || s.shared || s.finished || !["idle", "stopped"].includes(s.status) || s.filesChanged === 0) return null;
    return (
      <div className="cx-finbar">
        <span><b>{s.filesChanged} file{s.filesChanged === 1 ? "" : "s"} changed</b> <span className="cx-ok">+{s.adds}</span> <span className="cx-del">−{s.dels}</span></span>
        <span className="cx-sp" />
        <button className="cx-btn cx-sm" onClick={() => setPanel("changes")}>Review</button>
        <button className="cx-btn cx-sm" onClick={() => setPanel("pr")}>Pull request</button>
        <button className="cx-btn cx-sm cx-pri" onClick={() => setPanel("changes")}>Merge…</button>
      </div>
    );
  };

  const limited = session && session.status === "limited";

  return (
    <div className={`cx code-page cx-look${look.look}${look.dense ? " cx-dense" : ""}${look.quiet ? " cx-quiet" : ""}${sideHidden ? " cx-side-hidden" : ""}`}>
      <SidePanel page="code" actions={actions} footer={footer}>
        {!local && <div className="cx-hostbar"><Ico n="server" s={13} /> Sessions on {hosts.server?.name}<button className="cx-link" onClick={() => setHost("local")}>This PC</button></div>}
        {snap && <SyncBanner snap={snap} host={host} onReview={() => setDialog("import")} reload={reload} />}
        {snap && <Board snap={snap} onOpen={setSessionId} />}
        {error && <p className="cx-err cx-pad">{error}</p>}
        {snap && <EnvList style={look.env} dense={look.dense} snap={snap} envId={env?.id ?? null} sessionId={sessionId} host={host} act={{ pick: (id) => { setEnvId(id); if (session && session.envId !== id) setSessionId(null); }, open: setSessionId, menu: envAction, adopt }} />}
        {!snap && !error && <p className="cx-m cx-pad">Loading…</p>}
      </SidePanel>
      <main className={"cx-main" + (panel ? " cx-with-pane" : "")}>
        {header()}
        {session && snap ? (
          <>
            <Transcript key={session.id} session={session} host={host} snap={snap} onKeepGoing={() => setKeepGoing(true)} />
            {limited && <div className="cx-finbar cx-limitbar"><span><b>{agentName(session.agent)} ran out of usage.</b> Keep going on another AI or account?</span><span className="cx-sp" /><button className="cx-btn cx-sm cx-pri" onClick={() => setKeepGoing(true)}>Keep going…</button></div>}
            {session.handedTo && <div className="cx-finbar"><span>This task continues in another session.</span><span className="cx-sp" /><button className="cx-btn cx-sm" onClick={() => setSessionId(session.handedTo!)}>Open it</button></div>}
            {(() => {
              const e = snap.envs.find((x) => x.id === session.envId);
              return e ? <ProofCard session={session} env={e} host={host} /> : null;
            })()}
            {finishBar()}
            {!session.finished && <SessionComposer session={session} host={host} onOpenSession={(id) => { setSessionId(id); reload(); }} />}
          </>
        ) : (
          startScreen()
        )}
      </main>
      {panel && (env || session) && (
        <section className="cx-side-pane" aria-label="Panel">
          {panel === "changes" && session && <ReviewPanel session={session} host={host} onClose={() => setPanel(null)} onFinished={() => { reload(); setToast("Finished. The worktree was removed."); }} />}
          {panel === "changes" && !session && <div className="cx-pane"><div className="cx-pane-h"><b>Changes</b><span className="cx-sp" /><button className="cx-ib" onClick={() => setPanel(null)}><Ico n="x" s={15} /></button></div><p className="cx-m cx-pad">Open a session to review its changes.</p></div>}
          {panel === "pr" && session && <PrPanel session={session} host={host} onClose={() => setPanel(null)} />}
          {/* 5.12: one terminal per folder: switching sessions opens the terminal in the new session's folder. */}
          {panel === "terminal" && (local ? <TermPanel key={session?.id ?? env?.id ?? ""} cwd={session?.cwd ?? env?.folders[0] ?? ""} onClose={() => setPanel(null)} /> : <div className="cx-pane"><p className="cx-m cx-pad">The terminal opens on the computer the session runs on.</p></div>)}
          {env && panel === "files" && <FilesPanel env={env} session={session} host={host} onClose={() => setPanel(null)} />}
          {env && (panel === "run" || panel === "test") && <RunPanel key={panel + (session?.id ?? env.id)} env={env} session={session} host={host} kind={panel} onClose={() => setPanel(null)} />}
          {env && panel === "instructions" && <InstructionsPanel env={env} host={host} onClose={() => setPanel(null)} />}
          {env && panel === "tools" && <ToolsPanel key={env.id} env={env} host={host} onClose={() => setPanel(null)} />}
          {panel === "voice" && <Suspense fallback={null}><VoicePanel key={session?.cwd ?? env?.folders[0] ?? ""} folder={session?.cwd ?? env?.folders[0] ?? ""} onClose={() => setPanel(null)} /></Suspense>}
          {!env && ["files", "run", "test", "instructions", "tools"].includes(panel) && <div className="cx-pane"><p className="cx-m cx-pad">This session's environment was removed from Omnex, so this panel has nothing to show.</p></div>}
        </section>
      )}
      {dialog === "new" && <EnvDialog style={look.dialog} dense={look.dense} host={host} onClose={() => setDialog(null)} onSaved={(e) => { setDialog(null); setEnvId(e.id); setSessionId(null); reload(); setToast(`Environment "${e.name}" created`); }} />}
      {dialog && typeof dialog === "object" && <EnvDialog style={look.dialog} dense={look.dense} host={host} edit={dialog.edit} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); setToast("Saved"); }} />}
      {dialog === "import" && snap && <ImportDialog style={look.dialog} host={host} snap={snap} onClose={() => setDialog(null)} onDone={(m) => { setDialog(null); reload(); setToast(m); }} />}
      {keepGoing && session && snap && <KeepGoingDialog session={session} snap={snap} host={host} place={typeof keepGoing === "string" ? keepGoing : undefined} onClose={() => setKeepGoing(false)} onStarted={(s) => { setKeepGoing(false); setSessionId(s.id); reload(); }} />}
      {confirm && <ConfirmDialog title={confirm.title} body={confirm.body} confirmLabel={confirm.label} danger={confirm.danger} onCancel={() => setConfirm(null)} onConfirm={() => { confirm.run(); setConfirm(null); }} />}
      {toast && <div className="cx-toast" role="status" onClick={() => setToast(null)}>{toast}</div>}
    </div>
  );
}
