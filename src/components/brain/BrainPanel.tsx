// Brain panel: what's in the brain, the model in use, tests, "Switch with tests" and Rollback.
// The brain file and fine-tune live in BrainFiles (same lazy chunk family, loaded with this panel).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { latestPerModel, modelKey, PARTS, scoreText, sizeText, tuneText, verdictLine, type Choice, type Item, type Overview, type Pack, type Plan, type TestRow } from "../../lib/brain";
import { ModelPicker } from "../ModelPicker";
import { BrainFiles } from "./BrainFiles";

function Parts({ o }: { o: Overview }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [pack, setPack] = useState<{ pack: Pack; window: number } | null>(null);
  const [model, setModel] = useState("");
  const [err, setErr] = useState("");
  const preview = (key: string) => {
    setModel(key);
    void invoke<{ pack: Pack; window: number; items: Item[] }>("brain_pack", { modelKey: key || null })
      .then((r) => { setPack(r); setItems(r.items); setErr(""); }).catch((e) => setErr(errorText(e)));
  };
  return (
    <div>
      <table className="table">
        <thead><tr><th>Part</th><th>Size</th></tr></thead>
        <tbody>{PARTS.map((p) => { const [n, t] = o.parts[p.id] ?? [0, 0]; return <tr key={p.id}><td>{p.label}</td><td className="mono">{sizeText(n, t)}</td></tr>; })}</tbody>
      </table>
      <div className="row wrap">
        <span className="small">What a model gets:</span>
        <ModelPicker value={model} onChange={preview} emptyLabel="Pick a model to preview" />
        <button className="btn" onClick={() => preview(model)}>Show</button>
      </div>
      {pack && <p className="small">{pack.pack.included.length} items, {pack.pack.tokens} of {pack.pack.budget} tokens{pack.window ? ` (window ${pack.window.toLocaleString("en-US")})` : ""}. {pack.pack.leftOut ? `${pack.pack.leftOut} more are added when a request mentions them.` : ""}</p>}
      {pack?.pack.text && <details><summary className="small">The pack</summary><pre className="mono small" style={{ whiteSpace: "pre-wrap" }}>{pack.pack.text}</pre></details>}
      {items && <details><summary className="small">Everything in the brain ({items.length})</summary>
        <ul className="small">{items.slice(0, 300).map((i) => <li key={i.key}>{i.text}{i.localOnly ? <span className="muted"> · home models only</span> : null}</li>)}</ul>
      </details>}
      {err && <div className="alert alert-error" role="alert">{err}</div>}
    </div>
  );
}

function Tests({ rows }: { rows: TestRow[] }) {
  const latest = latestPerModel(rows);
  if (!latest.length) return <p className="muted small">No model tested yet.</p>;
  return (
    <table className="table">
      <thead><tr><th>Model</th><th>Last result</th><th>Settings</th><th>When</th></tr></thead>
      <tbody>{latest.map((r) => (
        <tr key={r.id}><td className="mono">{r.model}</td><td>{scoreText(r.score)}</td><td className="small">{tuneText(r.tune)}</td><td className="small">{new Date(r.at).toLocaleString()}</td></tr>
      ))}</tbody>
    </table>
  );
}

function PlanView({ plan, onSwitch, busy }: { plan: Plan; onSwitch: () => void; busy: boolean }) {
  return (
    <div>
      <p className={plan.offer ? "tone-ok" : "tone-warn"} role="status">{verdictLine(plan)}</p>
      <table className="table">
        <thead><tr><th>Model</th><th>Settings</th><th>Score</th></tr></thead>
        <tbody>
          {plan.from && <tr><td className="mono">{plan.from.model.model} (in use)</td><td className="small">{tuneText(plan.from.tune)}</td><td>{scoreText(plan.old)}</td></tr>}
          {plan.tries.map((t, i) => (
            <tr key={i} className={i === plan.best ? "selected" : undefined}><td className="mono">{plan.to.model}{i === plan.best ? " (best)" : ""}</td><td className="small">{tuneText(t.tune)}</td><td>{t.score ? scoreText(t.score) : <span className="tone-warn">{t.error}</span>}</td></tr>
          ))}
        </tbody>
      </table>
      {plan.offer && <button className="btn btn-primary" disabled={busy} onClick={onSwitch}>Switch to {plan.to.model}</button>}
    </div>
  );
}

