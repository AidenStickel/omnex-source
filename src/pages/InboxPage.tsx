// 5.7 (N74): the Inbox replaces Messages. Everything that needs you in one list: tasks waiting for
// approval, agents waiting for permission or a question, finished or failed runs, and limit, pace,
// context and reset alerts. Agent status comes live from Claude Code hooks and Codex notify.
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { HubActions } from "../components/pills/PillShell";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openServer } from "../lib/server";
import { automation, errorText, NAVIGATE, type Task } from "../lib/api";
import { awaitingApproval, NOTIFICATION_EVENT, NOTIFICATIONS_CHANGED_EVENT, notifications, timeAgo, type OmnexNotification } from "../lib/notify";
import { aiColor, aiName } from "../lib/aiColors";
import { agentName, CODE_EVENT, codeCall, openCodeSession, type CodeEvent, type Session as CodeSession } from "../lib/code";

// N205: programs that use Omnex as a tool ask here before adding notes (loaded on demand).
const ToolRequestsCard = lazy(() => import("../components/ToolRequestsCard"));
// Autonomy: the 24/7 worker's approvals (Approve / Decline write its answers file).
const InboxAutoCard = lazy(() => import("../components/auto/AutoApprovals"));

interface Agent { sessionId: string; ai: string; account: string; project: string | null; status: string; detail: string | null; startedAt: number; updatedAt: number; toolCalls: number }

// 5.12 (USE-01): scheduled prompts, reports, browser tasks and the heat watch have their own kinds now.
const ALERTS = ["pace", "context", "spike", "weekly", "reset", "heat", "budget", "report", "reimport"];
const RUNS = ["task", "scheduled", "chrome", "chrome_wait", "chrome_watch"];
const GROUPS: [string, string, (k: string) => boolean][] = [
  ["all", "All", () => true],
  ["agents", "Agents", (k) => k.startsWith("agent")],
  ["alerts", "Alerts", (k) => ALERTS.includes(k)],
  ["usage", "Usage", (k) => k.startsWith("usage")],
  ["runs", "Runs", (k) => RUNS.includes(k)],
  ["server", "Server", (k) => k === "server"],
  ["auto", "Worker", (k) => k === "auto" || k === "auto_needs"],
  ["other", "Other", (k) => !k.startsWith("agent") && !k.startsWith("usage") && !ALERTS.includes(k) && !RUNS.includes(k) && k !== "server" && k !== "auto" && k !== "auto_needs"],
];
const STATUS: Record<string, string> = { waiting: "Waiting for you", tool: "Using a tool", working: "Working", idle: "Idle", finished: "Finished" };

interface PendingPermission { id: string; sessionId: string; tool: string; summary: string; project: string | null; account: string; at: number }

/** 5.12: Code page sessions waiting on a prompt, answered here (Allow / Deny), as 5.10.0 promised.
 * Plans and questions open the session in Code (they need more than a yes or no). */
function CodePrompts() {
  const [list, setList] = useState<{ s: CodeSessionLite; ev: CodeEvent }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const load = () => void codeCall<{ sessions: CodeSessionLite[] }>({ type: "state" }).then((snap) => setList(snap.sessions.flatMap((s) => (s.pending ?? []).filter((e) => e.rid).map((ev) => ({ s, ev }))))).catch(() => {});
    load();
    const un = listen<{ kind: string }>(CODE_EVENT, (e) => { if (e.payload.kind === "session" || e.payload.kind === "envs") load(); });
    const t = window.setInterval(load, 15_000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, []);
  if (!list.length) return null;
  const decide = async (s: CodeSessionLite, rid: string, allow: boolean) => {
    setMsg(null);
    try {
      await codeCall({ type: "decide", id: s.id, rid, allow });
      setList((l) => l.filter((x) => !(x.s.id === s.id && x.ev.rid === rid)));
    } catch (e) { setMsg(errorText(e)); }
  };
  return (
    <div className="card inbox-waiting">
      <h3>Code sessions waiting on you ({list.length})</h3>
      {msg && <p className="small tone-warn">{msg}</p>}
      {list.map(({ s, ev }) => (
        <div key={s.id + ev.rid} className="inbox-item urgent">
          <span className="grow"><b>{s.title}</b><small>{agentName(s.agent)} · {ev.kind === "plan" ? "Plan ready for your review" : ev.kind === "question" ? "Has a question for you" : ev.summary ?? ev.tool ?? "Wants permission"}</small></span>
          {ev.kind === "permission" || !ev.kind ? (
            <>
              <button className="btn btn-sm btn-primary" onClick={() => void decide(s, ev.rid!, true)}>Allow</button>
              <button className="btn btn-sm btn-ghost" onClick={() => void decide(s, ev.rid!, false)}>Deny</button>
            </>
          ) : (
            <button className="btn btn-sm" onClick={() => openCodeSession(s.id)}>Open in Code</button>
          )}
        </div>
      ))}
    </div>
  );
}
type CodeSessionLite = Pick<CodeSession, "id" | "title" | "agent" | "pending">;

