// 5.7 (N74): the Inbox replaces Messages. Everything that needs you in one list: tasks waiting for
// approval, agents waiting for permission or a question, finished or failed runs, and limit, pace,
// context and reset alerts. Agent status comes live from Claude Code hooks and Codex notify.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { automation, errorText, NAVIGATE, type Task } from "../lib/api";
import { NOTIFICATION_EVENT, notifications, timeAgo, type OmnexNotification } from "../lib/notify";
import { aiColor, aiName } from "../lib/aiColors";

interface Agent { sessionId: string; ai: string; account: string; project: string | null; status: string; detail: string | null; startedAt: number; updatedAt: number; toolCalls: number }

const GROUPS: [string, string, (k: string) => boolean][] = [
  ["all", "All", () => true],
  ["agents", "Agents", (k) => k.startsWith("agent")],
  ["alerts", "Alerts", (k) => ["pace", "context", "spike", "weekly", "reset"].includes(k)],
  ["usage", "Usage", (k) => k.startsWith("usage")],
  ["runs", "Runs", (k) => k === "task"],
  ["other", "Other", (k) => !k.startsWith("agent") && !k.startsWith("usage") && !["pace", "context", "spike", "weekly", "reset", "task"].includes(k)],
];
const STATUS: Record<string, string> = { waiting: "Waiting for you", tool: "Using a tool", working: "Working", idle: "Idle", finished: "Finished" };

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
    const t = window.setInterval(load, 10_000);
    return () => { void a.then((f) => f()); void b.then((f) => f()); window.clearInterval(t); };
  }, []);

  const approvals = tasks.filter((t) => t.requiresApproval && !t.approved && !["done", "failed", "cancelled"].includes(String(t.state)));
  const waiting = agents.filter((a) => a.status === "waiting");
  const active = agents.filter((a) => a.status !== "waiting" && Date.now() - a.updatedAt < 6 * 3_600_000);
  const shown = useMemo(() => items.filter((n) => GROUPS.find((g) => g[0] === group)![2](String(n.kind))), [items, group]);
  const unread = items.filter((n) => !n.read).length;
  const act = (p: Promise<unknown>) => void p.then(load).catch((e) => setErr(errorText(e)));

  return (
    <div className="page inbox-page">
      <div className="row"><h1 className="grow">Inbox</h1>
        {unread > 0 && <button className="btn btn-sm" onClick={() => act(notifications.markRead(null))}>Mark all read</button>}
        {items.length > 0 && <button className="btn btn-sm btn-ghost" onClick={() => act(notifications.clear())}>Clear</button>}
      </div>
      <p className="muted">Everything that needs you, from every AI: approvals, agents waiting for permission, finished runs and alerts.</p>
      {err && <p className="small tone-warn">{err}</p>}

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
            onClick={() => { if (!n.read) act(notifications.markRead(n.id)); if (String(n.kind).startsWith("usage") || ["pace", "reset", "spike", "weekly"].includes(String(n.kind))) window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "usage" })); else if (n.kind === "task") window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "automation" })); }}>
            <span className="ai-dot" style={{ background: n.providerId ? aiColor(n.providerId) : "var(--accent)" }} />
            <span className="grow"><b>{n.title}</b><small>{n.body}</small></span>
            <span className="muted small">{timeAgo(n.createdAt)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