const choiceText = (c: Choice | null) => (c ? `${c.model.model} · ${tuneText(c.tune)}` : "None yet");

export default function BrainPanel() {
  const [o, setO] = useState<Overview | null>(null);
  const [pick, setPick] = useState("");
  const [tries, setTries] = useState(4);
  const [repeats, setRepeats] = useState(1);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const load = () => invoke<Overview>("brain_overview").then((v) => { setO(v); if (!pick && v.active) setPick(modelKey(v.active.model)); }).catch((e) => setErr(errorText(e)));
  useEffect(() => { void load(); }, []);
  const run = async (label: string, f: () => Promise<void>) => {
    setBusy(label); setErr(""); setNote("");
    try { await f(); } catch (e) { setErr(errorText(e)); } finally { setBusy(""); void load(); }
  };
  const test = () => run("Testing…", async () => {
    const r = await invoke<TestRow>("brain_test", { modelKey: pick, repeats });
    setNote(`${r.model}: ${scoreText(r.score)}`);
  });
  const trySwitch = () => run("Testing both models…", async () => { await invoke<Plan>("brain_switch", { modelKey: pick, tries, repeats }); });
  const doSwitch = (plan: Plan) => run("Switching…", async () => {
    if (!(await askYes(`Switch to ${plan.to.model}? Voice control and the brain use it from now on. The current model stays one click away.`))) return;
    const c = await invoke<Choice>("brain_use", { action: "switch", planId: plan.id });
    setNote(`Now using ${c.model.model}.`);
  });
  const rollback = () => run("Going back…", async () => {
    if (!(await askYes(`Go back to ${o?.previous?.model.model}?`))) return;
    const c = await invoke<Choice>("brain_use", { action: "rollback" });
    setNote(`Back on ${c.model.model}.`);
  });
  const setInChats = (on: boolean) => void api.settingsSet("device.brain.inChats", on ? "1" : "0").then(load).catch((e) => setErr(errorText(e)));
  if (!o) return err ? <div className="alert alert-error" role="alert">{err}</div> : <p className="muted small">Loading…</p>;
  return (
    <div className="stack">
      <h3>What's in the brain</h3>
      <Parts o={o} />
      <label className="row small"><input type="checkbox" checked={o.inChats} onChange={(e) => setInChats(e.target.checked)} /> Give every chat the brain (cloud AIs get only what may leave this PC; offline-only projects and EverBetter never do)</label>

      <h3>Model in use</h3>
      <p className="small">In use: <b>{choiceText(o.active)}</b></p>
      <p className="small">Earlier: {choiceText(o.previous)} {o.previous && <button className="btn" disabled={!!busy} onClick={rollback}>Rollback</button>}</p>

      <h3>Test a model</h3>
      <div className="row wrap">
        <ModelPicker value={pick} onChange={setPick} disabled={!!busy} emptyLabel="Pick a home model" />
        <label className="row small">Tries <select aria-label="Tries" value={tries} disabled={!!busy} onChange={(e) => setTries(Number(e.target.value))}>{[2, 4, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="row small">Each question <select aria-label="Repeats" value={repeats} disabled={!!busy} onChange={(e) => setRepeats(Number(e.target.value))}><option value={1}>once (quick)</option><option value={3}>3 times (steadier)</option></select></label>
        <button className="btn" disabled={!pick || !!busy} onClick={() => void test()}>Test a model</button>
        <button className="btn btn-primary" disabled={!pick || !!busy} onClick={() => void trySwitch()}>Switch with tests</button>
      </div>
      <p className="muted small">Tests run on home models only: the graded benchmark plus a voice-command test, with the brain in front of each question. A new model is tuned (up to the tries you pick) until it scores at least as well as the one in use.</p>
      {busy && <p role="status">{busy} This can take a few minutes.</p>}
      {o.plan && <PlanView plan={o.plan} busy={!!busy} onSwitch={() => void doSwitch(o.plan!)} />}
      {note && <div className="alert alert-ok" role="status">{note}</div>}
      {err && <div className="alert alert-error" role="alert">{err}</div>}

      <h3>Last results per model</h3>
      <Tests rows={o.tests} />

      <BrainFiles offer={o.finetune} />
    </div>
  );
}
