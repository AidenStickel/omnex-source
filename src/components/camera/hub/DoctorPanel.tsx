// Gesture doctor (owner, 2026-12-27: "I still struggle with gestures working 100% of the time" → "Build it all now"):
// the Gestures hub's third tab. The live view (what the camera sees, the best guesses, why the last try didn't
// fire, Missed?), the 3-minute practice, your examples per gesture with the misses you reported and the near misses
// it noticed (answer yes or no), training, roll back, and its settings. Loaded only when the tab opens.
import { useEffect, useState } from "react";
import { askYes } from "../../../lib/ask";
import { GESTURE_LABEL, GESTURES, type Gesture } from "../../../lib/camera/gestures";
import { BADGE_LABEL, score } from "../../../lib/camera/hub/reliability";
import { answerNearMiss, captureMiss, DOCTOR_EVENT, doctorData, forgetExamples, lastTraining, retrain, rollback, setDoctor } from "../../../lib/camera/doctor/run";
import { counts, liveVersion } from "../../../lib/camera/doctor/store";
import { thLines } from "../../../lib/camera/doctor/thresholds";
import { WHY_TEXT, type Why } from "../../../lib/camera/doctor/why";
import { Check } from "../CamParts";
import { DoctorLive } from "./DoctorLive";
import { DoctorPractice } from "./DoctorPractice";
import type { Hub } from "./useHub";

const pct = (x: number) => `${Math.round(x * 100)}%`;
const day = (ms: number) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function DoctorPanel(props: { on: boolean; onCameraOn: () => void; hub: Hub }) {
  const [d, setD] = useState(() => doctorData());
  const [result, setResult] = useState("");
  const [, setTick] = useState(0);
  useEffect(() => {
    const f = () => setD(doctorData());
    window.addEventListener(DOCTOR_EVENT, f);
    return () => window.removeEventListener(DOCTOR_EVENT, f);
  }, []);
  const cnt = counts(d);
  const v = liveVersion(d);
  const lt = lastTraining();
  const missed = (g: Gesture) => {
    const r = captureMiss(g);
    setResult(r.ok ? `Saved as ${GESTURE_LABEL[g].toLowerCase()}. ${r.text.replace(/^[^:]+: /, "Why: ")}` : r.text);
  };
  return (
    <div className="doc" aria-label="Gesture doctor">
      <p className="cam-muted">
        It learns your own way of doing each gesture from your misses and a short practice, adapts the thresholds to you and shows why a gesture didn't fire. Your model only adds to the built-in rules: whatever worked before still works. All on this PC, no AI tokens.
      </p>
      <DoctorLive on={props.on} onCameraOn={props.onCameraOn} onMissed={missed} result={result} />
      <h4 className="doc-h">Practice</h4>
      <DoctorPractice on={props.on} onCameraOn={props.onCameraOn} onDone={() => setD(doctorData())} />
      <h4 className="doc-h">Your examples</h4>
      <p className="cam-muted" role="status">
        {v ? `Your model is on: version of ${day(v.at)}, held-out ${pct(v.before)} before → ${pct(v.after)} after.` : "The built-in rules only (no personal model yet)."}
        {lt && !lt.kept ? ` Last training: ${lt.reason}` : ""}
      </p>
      <table className="doc-table">
        <thead>
          <tr>
            <th>Gesture</th>
            <th>Examples</th>
            <th>Missed</th>
            <th>Near misses</th>
            <th>Reliability</th>
          </tr>
        </thead>
        <tbody>
          {GESTURES.map((g) => {
            const st = props.hub.stats[g];
            const sc = score(st);
            return (
              <tr key={g}>
                <td>{GESTURE_LABEL[g]}</td>
                <td>{cnt[g] ?? 0}</td>
                <td>{st?.miss ?? 0}</td>
                <td>{st?.near ?? 0}</td>
                <td><span className={`hub-badge ${sc.badge}`}>{BADGE_LABEL[sc.badge]}</span></td>
              </tr>
            );
          })}
          <tr>
            <td>No gesture</td>
            <td>{cnt.none ?? 0}</td>
            <td colSpan={3} className="cam-muted">Moves that aren't gestures (so it learns what to ignore)</td>
          </tr>
        </tbody>
      </table>
      {d.near.length > 0 && (
        <div className="doc-near" aria-label="Near misses">
          <b>Near misses: were these gestures?</b>
          {d.near.map((n) => (
            <div key={n.t} className="cam-row">
              <span className="grow">
                {n.l === "none" ? "No gesture" : GESTURE_LABEL[n.l]} at {day(n.t)}, {Math.round(n.prog * 100)}% of the way. {WHY_TEXT[n.why as Why] ?? ""}
              </span>
              <button className="btn btn-sm" onClick={() => answerNearMiss(n.t, true)}>Yes, learn it</button>
              <button className="link-btn" onClick={() => answerNearMiss(n.t, false)}>No</button>
            </div>
          ))}
        </div>
      )}
      <div className="cam-row">
        <button className="btn btn-sm" onClick={() => (retrain(), setD(doctorData()), setTick((k) => k + 1))} disabled={!d.ex.length}>Train now</button>
        {d.live !== 0 && <button className="btn btn-sm" onClick={() => rollback()}>Roll back one version</button>}
        {d.ex.length > 0 && (
          <button className="link-btn" onClick={() => void askYes("Forget every gesture example? Your model versions stay, so you can still roll back.").then((y) => y && forgetExamples())}>
            Forget my examples
          </button>
        )}
      </div>
      <h4 className="doc-h">Settings</h4>
      <Check on={d.vote} label="My model votes with the rules (it fires what the rules miss)" onChange={(x) => setDoctor("vote", x)} />
      <Check on={d.adapt} label="Use thresholds adapted to me" onChange={(x) => setDoctor("adapt", x)} />
      <Check on={d.nearOn} label="Notice near misses" onChange={(x) => setDoctor("nearOn", x)} />
      {v && thLines(v.th).length > 0 && <p className="cam-muted">Adapted to you: {thLines(v.th).join(" · ")}.</p>}
    </div>
  );
}
