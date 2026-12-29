// 5.6 Autopilot: give Omnex a roadmap or update list and it works through it
// one update at a time, waits out usage limits, and writes progress reports
// (always every few updates, and right away when an API is nearly out).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ModelPicker } from "./ModelPicker";
import { errorText, workspaces, type Project } from "../lib/api";
import { askYes } from "../lib/ask";

interface PlanStatus {
  plan: { id: string; name: string; items: string[]; providerId: string; model: string; createdAt: number };
  done: number;
  total: number;
  waitingLimit: boolean;
  current: string | null;
}

export function AutopilotCard(props: { onChanged: () => void }) {
  const [plans, setPlans] = useState<PlanStatus[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [name, setName] = useState("");
  const [plan, setPlan] = useState("");
  const [projectId, setProjectId] = useState("default");
  const [model, setModel] = useState("");
  const [every, setEvery] = useState(3);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => void invoke<PlanStatus[]>("autopilot_list").then(setPlans).catch(() => {});
  useEffect(() => {
    load();
    workspaces.projects().then(setProjects).catch(() => {});
    const t = window.setInterval(load, 15_000);
    return () => window.clearInterval(t);
  }, []);

  const readFile = async (f: File) => {
    if (/\.pdf$/i.test(f.name)) {
      setMsg("PDFs can't be read yet: open the PDF, copy its text and paste it here (or use the roadmap's JSON/Markdown).");
      return;
    }
    setPlan(await f.text());
    if (!name) setName(f.name.replace(/\.[^.]+$/, ""));
  };

  const start = async () => {
    const [providerId, m] = model.split("::");
    if (!providerId || !m) return setMsg("Choose a model.");
    setBusy(true);
    try {
      const rec = await invoke<{ items: string[] }>("autopilot_start", {
        input: { name, plan, projectId, providerId, model: m, reportEvery: every, dryRun: false },
      });
      setMsg(`Autopilot queued ${rec.items.length} updates with progress reports every ${every}. Make sure Automation is on.`);
      setPlan("");
      setName("");
      load();
      props.onChanged();
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(false);
  };

  return (
    <div className="card autopilot">
      <h3>Autopilot</h3>
      <p className="muted small">
        Paste or open your roadmap or update list. Omnex runs each update in order, waits when an AI is out of usage and continues after the reset. Every few updates,
        and whenever an API is nearly out, it uses the remaining usage to write a progress report: what's done, where it stopped, what's next, and the updated plan.
      </p>
      <div className="row">
        <input className="input grow" placeholder="Plan name" value={name} onChange={(e) => setName(e.target.value)} />
        <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Autopilot project">
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <ModelPicker value={model} onChange={setModel} emptyLabel="Choose a model…" />
      </div>
      <textarea
        className="input"
        rows={6}
        placeholder={"- First update\n- Second update\n1. Or a numbered list, Markdown headings, or Omnex's roadmap.json"}
        value={plan}
        onChange={(e) => setPlan(e.target.value)}
        aria-label="Plan"
      />
      <div className="row">
        <label className="btn btn-sm">
          Open file…
          <input type="file" accept=".md,.txt,.json,.markdown,.pdf" hidden onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
        </label>
        <label className="small">
          Progress report every{" "}
          <select className="select" value={every} onChange={(e) => setEvery(Number(e.target.value))}>
            {[1, 2, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>{" "}
          updates
        </label>
        <span className="grow" />
        <button className="btn btn-primary" disabled={busy || !plan.trim()} onClick={() => void start()}>
          {busy ? "Queuing…" : "Start autopilot"}
        </button>
      </div>
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      {plans.map((p) => (
        <div key={p.plan.id} className="autopilot-plan">
          <div className="row">
            <b className="grow">{p.plan.name}</b>
            <span className="muted small">
              {p.done} of {p.total} steps{p.waitingLimit ? " · waiting for usage to reset" : ""}
            </span>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => {
                void askYes(`Stop "${p.plan.name}" and cancel its unfinished steps?`).then((ok) => { if (ok) void invoke("autopilot_stop", { id: p.plan.id }).then(() => { load(); props.onChanged(); }); });
              }}
            >
              Stop
            </button>
          </div>
          <div className="bar">
            <i style={{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%` }} />
          </div>
          {p.current && <div className="muted small">Now: {p.current}</div>}
        </div>
      ))}
    </div>
  );
}
