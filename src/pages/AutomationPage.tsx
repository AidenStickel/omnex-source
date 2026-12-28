// Automation (4.4): the rebuilt Auto-Resume. Task queue with live state,
// attempt timeline (agent tracker), worker health, dry run and emergency stop.

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { TaskCostCap } from "../components/CostWidgets";
import { ModelPicker } from "../components/ModelPicker";
import { SMART_PICK } from "../lib/smartPickKey";
import { TemplatePicker } from "../components/TemplatePicker";
import { AutopilotCard } from "../components/AutopilotCard";
import { PlanBuildCard } from "../components/PlanBuildCard";
import { HubActions } from "../components/pills/PillShell";
import {
  api,
  automation,
  center,
  countdown,
  type AuditEvent,
  type ProviderUsage,
  errorText,
  formatTokens,
  onAutomationChanged,
  workspaces,
  type Attempt,
  type AutomationStatus,
  type Project,
  type Task,
  type TaskAction,
} from "../lib/api";
import { useSettings } from "../lib/settings";
import { taskProof } from "../lib/proof";
import { askYes } from "../lib/ask";
const SkillStep = lazy(() => import("../components/localskills/SkillStep")); // local AI skills: a "run skill" step

const STATE_LABEL: Record<string, string> = {
  queued: "Queued",
  ready: "Ready",
  submitting: "Submitting",
  running: "Running",
  completed: "Completed",
  waiting_limit: "Waiting (limit/backoff)",
  paused: "Paused",
  blocked: "Needs attention",
  failed: "Failed",
  cancelled: "Cancelled",
  unknown_submission: "Unknown outcome",
};

const ACTIONS: Record<string, [TaskAction, string][]> = {
  queued: [["pause", "Pause"], ["cancel", "Cancel"]],
  ready: [["pause", "Pause"], ["cancel", "Cancel"]],
  waiting_limit: [["pause", "Pause"], ["cancel", "Cancel"]],
  paused: [["resume", "Resume"], ["cancel", "Cancel"]],
  blocked: [["resume", "Resume"], ["mark_done", "Mark done"], ["cancel", "Cancel"]],
  failed: [["retry", "Retry"], ["mark_done", "Mark done"], ["cancel", "Cancel"]],
  unknown_submission: [["retry", "Retry (may duplicate)"], ["mark_done", "Mark done"], ["cancel", "Cancel"]],
  completed: [["retry", "Run again"]],
  cancelled: [["retry", "Retry"]],
};

function newKey() {
  return crypto.randomUUID();
}