/** 5.8 (N100): Claude Code permission prompts answered here (approvals.rs), plus the on/off switch for this computer. */
function AgentPermissions() {
  const [list, setList] = useState<PendingPermission[]>([]);
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const load = () => void invoke<PendingPermission[]>("agent_permissions").then(setList).catch(() => {});
    load();
    invoke<Record<string, string>>("settings_get_all").then((s) => setOn(s["device.remoteApproval"] === "1")).catch(() => {});
    const un = listen("omnex://agent-permissions", load);
    const t = window.setInterval(load, 5000);
    return () => { void un.then((f) => f()); window.clearInterval(t); };
  }, []);
  const toggle = async (v: boolean) => {
    setOn(v);
    await invoke("settings_set", { key: "device.remoteApproval", value: v ? "1" : "0" }).catch((e) => setMsg(errorText(e)));
  };
  const decide = async (p: PendingPermission, allow: boolean) => {
    setMsg(null);
    try {
      await invoke("agent_permission_decide", { id: p.id, allow });
      setList((l) => l.filter((x) => x.id !== p.id));
    } catch (e) { setMsg(errorText(e)); }
  };
  return (
    <div className="card inbox-perms">
      <div className="row">
        <h3 className="grow">Claude Code permission requests{list.length ? ` (${list.length})` : ""}</h3>
        <label className="row toggle small" title="When on, Claude Code waits up to about 2 minutes for your Allow or Deny here before asking in the terminal. Off: it asks in the terminal right away.">
          <input type="checkbox" checked={on} onChange={(e) => void toggle(e.target.checked)} /> Approve from Omnex
        </label>
      </div>
      {!list.length && <p className="muted small">{on ? "Nothing waiting. When Claude Code asks to run a command or edit a file, it shows up here for about 2 minutes (then it asks in the terminal)." : "Off: Claude Code asks in its terminal as usual. Turn this on to answer from Omnex, for example while you're away from the terminal. Needs Claude Code connected (Usage & Stats → Data health)."}</p>}
      {list.map((p) => (
        <div key={p.id} className="inbox-item urgent" style={{ ["--ai" as string]: aiColor("claude-cli") }}>
          <span className="ai-dot" style={{ background: aiColor("claude-cli") }} />
          <span className="grow"><b>{p.summary}</b><small className="muted">{[p.project, p.account === "default" ? "this computer's sign-in" : p.account, timeAgo(p.at)].filter(Boolean).join(" · ")}</small></span>
          <button className="btn btn-sm" onClick={() => void decide(p, false)}>Deny</button>
          <button className="btn btn-primary btn-sm" onClick={() => void decide(p, true)}>Allow</button>
        </div>
      ))}
      {msg && <p className="small tone-warn">{msg}</p>}
    </div>
  );
}

interface AgentRow {
  providerId: string; accountId: string | null; accountLabel: string | null;
  session: { id: string; model: string | null; project: string | null; contextUsed: number; contextWindow: number | null; sessionTokens: number; turns: number; updatedAt: number };
  status: string | null; detail: string | null; toolCalls: number | null;
}
const fmtK = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

interface Step { ts: number; kind: string; text: string; tokens: number | null }

/** 5.8 (N101): step-by-step timeline of one session. */
function Replay(props: { row: AgentRow; onClose: () => void }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { invoke<Step[]>("session_replay", { providerId: props.row.providerId, sessionId: props.row.session.id }).then(setSteps).catch((e) => setErr(errorText(e))); }, [props.row]);
  const icon: Record<string, string> = { prompt: "You", reply: "AI", tool: "Tool", tokens: "Tokens" };
  return (
    <div className="modal-backdrop" onMouseDown={props.onClose}>
      <div className="modal replay" role="dialog" aria-modal="true" aria-label="Session replay" onMouseDown={(e) => e.stopPropagation()}>
        <div className="row"><h2 className="grow">{props.row.session.project ?? "Session"} · replay</h2><button className="btn btn-sm" onClick={props.onClose}>Close</button></div>
        {err && <p className="small tone-warn">{err}</p>}
        {!steps && !err && <p className="muted small">Reading the session…</p>}
        <div className="replay-list">
          {steps?.filter((s) => s.kind !== "tokens").map((s, i) => (
            <div key={i} className={"replay-step rs-" + s.kind}>
              <span className="rs-kind">{icon[s.kind] ?? s.kind}</span>
              <span className="grow">{s.text}</span>
              <span className="small muted">{s.ts ? new Date(s.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}{s.tokens ? ` · ${fmtK(s.tokens)} out` : ""}</span>
            </div>
          ))}
        </div>
        {steps && <p className="small muted">{steps.filter((s) => s.kind === "prompt").length} prompts · {steps.filter((s) => s.kind === "tool").length} tool calls</p>}
      </div>
    </div>
  );
}

