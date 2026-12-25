// N184 Plan in the cloud, build at home: the strong AI writes the plan, the free AI does the typing.
// The run edits a new git worktree of a Code environment's folder (planbuild.rs).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ModelPicker } from "./ModelPicker";
import { errorText, workspaces, type Project } from "../lib/api";
import { codeCall, type Snapshot, type Environment } from "../lib/code";
import { isActive, runLabel, savingsLine, stepTag, type PlanBuildRun } from "../lib/planbuild";

export function PlanBuildCard() {
  const [runs, setRuns] = useState<PlanBuildRun[]>([]);
  const [envs, setEnvs] = useState<Environment[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [task, setTask] = useState("");
  const [envId, setEnvId] = useState("");
  const [projectId, setProjectId] = useState("default");
  const [planWith, setPlanWith] = useState("");
  const [buildWith, setBuildWith] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = () => void invoke<PlanBuildRun[]>("planbuild_list").then(setRuns).catch(() => {});
  const active = runs.some(isActive);

  useEffect(() => {
    load();
    workspaces.projects().then(setProjects).catch(() => {});
    void codeCall<Snapshot>({ type: "state" })
      .then((s) => {
        setEnvs(s.envs);
        setEnvId((cur) => cur || s.envs[0]?.id || "");
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    const t = window.setInterval(load, active ? 2_000 : 15_000);
    return () => window.clearInterval(t);
  }, [active]);

  const project = projects.find((p) => p.id === projectId);
  const start = async () => {
    if (!planWith || !buildWith) return setMsg("Choose an AI to plan with and one to build with.");
    if (!envId) return setMsg("Choose a Code environment (its folder is copied to a new worktree first).");
    setBusy(true);
    try {
      const r = await invoke<PlanBuildRun>("planbuild_start", { input: { task, envId, projectId, planWith, buildWith } });
      setMsg(`Started in a new worktree: ${r.branch}`);
      setTask("");
      setOpen(r.id);
      load();
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(false);
  };

  return (
    <div className="card autopilot">
      <h3>Plan and build</h3>
      <p className="muted small">
        One AI writes the plan: small steps that each name the files, the change and a check. Another AI builds one step at a time and sees only those files. After two failed
        checks, that step goes to the planning AI. Work happens in a new git worktree, never in your folder.
      </p>
      <div className="row">
        <select className="select" value={envId} onChange={(e) => setEnvId(e.target.value)} aria-label="Code environment">
          {envs.length === 0 && <option value="">No Code environments yet</option>}
          {envs.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.offlineOnly ? " (local only)" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="row">
        <label className="small">Plan with</label>
        <ModelPicker value={planWith} onChange={setPlanWith} emptyLabel="Choose an AI…" />
        <label className="small">Build with</label>
        <ModelPicker value={buildWith} onChange={setBuildWith} emptyLabel="Choose an AI…" />
      </div>
      {project?.offlineOnly && <p className="muted small">This project is local only: both AIs must be home AIs. Nothing goes to the cloud, not even the plan.</p>}
      <textarea className="input" rows={3} placeholder="What should change? For example: add a dark mode switch to the settings page." value={task} onChange={(e) => setTask(e.target.value)} aria-label="Task" />
      <div className="row">
        <span className="grow" />
        <button className="btn btn-primary" disabled={busy || !task.trim()} onClick={() => void start()}>
          {busy ? "Starting…" : "Plan and build"}
        </button>
      </div>
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      {runs.map((r) => {
        const done = r.steps.filter((s) => s.state === "done").length;
        return (
          <div key={r.id} className="autopilot-plan">
            <div className="row">
              <b className="grow" title={r.task}>
                {r.task.length > 80 ? `${r.task.slice(0, 80)}…` : r.task}
              </b>
              <span className="muted small">
                {runLabel(r.state)}
                {r.steps.length > 0 ? ` · ${done} of ${r.steps.length} steps` : ""}
              </span>
              {isActive(r) && (
                <button className="btn btn-sm btn-ghost" onClick={() => void invoke("planbuild_stop", { id: r.id }).then(load)}>
                  Stop
                </button>
              )}
              <button className="btn btn-sm btn-ghost" onClick={() => setOpen(open === r.id ? null : r.id)}>
                {open === r.id ? "Hide" : "Steps"}
              </button>
            </div>
            <div className="bar">
              <i style={{ width: `${r.steps.length ? Math.round((done / r.steps.length) * 100) : 0}%` }} />
            </div>
            <div className="muted small">
              Plan: {r.planner.model} · Build: {r.builder.model} · {savingsLine(r.savings)}
            </div>
            {r.note && <div className="small">{r.note}</div>}
            {open === r.id && (
              <div className="small">
                {r.branch && (
                  <div className="muted">
                    Worktree: {r.folder} (branch {r.branch})
                  </div>
                )}
                {r.steps.map((s) => {
                  const tag = stepTag(s);
                  const last = s.attempts[s.attempts.length - 1];
                  return (
                    <div key={s.n} className="row">
                      <span className={tag.tone === "bad" ? "danger-text" : tag.tone === "ok" ? "ok-text" : "muted"}>{tag.label}</span>
                      <span className="grow">
                        {s.n}. {s.step.change} <span className="muted">({[...s.step.files, ...s.step.newFiles.map((f) => `${f} (new)`)].join(", ")})</span>
                      </span>
                      {last && !last.pass && <span className="muted" title={last.note}>Check failed</span>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
