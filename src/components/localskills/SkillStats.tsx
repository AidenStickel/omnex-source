// Run stats for a skill: compare models side by side (success, time, tokens) and the readable step log of
// each recent run (every step, tool call and script run).
import { useEffect, useState } from "react";
import { ls, type ModelStat, type RunRec } from "../../lib/localSkills";
import { msText, rateText } from "../../lib/localSkillsLogic";
import { Outputs } from "./RunCard";

export function SkillStats(props: { name: string | null; onClose: () => void }) {
  const [data, setData] = useState<{ stats: ModelStat[]; runs: RunRec[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    void ls.stats(props.name, 30).then(setData).catch(() => setData({ stats: [], runs: [] }));
  }, [props.name]);
  const model = (k: string) => k.split("::").pop() ?? k;
  return (
    <section className="card lsk-editor">
      <div className="row"><strong className="grow">{props.name ? `Runs of ${props.name}` : "Recent skill runs"}</strong><button className="btn btn-sm btn-ghost" onClick={props.onClose}>Close</button></div>
      {data && data.stats.length > 0 && (
        <table className="lsk-table">
          <thead><tr><th>Model</th><th>Success</th><th>Average time</th><th>Average tokens</th></tr></thead>
          <tbody>{data.stats.map((s) => <tr key={s.model}><td>{model(s.model)}</td><td>{rateText(s.ok, s.runs)}</td><td>{msText(s.avgMs)}</td><td>{s.avgTokens.toLocaleString()}</td></tr>)}</tbody>
        </table>
      )}
      {data && !data.runs.length && <p className="muted small">No runs yet.</p>}
      {data?.runs.map((r) => (
        <div key={r.id} className="lsk-run">
          <div className="row">
            <span className="grow">{r.ok ? "✓" : "⚠"} <strong>{r.skill}</strong> <span className="muted small">{model(r.model)} · {r.variant} version · {r.source} · {new Date(r.at).toLocaleString()}</span></span>
            <span className="muted small">{msText(r.ms)} · {r.tokens.toLocaleString()} tokens</span>
            <button className="btn btn-sm btn-ghost" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Hide log" : "Step log"}</button>
          </div>
          {open === r.id && <ol className="lsk-log">{r.steps.map((s, i) => <li key={i}><span className="muted mono">{msText(s.ms)}</span> <span className="lsk-kind">{s.kind}</span> {s.text}</li>)}</ol>}
          {r.error && <span className="muted small">{r.error}</span>}
          {open === r.id && <Outputs files={r.outputs} />}
        </div>
      ))}
    </section>
  );
}