/** 5.8 (N99): every Claude Code and Codex session from the last day, on every account, with Resume. */
function AgentsCard() {
  const [rows, setRows] = useState<AgentRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [replay, setReplay] = useState<AgentRow | null>(null);
  useEffect(() => {
    const load = () => void invoke<AgentRow[]>("agent_sessions").then(setRows).catch(() => {});
    load();
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
  }, []);
  if (!rows.length) return null;
  const live = (r: AgentRow) => Date.now() - r.session.updatedAt < 60_000;
  return (
    <div className="card inbox-agents">
      <h3>Agents today ({rows.length})</h3>
      {rows.slice(0, 12).map((r) => {
        const ctx = r.session.contextWindow ? Math.round((r.session.contextUsed / r.session.contextWindow) * 100) : null;
        const state = r.status ?? (live(r) ? "working" : "idle");
        return (
          <div key={r.providerId + r.session.id} className="inbox-item" style={{ ["--ai" as string]: aiColor(r.providerId) }}>
            <span className={"live-dot" + (live(r) ? " on" : "")} aria-hidden />
            <span className="grow">
              <b>{aiName(r.providerId) === "Claude" ? "Claude Code" : "Codex"} · {r.session.project ?? "a session"}</b>
              <small className="muted">
                {[state, r.session.model, ctx !== null ? `context ${ctx}%` : null, `${fmtK(r.session.sessionTokens)} tokens`, r.accountLabel ?? (r.accountId ? "saved account" : "this computer's sign-in"), timeAgo(r.session.updatedAt)].filter(Boolean).join(" · ")}
                {r.detail ? ` · ${r.detail}` : ""}
              </small>
            </span>
            <button className="btn btn-sm btn-ghost" title="See this session step by step" onClick={() => setReplay(r)}>Replay</button>
            <button className="btn btn-sm" title="Open this session in a terminal" onClick={() => void invoke("agent_resume", { providerId: r.providerId, accountId: r.accountId, sessionId: r.session.id }).catch((e) => setMsg(errorText(e)))}>Resume</button>
          </div>
        );
      })}
      {msg && <p className="small tone-warn">{msg}</p>}
      {replay && <Replay row={replay} onClose={() => setReplay(null)} />}
    </div>
  );
}