function NewTaskForm({ onCreated, openTasks }: { onCreated: () => void; openTasks: Task[] }) {
  const { settings } = useSettings();
  const [projects, setProjects] = useState<Project[]>([]);
  const [key, setKey] = useState(newKey());
  const [form, setForm] = useState({
    title: "",
    prompt: "",
    projectId: settings.activeProject && settings.activeProject !== "__all__" ? settings.activeProject : "default",
    model: SMART_PICK,
    priority: 1,
    dryRun: true,
    maxAttempts: 3,
    maxContinuations: 2,
    verifyContains: "",
    verifyRegex: "",
    verifyFiles: "",
    dependsOn: "",
    runAt: "",
    recurrence: "",
    requiresApproval: false,
    checkpointToMemory: false,
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    workspaces.projects().then(setProjects).catch(() => {});
  }, []);

  async function create() {
    setBusy(true);
    try {
      const [providerId, model] = form.model.split("::");
      await automation.create({
        idempotencyKey: key,
        projectId: form.projectId,
        conversationId: null,
        title: form.title || form.prompt.slice(0, 60),
        prompt: form.prompt,
        providerId,
        model,
        priority: form.priority,
        dryRun: form.dryRun,
        maxAttempts: form.maxAttempts,
        maxContinuations: form.maxContinuations,
        verifyContains: form.verifyContains || null,
        verifyRegex: form.verifyRegex || null,
        verifyFiles: form.verifyFiles || null,
        dependsOn: form.dependsOn ? [form.dependsOn] : [],
        runAt: form.runAt ? new Date(form.runAt).getTime() : 0,
        recurrence: form.recurrence || null,
        requiresApproval: form.requiresApproval,
        checkpointToMemory: form.checkpointToMemory,
      });
      setForm({ ...form, title: "", prompt: "", verifyContains: "", verifyRegex: "", verifyFiles: "", dependsOn: "", runAt: "" });
      setKey(newKey()); // a new form = a new idempotency key
      setMsg("Task queued.");
      onCreated();
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h3>New task</h3>
      <div className="row">
        <input className="input grow" placeholder="Title (optional)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <select className="select" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })} aria-label="Project">
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <ModelPicker smart value={form.model} onChange={(v) => setForm({ ...form, model: v })} />
      </div>
      <div className="row">
        <span className="muted small grow">Prompt</span>
        <TemplatePicker current={form.prompt} onInsert={(text) => setForm({ ...form, prompt: form.prompt ? form.prompt + "\n" + text : text })} />
        <Suspense fallback={null}><SkillStep prompt={form.prompt} onPrompt={(prompt) => setForm({ ...form, prompt })} /></Suspense>
      </div>
      <textarea
        className="input"
        rows={3}
        placeholder="Prompt, e.g. Draft release notes for version 4.4 from the project memory."
        value={form.prompt}
        onChange={(e) => setForm({ ...form, prompt: e.target.value })}
      />
      <div className="row task-schedule">
        <label>
          Start{" "}
          <input className="input" type="datetime-local" value={form.runAt} onChange={(e) => setForm({ ...form, runAt: e.target.value })} aria-label="Start time (empty = now)" />
        </label>
        <label>
          Repeat{" "}
          <select className="select" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}>
            <option value="">Once</option>
            <option value="hourly">Every hour</option>
            <option value="daily">Every day</option>
            <option value="weekdays">Weekdays</option>
            <option value="weekly">Every week</option>
          </select>
        </label>
        <label>
          After task{" "}
          <select className="select" value={form.dependsOn} onChange={(e) => setForm({ ...form, dependsOn: e.target.value })}>
            <option value="">(none)</option>
            {openTasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title.slice(0, 40)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        <label className="toggle">
          <input type="checkbox" checked={form.requiresApproval} onChange={(e) => setForm({ ...form, requiresApproval: e.target.checked })} /> Ask me before each send
        </label>
        <label className="toggle">
          <input type="checkbox" checked={form.checkpointToMemory} onChange={(e) => setForm({ ...form, checkpointToMemory: e.target.checked })} /> Save the result to project memory (checkpoint)
        </label>
      </div>
      <details className="task-options">
        <summary>Verification and limits</summary>
        <div className="row">
          <input className="input grow" placeholder="Answer must contain…" value={form.verifyContains} onChange={(e) => setForm({ ...form, verifyContains: e.target.value })} />
          <input className="input grow mono" placeholder="…or match regex" value={form.verifyRegex} onChange={(e) => setForm({ ...form, verifyRegex: e.target.value })} />
        </div>
        <textarea
          className="input mono"
          rows={2}
          placeholder="Files that must exist and be updated after the task starts (one path per line)"
          value={form.verifyFiles}
          onChange={(e) => setForm({ ...form, verifyFiles: e.target.value })}
        />
        <div className="row">
          <label>
            Priority{" "}
            <select className="select" value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })}>
              <option value={0}>Low</option>
              <option value={1}>Normal</option>
              <option value={2}>High</option>
              <option value={3}>Urgent</option>
            </select>
          </label>
          <label>
            Max attempts <input className="input narrow" type="number" min={1} max={10} value={form.maxAttempts} onChange={(e) => setForm({ ...form, maxAttempts: Number(e.target.value) })} />
          </label>
          <label>
            Auto-continuations{" "}
            <input className="input narrow" type="number" min={0} max={10} value={form.maxContinuations} onChange={(e) => setForm({ ...form, maxContinuations: Number(e.target.value) })} />
          </label>
        </div>
      </details>
      <div className="row">
        <label className="toggle">
          <input type="checkbox" checked={form.dryRun} onChange={(e) => setForm({ ...form, dryRun: e.target.checked })} /> Dry run (record what would be sent; send nothing)
        </label>
        <button className="btn btn-primary" disabled={busy || !form.prompt.trim()} onClick={() => void create()}>
          Queue task
        </button>
        {msg && <span className="muted small">{msg}</span>}
      </div>
    </div>
  );
}

