// Voice page → Analytics → Benchmarks (voice extras): compare the installed models with your own history.
// Runs only when you click. A clear winner gets a note (here and in the Inbox) and a Switch button; switching
// goes through the model-slot test, so a model that doesn't pass is never used. Logic: lib/voice/v3/bench.ts.
import { useMemo, useState } from "react";
import { errorText } from "../../../lib/api";
import { modelSlots, announceChange } from "../../../lib/modelSlotsApi";
import type { BenchKind, BenchRow } from "../../../lib/voice/v3/bench";
import { voiceController } from "../../VoiceControl";

const KINDS: { id: BenchKind; label: string; about: string }[] = [
  { id: "hearing", label: "Hearing benchmark", about: "Your saved recordings (or this PC's voice saying your past commands) through each hearing model." },
  { id: "thinking", label: "Thinking benchmark", about: "Phrases the AI had to work out, through each local AI." },
  { id: "voice", label: "Voice benchmark", about: "The same sentences through each speaking voice, timed." },
];

export default function BenchCard() {
  const ctl = useMemo(() => voiceController(), []);
  const [busy, setBusy] = useState<BenchKind | null>(null);
  const [res, setRes] = useState<Partial<Record<BenchKind, { rows: BenchRow[]; note: string | null; winner?: string }>>>({});
  const [msg, setMsg] = useState("");
  const run = async (kind: BenchKind) => {
    setBusy(kind);
    setMsg("");
    try {
      const [{ realBench, benchAndRecommend }, ld, { pickWinner }] = await Promise.all([import("../../../lib/voice/v3/benchReal"), import("../../../lib/voice/v3/ladderDeps"), import("../../../lib/voice/v3/bench")]);
      const out = await benchAndRecommend(kind, realBench(ctl.store.brain, await ld.quizNow()), false);
      setRes((r) => ({ ...r, [kind]: { rows: out.rows, note: out.note, winner: pickWinner(out.rows)?.row.model } }));
    } catch (e) {
      setMsg(errorText(e));
    }
    setBusy(null);
  };
  const switchTo = async (kind: BenchKind, model: string) => {
    const { BENCH_SLOT } = await import("../../../lib/voice/v3/benchReal");
    const r = await modelSlots.switchTo(BENCH_SLOT[kind], model).catch((e) => ({ report: { message: errorText(e), applied: false } }));
    setMsg(r.report?.message ?? "Switched.");
    if (r.report?.applied) announceChange();
  };
  return (
    <div className="card">
      <h4>Benchmarks</h4>
      <p className="muted small">Compare the models on this PC with your own commands. Each one runs only when you click it and can take a few minutes.</p>
      {KINDS.map((k) => {
        const r = res[k.id];
        return (
          <div key={k.id} className="vp-stack">
            <div className="row small" style={{ gap: 8, alignItems: "center" }}>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => void run(k.id)}>{busy === k.id ? "Running…" : k.label}</button>
              <span className="muted grow">{k.about}</span>
            </div>
            {r && (r.rows.length ? (
              <table className="small vx-table">
                <thead><tr><th>Model</th><th>Right</th><th>Speed</th><th /></tr></thead>
                <tbody>
                  {r.rows.map((x) => (
                    <tr key={x.model}>
                      <td>{x.name}{x.current ? " (in use)" : ""}</td>
                      <td>{x.error ? <span className="vx-warn">{x.error}</span> : x.skipped ? "not tested" : `${x.passed}/${x.total}`}</td>
                      <td>{x.total ? `${x.ms} ms` : "–"}</td>
                      <td>{r.winner === x.model && <button className="btn btn-sm btn-primary" onClick={() => void switchTo(k.id, x.model)}>Switch (tested first)</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="muted small">No installed models to compare for this.</p>)}
            {r?.note && <p className="small">{r.note}</p>}
          </div>
        );
      })}
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}
