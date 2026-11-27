// Automation (4.4): the rebuilt Auto-Resume. Task queue with live state,
// attempt timeline (agent tracker), worker health, dry run and emergency stop.

import { useCallback, useEffect, useState } from "react";
import { ModelPicker } from "../components/ModelPicker";
import {
  automation,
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

function NewTaskForm({ onCreated }: { onCreated: () => void }) {
  const { settings } = useSettings();
  const [projects, setProjects] = useState<Project[]>([]);
  const [key, setKey] = useState(newKey());
  const [form, setForm] = useState({
    title: "",
    prompt: "",
    projectId: settings.activeProject && settings.activeProject !== "__all__" ? settings.activeProject : "default",
    model: "mock::mock-claude-style",
    priority: 1,
    dryRun: true,
    maxAttempts: 3,
    maxContinuations: 2,
    verifyContains: "",
    verifyRegex: "",
    verifyFiles: "",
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
      });
      setForm({ ...form, title: "", prompt: "", verifyContains: "", verifyRegex: "", verifyFiles: "" });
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
        <ModelPicker value={form.model} onChange={(v) => setForm({ ...form, model: v })} />
      </div>
      <textarea
        className="input"
        rows={3}
        placeholder="Prompt, e.g. Draft release notes for version 4.4 from the project memory."
        value={form.prompt}
        onChange={(e) => setForm({ ...form, prompt: e.target.value })}
      />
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

function TaskRow({ t, onChanged }: { t: Task; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (open) automation.attempts(t.id).then(setAttempts).catch(() => {});
  }, [open, t.updatedAt, t.id]);

  const act = async (a: TaskAction) => {
    if (a === "retry" && t.state === "unknown_submission" && !window.confirm("Omnex can't tell whether the last attempt reached the model. Check the conversation first. Retry anyway?")) return;
    try {
      await automation.action(t.id, a);
      onChanged();
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const actions = [...(ACTIONS[t.state] ?? [])];
  if (t.dryRun && (t.state === "completed" || t.state === "queued" || t.state === "paused")) actions.unshift(["run_real", "Run for real"]);
  if (t.state === "blocked" && t.statusNote?.startsWith("Needs approval")) actions.unshift(["approve_sensitive", "Approve & send"]);
  const wait = t.state === "waiting_limit" && t.nextRunAt > Date.now() ? Math.ceil((t.nextRunAt - Date.now()) / 1000) : null;

  return (
    <div className={`task task-${t.state}`}>
      <div className="row">
        <span className={`state-badge s-${t.state}`}>{STATE_LABEL[t.state] ?? t.state}</span>
        <button className="link-btn task-title" onClick={() => setOpen(!open)} aria-expanded={open}>
          {t.title}
        </button>
        {t.dryRun && <span className="badge">dry run</span>}
        <span className="muted small grow">
          {t.model} · attempt {t.attempts}/{t.maxAttempts}
          {t.continuations > 0 && ` · ${t.continuations} continuation${t.continuations === 1 ? "" : "s"}`}
          {wait !== null && ` · retry in ${wait}s`}
        </span>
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

export function AutomationPage() {
  const [status, setStatus] = useState<AutomationStatus | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    automation.status().then(setStatus).catch((e) => setMsg(errorText(e)));
    automation.tasks().then(setTasks).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const un = onAutomationChanged(load);
    const t = window.setInterval(load, 3000); // heartbeat + countdowns
    return () => {
      void un.then((f) => f());
      window.clearInterval(t);
    };
  }, [load]);

  const s = status;
  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">Automation</h1>
        <button className="btn btn-danger" onClick={() => void automation.emergencyStop().then(load)} title="Stop new submissions now and cancel the running request">
          ■ Emergency stop
        </button>
      </div>
      {msg && <div className="alert" onClick={() => setMsg(null)}>{msg}</div>}
      <div className="grid">
        <div className="card">
          <h3>Worker</h3>
          <label className="row toggle">
            <input type="checkbox" checked={!!s?.enabled} onChange={(e) => void automation.set(e.target.checked).then(load)} />
            <strong>Automation on</strong>: run queued tasks in the background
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
      <NewTaskForm onCreated={load} />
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
        {tasks.map((t) => (
          <TaskRow key={t.id} t={t} onChanged={load} />
        ))}
      </div>
    </div>
  );
}
