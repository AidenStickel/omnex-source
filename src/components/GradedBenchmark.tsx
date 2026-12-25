// N178 Graded benchmark on the Local AI Center page: fixed questions with exact answers, graded by code
// (no AI judge), each run 3 times. Two home models (or one model at two settings) get two comparable
// scores from one click. Every result is saved with the model, its settings and the date.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { progressText, scoreText, targetName, verdictText, type Question, type Report, type Settings, type Summary } from "../lib/evals";
import { ModelPicker } from "./ModelPicker";

type Pick = { value: string; thinking: string; temperature: string };
type Catalog = { groups: { id: string; label: string }[]; questions: Question[]; repeats: number };

const THINKING = [["", "Model default"], ["off", "Thinking off"], ["low", "Thinking low"], ["medium", "Thinking medium"], ["high", "Thinking high"]];

function settingsOf(p: Pick): Settings {
  const t = Number(p.temperature);
  return { thinking: p.thinking, temperature: p.temperature.trim() !== "" && Number.isFinite(t) ? t : null };
}

function PickRow(props: { label: string; pick: Pick; onChange: (p: Pick) => void; disabled: boolean; emptyLabel?: string }) {
  const { pick } = props;
  return (
    <div className="row wrap">
      <b className="small">{props.label}</b>
      <ModelPicker value={pick.value} onChange={(value) => props.onChange({ ...pick, value })} disabled={props.disabled} emptyLabel={props.emptyLabel} />
      <select aria-label={`${props.label} thinking`} value={pick.thinking} disabled={props.disabled} onChange={(e) => props.onChange({ ...pick, thinking: e.target.value })}>
        {THINKING.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <label className="row small">Temperature <input className="input narrow" aria-label={`${props.label} temperature`} type="number" min={0} max={2} step={0.1} placeholder="server's" value={pick.temperature} disabled={props.disabled} onChange={(e) => props.onChange({ ...pick, temperature: e.target.value })} /></label>
    </div>
  );
}

function ScoreTable({ summaries, groups }: { summaries: Summary[]; groups: { id: string; label: string }[] }) {
  const shown = groups.filter((g) => summaries.some((s) => s.groups.some((x) => x.group === g.id)));
  return (
    <table className="table">
      <thead><tr><th>Model</th><th>Score</th>{shown.map((g) => <th key={g.id}>{g.label}</th>)}<th>Time</th></tr></thead>
      <tbody>{summaries.map((s) => (
        <tr key={`${s.batch}-${s.providerId}-${s.model}-${JSON.stringify(s.settings)}`}>
          <td className="mono">{targetName(s)}</td>
          <td><b>{scoreText(s)}</b>{s.errors > 0 && <div className="small tone-warn">{s.errors} answers never arrived</div>}</td>
          {shown.map((g) => { const x = s.groups.find((y) => y.group === g.id); return <td key={g.id} className="mono">{!x ? "–" : x.counted ? `${x.passed}/${x.counted}` : "skipped"}</td>; })}
          <td className="mono">{Math.round(s.seconds)} s</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

export function GradedBenchmark() {
  const [a, setA] = useState<Pick>({ value: "", thinking: "off", temperature: "" });
  const [b, setB] = useState<Pick>({ value: "", thinking: "low", temperature: "" });
  const [repeats, setRepeats] = useState(3);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; started: number; codeOff?: string | null } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [past, setPast] = useState<Summary[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => {
    void invoke<Catalog>("eval_questions").then(setCatalog).catch(() => {});
    void invoke<Summary[]>("eval_history", { limit: 20 }).then(setPast).catch(() => {});
  };
  useEffect(() => {
    load();
    const off = listen<{ done: number; total: number; codeOff?: string | null }>("evals:progress", (e) =>
      setProgress((p) => ({ done: e.payload.done, total: e.payload.total, started: e.payload.done === 0 || !p ? Date.now() : p.started, codeOff: e.payload.codeOff ?? p?.codeOff })));
    return () => { void off.then((f) => f()); };
  }, []);
  const ready = (p: Pick) => !!p.value.split("::")[1];
  const run = () => {
    const picks = [a, b].filter(ready);
    if (!picks.length) return;
    const targets = picks.map((p) => { const [providerId, model] = p.value.split("::"); return { providerId, model, settings: settingsOf(p) }; });
    setBusy(true); setReport(null); setMsg(null); setProgress(null);
    invoke<Report>("eval_run", { targets, repeats })
      .then((r) => { setReport(r); load(); })
      .catch((e) => setMsg(errorText(e)))
      .finally(() => setBusy(false));
  };
  const remove = (id: string) => void invoke("eval_delete", { id }).then(load).catch((e) => setMsg(errorText(e)));
  const groups = catalog?.groups ?? [];
  const mine = catalog?.questions.filter((q) => !q.builtin) ?? [];
  const count = catalog?.questions.length ?? 0;
  const names = report?.summaries.map(targetName) ?? [];
  return (
    <div className="card">
      <h3>Graded benchmark</h3>
      <p className="muted small">Questions with exact answers, checked by code, not by an AI. Each question runs {repeats} times. Pick two home models, or one model twice with different settings, to see which is better and by how much. Code answers run in a locked-down sandbox.</p>
      <PickRow label="Model A" pick={a} onChange={setA} disabled={busy} emptyLabel="Pick a home model" />
      <PickRow label="Model B" pick={b} onChange={setB} disabled={busy} emptyLabel="None (score A only)" />
      <div className="row wrap">
        <label className="row small">Runs per question<select aria-label="Runs per question" value={repeats} disabled={busy} onChange={(e) => setRepeats(Number(e.target.value))}>{[1, 3, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        {!busy && <button className="btn btn-primary btn-sm" disabled={!ready(a) && !ready(b)} onClick={run}>{ready(a) && ready(b) ? "Run and compare" : "Run"}</button>}
        {busy && <button className="btn btn-sm" onClick={() => void invoke("eval_stop")}>Stop</button>}
        <span className="muted small">{count} questions</span>
      </div>
      {busy && progress && progress.total > 0 && (
        <div className="dw-line">
          <progress aria-label="Benchmark progress" max={progress.total} value={progress.done} />
          <div className="small muted">{progressText(progress.done, progress.total, progress.started, Date.now())}</div>
        </div>
      )}
      {progress?.codeOff && <p className="small tone-warn">{progress.codeOff}</p>}
      {report && report.summaries.length > 0 && <ScoreTable summaries={report.summaries} groups={groups} />}
      {report?.comparison && names.length === 2 && <p className="small"><b>{verdictText(report.comparison, names[0], names[1])}</b></p>}
      {msg && <p className="small tone-warn">{msg}</p>}
      <details>
        <summary className="small">Questions ({count - mine.length} built in, {mine.length} yours)</summary>
        <p className="muted small">Add your own with “Save as test” under any message you sent in a chat.</p>
        <table className="table">
          <tbody>{(catalog?.questions ?? []).map((q) => (
            <tr key={q.id}>
              <td className="small">{groups.find((g) => g.id === q.group)?.label ?? q.group}</td>
              <td className="small">{q.prompt.split("\n")[0].slice(0, 110)}</td>
              <td>{!q.builtin && <button className="btn btn-sm" onClick={() => remove(q.id)}>Remove</button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </details>
      {past.length > 0 && (
        <details>
          <summary className="small">Past runs</summary>
          <table className="table">
            <thead><tr><th>Date</th><th>Model</th><th>Score</th><th>Time</th></tr></thead>
            <tbody>{past.map((s) => (
              <tr key={`${s.batch}-${s.providerId}-${s.model}-${JSON.stringify(s.settings)}`}>
                <td className="small">{new Date(s.at).toLocaleString()}</td>
                <td className="mono small">{targetName(s)}</td>
                <td>{scoreText(s)}</td>
                <td className="mono">{Math.round(s.seconds)} s</td>
              </tr>
            ))}</tbody>
          </table>
        </details>
      )}
    </div>
  );
}