export function InboxPage() {
  const [items, setItems] = useState<OmnexNotification[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [group, setGroup] = useState("all");
  const [err, setErr] = useState<string | null>(null);
  const load = () => {
    notifications.list(300).then(setItems).catch(() => {});
    invoke<Agent[]>("agents_live").then(setAgents).catch(() => {});
    automation.tasks().then(setTasks).catch(() => {});
  };
  useEffect(() => {
    load();
    const a = listen(NOTIFICATION_EVENT, load);
    const b = listen<Agent[]>("omnex://agents", (e) => setAgents(e.payload));
    const c = listen(NOTIFICATIONS_CHANGED_EVENT, load); // 5.12 (USE-28): the bell's Mark all read / Clear
    const t = window.setInterval(load, 10_000);
    return () => { void a.then((f) => f()); void b.then((f) => f()); void c.then((f) => f()); window.clearInterval(t); };
  }, []);

  const approvals = tasks.filter(awaitingApproval);
  const waiting = agents.filter((a) => a.status === "waiting");
  const active = agents.filter((a) => a.status !== "waiting" && Date.now() - a.updatedAt < 6 * 3_600_000);
  const shown = useMemo(() => items.filter((n) => GROUPS.find((g) => g[0] === group)![2](String(n.kind))), [items, group]);
  const unread = items.filter((n) => !n.read).length;
  const act = (p: Promise<unknown>) => void p.then(load).catch((e) => setErr(errorText(e)));

  return (
    <div className="page inbox-page">
      <div className="row"><h1 className="grow pg-dup">Inbox</h1>
        <HubActions>
        {unread > 0 && <button className="btn btn-sm" onClick={() => act(notifications.markRead(null))}>Mark all read</button>}
        {items.length > 0 && <button className="btn btn-sm btn-ghost" onClick={() => act(notifications.clear())}>Clear</button>}
        </HubActions>
      </div>
      <p className="muted">Everything that needs you, from every AI: approvals, agents waiting for permission, finished runs and alerts.</p>
      {err && <p className="small tone-warn">{err}</p>}

      <CodePrompts />
      <AgentPermissions />
      <Suspense fallback={null}><ToolRequestsCard /></Suspense>
      <Suspense fallback={null}><InboxAutoCard /></Suspense>
      <AgentsCard />

      {(approvals.length > 0 || waiting.length > 0) && (
        <div className="card inbox-waiting">
          <h3>Waiting on you ({approvals.length + waiting.length})</h3>
          {waiting.map((a) => (
            <div key={a.sessionId} className="inbox-item urgent" style={{ ["--ai" as string]: aiColor(a.ai) }}>
              <span className="ai-dot" style={{ background: aiColor(a.ai) }} />
              <span className="grow"><b>{a.ai === "claude-cli" ? "Claude Code" : "Codex"} in {a.project ?? "a session"}</b><small>{a.detail ?? "Needs your answer"} · {timeAgo(a.updatedAt)}</small></span>
              <span className="badge warn">Open its terminal to answer</span>
            </div>
          ))}
          {approvals.map((t) => (
            <div key={t.id} className="inbox-item urgent" style={{ ["--ai" as string]: aiColor(t.providerId) }}>
              <span className="ai-dot" style={{ background: aiColor(t.providerId) }} />
              <span className="grow"><b>{t.title}</b><small>Task waiting for approval · {aiName(t.providerId)} · {t.model}</small></span>
              <button className="btn btn-sm btn-primary" onClick={() => act(automation.action(t.id, "approve"))}>Approve</button>
              <button className="btn btn-sm btn-ghost" onClick={() => act(automation.action(t.id, "cancel"))}>Decline</button>
            </div>
          ))}
        </div>
      )}

      {active.length > 0 && (
        <div className="card">
          <h3>Agents now</h3>
          {active.map((a) => (
            <div key={a.sessionId} className="inbox-item" style={{ ["--ai" as string]: aiColor(a.ai) }}>
              <i className={"live-dot" + (a.status === "tool" || a.status === "working" ? " on" : "")} aria-hidden />
              <span className="grow"><b>{a.ai === "claude-cli" ? "Claude Code" : "Codex"} · {a.project ?? "session"}</b><small>{STATUS[a.status] ?? a.status}{a.detail ? ` · ${a.detail}` : ""} · {a.toolCalls} tool calls · {timeAgo(a.updatedAt)}</small></span>
            </div>
          ))}
        </div>
      )}

      <div className="seg inbox-filter" role="tablist" aria-label="Filter">
        {GROUPS.map(([id, label, f]) => {
          const n = items.filter((x) => !x.read && f(String(x.kind))).length;
          return <button key={id} role="tab" aria-selected={group === id} className={group === id ? "on" : ""} onClick={() => setGroup(id)}>{label}{n > 0 && <span className="count">{n}</span>}</button>;
        })}
      </div>
      <div className="card inbox-list">
        {shown.length === 0 && <p className="muted">Nothing here. Agents, alerts and finished runs show up here as they happen; connect live telemetry on the Usage page for agent alerts.</p>}
        {shown.map((n) => (
          <button key={n.id} className={"inbox-item" + (n.read ? "" : " unread")} style={{ ["--ai" as string]: n.providerId ? aiColor(n.providerId) : "var(--accent)" }}
            onClick={() => { if (!n.read) act(notifications.markRead(n.id)); if (String(n.kind).startsWith("usage") || ["pace", "reset", "spike", "weekly"].includes(String(n.kind))) window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "usage" })); else if (n.kind === "task") window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "automation" })); else if (n.kind === "server") openServer("tracking"); else if (n.kind === "models") window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "models" })); else if (n.kind === "auto" || n.kind === "auto_needs") window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "autonomy" })); }}>
            <span className="ai-dot" style={{ background: n.providerId ? aiColor(n.providerId) : "var(--accent)" }} />
            <span className="grow"><b>{n.title}</b><small>{n.body}</small></span>
            <span className="muted small">{timeAgo(n.createdAt)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
