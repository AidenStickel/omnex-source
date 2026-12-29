// Voice page → Memory → Brain (voice extras): how many meanings it knows, the small model's held-out score and
// last retrain, the 5 closest meanings for a phrase you type, and the commands it mixes up most.
import { useEffect, useMemo, useState } from "react";
import { errorText } from "../../../lib/api";
import { describeStep } from "../../../lib/voice/commands";
import { storeGet } from "../../../lib/voice/v3/backend";
import { confusions, modelInfo } from "../../../lib/voice/v3/brainView";
import type { Example } from "../../../lib/voice/v3/meaning";
import { voiceController } from "../../VoiceControl";
import "./extras.css";

export default function BrainView() {
  const ctl = useMemo(() => voiceController(), []);
  const [size, setSize] = useState<number | null>(null);
  const [info, setInfo] = useState<ReturnType<typeof modelInfo>>(null);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ ex: Example; score: number }[] | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    void import("../../../lib/voice/v3/ladderDeps").then((ld) => ld.indexNow()).then((ix) => setSize(ix?.size ?? 0)).catch(() => setSize(0));
    void storeGet("brainmodel").then((r) => setInfo(modelInfo(r))).catch(() => {});
  }, []);
  const find = async () => {
    setMsg("");
    try {
      const [ld, m] = await Promise.all([import("../../../lib/voice/v3/ladderDeps"), import("../../../lib/voice/v3/meaning")]);
      const ix = await ld.indexNow();
      if (!ix?.size) return setMsg("The meaning index is empty. It is built the first time the meaning model in LM Studio runs.");
      const [v] = await m.embedTexts([q.trim()]);
      setRows(ix.top(v ?? [], 5));
    } catch (e) {
      setMsg(`The meaning model isn't answering: ${errorText(e)}`);
    }
  };
  const mixups = confusions(ctl.store.brain, 8);
  return (
    <div className="card">
      <h4>Brain</h4>
      <p className="small">
        {size === null ? "…" : `${size} meanings`} ·{" "}
        {info ? `small model: ${info.heldOut}% right on new phrases (plain matching ${info.nn}%), ${info.used ? "in use" : info.vetoed ? "not used: it scored your commands lower" : "not used yet"}${info.at ? `, last retrained ${new Date(info.at).toLocaleString()}` : ""}` : "no small model yet (Retrain brain makes one)"}
      </p>
      <form className="row small" style={{ gap: 6 }} onSubmit={(e) => (e.preventDefault(), q.trim() && void find())}>
        <input className="input grow" aria-label="A phrase to look up" placeholder="Type a phrase, like keep the music going" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-sm" type="submit" disabled={!q.trim()}>Closest meanings</button>
      </form>
      {msg && <p className="small vx-warn">{msg}</p>}
      {rows && (rows.length ? (
        <ol className="small">
          {rows.map((r) => <li key={r.ex.phrase}>{r.ex.steps.map(describeStep).join(", then ")} <span className="muted">· like “{r.ex.phrase}” · {Math.round(r.score * 100)}%</span></li>)}
        </ol>
      ) : <p className="muted small">No close meanings.</p>)}
      <h4>Mixed up most</h4>
      {mixups.length ? (
        <ul className="small">{mixups.map((c) => <li key={c.ran + c.meant}>{c.ran} <span className="muted">instead of</span> “{c.meant}” <span className="muted">· {c.n}×</span></li>)}</ul>
      ) : <p className="muted small">Nothing yet. When you fix a command it did wrong, the pair shows up here.</p>}
    </div>
  );
}