function TaskRow({ t, onChanged, titles }: { t: Task; onChanged: () => void; titles: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (open) automation.attempts(t.id).then(setAttempts).catch(() => {});
  }, [open, t.updatedAt, t.id]);

  const act = async (a: TaskAction) => {
    if (a === "retry" && t.state === "unknown_submission" && !(await askYes("Omnex can't tell whether the last attempt reached the model. Check the conversation first. Retry anyway?"))) return;
    try {
      await automation.action(t.id, a);
      onChanged();
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const actions = [...(ACTIONS[t.state] ?? [])];
  // 5.12 (USE-16): also for tasks that only dry-ran because global dry run is on.
  const dryRan = t.state === "completed" && (t.statusNote ?? "").startsWith("Dry run");
  if (dryRan || (t.dryRun && (t.state === "completed" || t.state === "queued" || t.state === "paused"))) actions.unshift(["run_real", "Run for real"]);
  if (t.state === "blocked" && t.statusNote?.startsWith("Needs approval")) actions.unshift(["approve_sensitive", "Approve & send"]);
  if (t.state === "blocked" && t.statusNote?.startsWith("Waiting for your approval")) actions.unshift(["approve", "Approve & send"]);
  const movable = !["completed", "cancelled", "running", "submitting"].includes(t.state);
  const deps = (t.dependsOn ?? "").split(",").filter(Boolean);
  const wait = t.state === "waiting_limit" && t.nextRunAt > Date.now() ? Math.ceil((t.nextRunAt - Date.now()) / 1000) : null;
  // N183: a completed task shows a green check or a clear "No check".
  const proof = taskProof(t);

  return (
    <div className={`task task-${t.state}`}>
      <div className="row">
        <span className={`state-badge s-${t.state}`}>{STATE_LABEL[t.state] ?? t.state}</span>
        {proof && <span className={"badge" + (proof.tone === "ok" ? " ok" : "")} title={proof.tone === "ok" ? "Its checks were set and passed" : "No checks were set for this task, or it was marked done by you"}>{proof.label}</span>}
        <button className="link-btn task-title" onClick={() => setOpen(!open)} aria-expanded={open}>
          {t.title}
        </button>
        {t.dryRun && <span className="badge">dry run</span>}
        {t.recurrence && <span className="badge">↻ {t.recurrence}</span>}
        {t.requiresApproval && <span className="badge">needs approval</span>}
        {t.runAt > Date.now() && <span className="badge">⏰ {new Date(t.runAt).toLocaleString()}</span>}
        {deps.map((d) => (
          <span key={d} className="badge" title="Runs after this task completes">
            after: {titles[d]?.slice(0, 24) ?? "task"}
          </span>
        ))}
        <span className="muted small grow">
          {t.model} · attempt {t.attempts}/{t.maxAttempts}
          {t.continuations > 0 && ` · ${t.continuations} continuation${t.continuations === 1 ? "" : "s"}`}
          {wait !== null && ` · retry in ${wait}s`}
        </span>
        {movable && (
          <>
            <button className="btn btn-sm btn-ghost" onClick={() => void center.taskMove(t.id, true).then(onChanged)} aria-label="Move up" title="Move up">
              ↑
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => void center.taskMove(t.id, false).then(onChanged)} aria-label="Move down" title="Move down">
              ↓
            </button>
          </>
        )}
        {actions.map(([a, label]) => (
          <button key={a} className="btn btn-sm" onClick={() => void act(a)}>
            {label}
          </button>
        ))}
        {!["running", "submitting"].includes(t.state) && (
          <button className="btn btn-sm btn-ghost danger-text" onClick={() => void automation.remove(t.id).then(onChanged).catch((e) => setErr(errorText(e)))} aria-label="Delete task">
            🗑
          </button>
        )}
      </div>
      {(t.statusNote || t.lastError) && (
        <div className="task-note">
          {t.statusNote}
          {t.lastError && <span className="error-text"> {t.lastError}</span>}
        </div>
      )}
      {err && <div className="error-text small">{err}</div>}
      {open && (
        <div className="task-detail">
          <div className="mono small wrap">{t.prompt}</div>
          <TaskCostCap taskId={t.id} />
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Kind</th>
                <th>Result</th>
                <th>Stop</th>
                <th>Tokens</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td>{a.attemptNo}</td>
                  <td>{a.kind}</td>
                  <td>
                    {a.state}
                    {a.error && <span className="error-text small"> {a.error}</span>}
                  </td>
                  <td>{a.stopReason ?? "—"}</td>
                  <td>
                    {formatTokens(a.inputTokens)} / {formatTokens(a.outputTokens)}
                  </td>
                  <td className="small">{new Date(a.startedAt).toLocaleTimeString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {attempts.length === 0 && <p className="muted small">No attempts yet.</p>}
        </div>
      )}
    </div>
  );
}

/** Live Usage Meter (21) + Reset Countdown (22). */
function UsagePanel() {
  const [rows, setRows] = useState<ProviderUsage[]>([]);
  const [, setTick] = useState(0);
  useEffect(() => {
    const load = () => center.usageMeter().then(setRows).catch(() => {});
    load();
    const a = window.setInterval(load, 15000);
    const b = window.setInterval(() => setTick((x) => x + 1), 1000); // countdown
    return () => {
      window.clearInterval(a);
      window.clearInterval(b);
    };
  }, []);
  if (rows.length === 0) return null;
  return (
    <div className="card">
      <h3>Usage and limits</h3>
      <table className="table">
        <thead>
          <tr>
            <th>Provider</th>
            <th>Today</th>
            <th>This month</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.providerId}>
              <td>{r.label}</td>
              <td>
                {r.requestsToday} req · {formatTokens(r.tokensToday)} tok
              </td>
              <td>
                {r.requestsMonth} req · {formatTokens(r.tokensMonth)} tok{r.kind === "plan" ? " · plan" : r.costMonth ? ` · $${r.costMonth.toFixed(2)}` : ""}
              </td>
              <td>
                {r.limit && r.limit.resetAt > Date.now() ? (
                  <span className="limit-countdown" title={r.limit.reason}>
                    ⏳ Out of usage · resets in <strong>{countdown(r.limit.resetAt)}</strong> ({new Date(r.limit.resetAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                    {r.limit.exact ? "" : ", estimated"}){" "}
                    <button className="link-btn" onClick={() => void center.limitClear(r.providerId).then(() => setRows((x) => x.map((y) => (y.providerId === r.providerId ? { ...y, limit: null } : y))))}>
                      clear
                    </button>
                  </span>
                ) : (
                  <span className="up">● available</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">When a provider runs out of usage, queued tasks wait for its reset time and continue automatically, one at a time.</p>
    </div>
  );
}

/** Live Activity Feed (23) / Session Timeline (29). */
function ActivityFeed() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  useEffect(() => {
    const load = () =>
      api
        .auditRecent(80)
        .then((e) => setEvents(e.filter((x) => /^(task|automation|usage|chat|action|session_sync)\./.test(x.kind)).slice(0, 40)))
        .catch(() => {});
    load();
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="card">
      <h3>Live activity</h3>
      {events.length === 0 && <p className="muted small">Nothing yet.</p>}
      <ul className="feed">
        {events.map((e) => (
          <li key={e.id}>
            <span className="muted small mono">{new Date(e.createdAt).toLocaleTimeString()}</span> <span className="badge">{e.kind}</span>{" "}
            <span className="small">{e.detail.replace(/^[0-9a-f-]{36}: /, "")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AutomationPage() {
  const [status, setStatus] = useState<AutomationStatus | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const load = useCallback(() => {
    automation.status().then(setStatus).catch((e) => setMsg(errorText(e)));
    automation.tasks().then(setTasks).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const un = onAutomationChanged(load);
    // 5.12 (USE-29): the heartbeat (small) every 3 s; the full task list on every change
    // event and otherwise every 15 s.
    let n = 0;
    const t = window.setInterval(() => {
      n += 1;
      if (n % 5 === 0) load();
      else automation.status().then(setStatus).catch(() => {});
    }, 3000);
    return () => {
      void un.then((f) => f());
      window.clearInterval(t);
    };
  }, [load]);

  const s = status;
  return (
    <div className="page pc-page">
      <div className="row">
        <h1 className="grow">Automation</h1>
        <HubActions>
          <button className="btn btn-danger" onClick={() => void automation.emergencyStop().then(load)} title="Stop new submissions now and cancel the running request">
            ■ Emergency stop
          </button>
        </HubActions>
      </div>
      {msg && <div className="alert" onClick={() => setMsg(null)}>{msg}</div>}
      <AutopilotCard onChanged={load} />
      <PlanBuildCard />
      <div className="grid">
        <div className="card">
          <h3>Worker</h3>
          <label className="row toggle">
            <input type="checkbox" checked={!!s?.enabled} onChange={(e) => void automation.set(e.target.checked).then(load)} />
            <span><strong>Automation on</strong>: run queued tasks in the background</span>
          </label>
          <label className="row toggle">
            <input type="checkbox" checked={!!s?.dryRun} onChange={(e) => void automation.set(undefined, e.target.checked).then(load)} />
            Global dry run: never send anything (overrides every task)
          </label>
          <p className="small">
            <span className={"status-dot " + (s?.healthy ? "ok" : "bad")} />
            Health: {s ? (s.healthy ? `heartbeat ${Math.round(s.heartbeatAgeMs / 1000)}s ago` : "no heartbeat. The worker is stalled; restart Omnex.") : "…"}
            {s?.busy && " · working"}
            {!!s?.restarts && ` · recovered ${s.restarts}×`}
          </p>
          {s?.enabled && s.dryRun && <p className="small tone-warn">Global dry run is on: queued tasks (including phone, workflow and autopilot tasks) are only recorded, never sent. Turn it off, or press Run for real on a task.</p>}
          {s?.lastError && <p className="error-text small">Last error: {s.lastError}</p>}
          <p className="muted small">Legacy Claude Auto-Resume control.txt: {s?.legacyControl ?? "not found"} (Omnex never changes it).</p>
        </div>
        <div className="card">
          <h3>How it stays safe</h3>
          <ul className="list bullets small">
            <li>Each task is locked to one conversation and waits while you're using it.</li>
            <li>Every send is recorded before it happens. If Omnex closes mid-send, the task stops at "Unknown outcome" and never repeats by itself.</li>
            <li>Rate limits and outages back off automatically, using the provider's retry time.</li>
            <li>Offline mode, the budget and the privacy firewall apply exactly as in chat.</li>
            <li>Replies cut off at the length limit continue automatically. Answers can be verified before a task counts as done.</li>
          </ul>
        </div>
      </div>
      <UsagePanel />
      <NewTaskForm onCreated={load} openTasks={tasks.filter((t) => !["completed", "cancelled"].includes(t.state))} />
      <div className="card">
        <h3>
          Tasks{" "}
          <span className="muted small">
            {Object.entries(s?.counts ?? {})
              .map(([k, v]) => `${v} ${STATE_LABEL[k]?.toLowerCase() ?? k}`)
              .join(" · ")}
          </span>
        </h3>
        {tasks.length === 0 && <p className="muted">No tasks yet.</p>}
        {tasks.length > 0 && (
          <div className="row">
            <input className="input narrow-l" placeholder="Filter tasks" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <select className="select" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} aria-label="Filter by state">
              <option value="">All states</option>
              {Object.keys(STATE_LABEL).map((s) => (
                <option key={s} value={s}>
                  {STATE_LABEL[s]}
                </option>
              ))}
            </select>
          </div>
        )}
        {tasks.filter((t) => (!stateFilter || t.state === stateFilter) && (!filter || t.title.toLowerCase().includes(filter.toLowerCase()))).map((t) => (
          <TaskRow key={t.id} t={t} onChanged={load} titles={Object.fromEntries(tasks.map((x) => [x.id, x.title]))} />
        ))}
      </div>
      <ActivityFeed />
    </div>
  );
}
