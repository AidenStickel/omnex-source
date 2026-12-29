// Voice page → Analytics (voice extras, loaded when opened): understood first try with a chart, goals with
// progress bars (editable), speed per step, top and most-failed commands, where answers came from, the
// history browser and the model benchmarks. Numbers: lib/voice/v3/analytics.ts, from what the brain logs.
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { api } from "../../../lib/api";
import { BRAIN_CHANGED } from "../../../lib/voice/v3/brainStore";
import {
  DEFAULT_GOALS, entriesIn, firstTryChart, firstTryPct, goalProgress, GOALS_KEY, mostFailed, parseGoals, RANGES, SOURCE_LABEL, sources, STEPS, stepSpeed, topCommands,
  type Goals, type Range, type Source,
} from "../../../lib/voice/v3/analytics";
import { answerSamples, speedSummary } from "../../../lib/voice/v3/speedMeter";
import { loadTries, scoreLine } from "../../../lib/argus/brain/firstTry";
import { voiceController } from "../../VoiceControl";
import { BarChart, BarList } from "./Chart";
import { HistoryCard } from "./HistoryCard";
import "./extras.css";

const BenchCard = lazy(() => import("./BenchCard"));
const ms = (v: number | null) => (v === null ? "–" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);

export function AnalyticsSheet() {
  const ctl = useMemo(() => voiceController(), []);
  const [, setTick] = useState(0);
  const [range, setRange] = useState<Range>("today");
  const [goals, setGoals] = useState<Goals>(DEFAULT_GOALS);
  const [edit, setEdit] = useState<Goals | null>(null);
  useEffect(() => {
    const re = () => setTick((t) => t + 1);
    window.addEventListener(BRAIN_CHANGED, re);
    void (ctl.store.loaded ? Promise.resolve() : ctl.store.load()).then(re).catch(() => {});
    void api.settingsAll().then((r) => setGoals(parseGoals(r[GOALS_KEY]))).catch(() => {});
    return () => window.removeEventListener(BRAIN_CHANGED, re);
  }, [ctl]);

  const b = ctl.store.brain;
  const entries = entriesIn(b, range);
  const chart = firstTryChart(b, range);
  const pct = firstTryPct(b, range);
  const speed = stepSpeed(entries);
  const src = sources(entries);
  const fw = speedSummary([...entries, ...answerSamples()]);
  const save = () => {
    if (!edit) return;
    const g = parseGoals(JSON.stringify(edit));
    setGoals(g);
    setEdit(null);
    void api.settingsSet(GOALS_KEY, JSON.stringify(g)).catch(() => {});
  };
  const field = (k: keyof Goals, label: string, unit: string) => (
    <label className="small">
      {label}{" "}
      <input className="input" type="number" style={{ width: 90 }} aria-label={`${label} goal`} value={edit?.[k] ?? ""} onChange={(e) => edit && setEdit({ ...edit, [k]: Number(e.target.value) })} /> {unit}
    </label>
  );

  return (
    <div className="vp-stack">
      <div className="vx-ranges" role="group" aria-label="Range">
        {RANGES.map((r) => <button key={r.id} className={`btn btn-sm ${range === r.id ? "btn-primary" : ""}`} onClick={() => setRange(r.id)}>{r.label}</button>)}
      </div>
      <div className="vp-sheet-cols">
        <div className="vp-stack">
          <div className="card">
            <h4>Understood first try: {pct === null ? "no commands yet" : `${pct}%`}</h4>
            <BarChart title={`Understood first try, ${RANGES.find((r) => r.id === range)?.label.toLowerCase()}`} bars={chart.map((c) => ({ label: c.label, value: c.pct, note: c.total ? `${c.ok} of ${c.total}` : undefined }))} max={100} unit="%" />
          </div>
          <div className="card">
            <div className="row"><h4 className="grow">Goals</h4>{edit ? <button className="btn btn-sm btn-primary" onClick={save}>Save goals</button> : <button className="btn btn-sm" onClick={() => setEdit(goals)}>Edit goals</button>}</div>
            {edit ? (
              <div className="vp-stack">
                {field("firstTry", "Understood first try", "%")}
                {field("builtinMs", "Built-in commands under", "ms")}
                {field("homeAiMs", "Home AI answers under", "ms")}
              </div>
            ) : (
              goalProgress(b, goals, range).map((g) => (
                <div key={g.key} className="vx-goal small" title={`${g.label}: now ${g.now}, goal ${g.goal}`}>
                  <span>{g.label} <span className="muted">· goal {g.goal}</span></span>
                  <span className={`vx-goal-track ${g.met ? "met" : ""}`} role="progressbar" aria-valuenow={g.pct} aria-valuemin={0} aria-valuemax={100} aria-label={g.label}><span style={{ width: `${g.pct}%` }} /></span>
                  <span>{g.now}{g.met ? " ✓" : ""}</span>
                </div>
              ))
            )}
          </div>
          <div className="card">
            <h4>Speed per step</h4>
            <table className="small vx-table">
              <thead><tr><th>Step</th><th>Median</th><th>Slowest</th><th>Commands</th></tr></thead>
              <tbody>{STEPS.map((st) => <tr key={st.key}><td>{st.label}</td><td>{ms(speed[st.key].median)}</td><td>{ms(speed[st.key].slowest)}</td><td>{speed[st.key].n}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="card" aria-label="Time to first word">
            <h4>Time to first word: {ms(fw.p50)} median / {ms(fw.p90)} 90%</h4>
            <p className="small muted">From the end of what you said to Argus's first sound ({fw.n} {fw.n === 1 ? "reply" : "replies"}; the goal is 1 s median). Say “Argus, speed check” to hear it.</p>
            {Object.entries(fw.byVia).map(([k, v]) => <div key={k} className="small">{k}: {ms(v.p50)} median · {v.n}</div>)}
          </div>
          <div className="card" aria-label="First-try score">
            <h4>First try</h4>
            <p className="small">{scoreLine(loadTries(), Date.now())}</p>
            <p className="small muted">A request counts unless a correction or the same request follows within 30 s. Say “Argus, how am I doing on first tries” to hear it.</p>
          </div>
        </div>
        <div className="vp-stack">
          <div className="card">
            <h4>Top commands</h4>
            <BarList rows={topCommands(entries, 6).map((r) => ({ label: r.text, n: r.n }))} empty="No commands in this range yet." />
            <h4>Most failed</h4>
            <BarList rows={mostFailed(entries, 6).map((r) => ({ label: `“${r.text}”`, n: r.n }))} empty="Nothing failed in this range." />
          </div>
          <div className="card">
            <h4>Where answers came from</h4>
            <BarList rows={(Object.keys(SOURCE_LABEL) as Source[]).map((k) => ({ label: SOURCE_LABEL[k], n: src[k] })).filter((r) => r.n > 0)} empty="No commands in this range yet." />
          </div>
        </div>
      </div>
      <HistoryCard entries={b.mistakes} onFix={(id, text) => ctl.fixRun(id, text)} />
      <Suspense fallback={null}><BenchCard /></Suspense>
    </div>
  );
}
