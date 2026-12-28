// Gesture doctor: the 3-minute practice. The worst gestures first (swipes, wave, points: 8 each), then thumbs and the
// open palm (4 each), then a few "no gesture" moves. Each step says "get ready", then "go" and records the next
// 2.2 s from the frame ring; whether the camera caught it is the "before". At the end it trains through the safe
// rule and shows before and after on your held-out examples. Nothing runs while you practice (Try-it mode).
import { useEffect, useRef, useState } from "react";
import { doctorPlan, sessionLine, sessionProgress, sessionSaw, skipStep, startSession, tickSession, type Session } from "../../../lib/camera/doctor/session";
import type { TrainOut } from "../../../lib/camera/doctor/train";
import type { Gesture } from "../../../lib/camera/gestures";

const pct = (x: number) => `${Math.round(x * 100)}%`;
/** A text progress bar: [#######-------] 45%. */
export const textBar = (p: number, w = 20) => `[${"#".repeat(Math.round((p / 100) * w)).padEnd(w, "-")}] ${p}%`;

export function DoctorPractice(props: { on: boolean; onCameraOn: () => void; onDone: () => void }) {
  const [s, setS] = useState<Session | null>(null);
  const [now, setNow] = useState(Date.now());
  const [out, setOut] = useState<TrainOut | null>(null);
  const [saved, setSaved] = useState(0);
  const ref = useRef<Session | null>(null);
  ref.current = s;
  const running = !!s && s.phase !== "done";
  /** Trains on everything recorded (a moment after the last step is saved). */
  const finish = () => void import("../../../lib/camera/doctor/run").then((m) => window.setTimeout(() => (setOut(m.retrain()), props.onDone()), 400));

  // While running: Try-it mode (nothing runs), the loop watching hands, and the camera's gestures marking a catch.
  useEffect(() => {
    if (!running || !props.on) return;
    let alive = true;
    const uns: (() => void)[] = [];
    void (async () => {
      const [run, cam, loop] = await Promise.all([import("../../../lib/camera/gestureRun"), import("../../../lib/camera/camEvents"), import("../../../lib/camera/loop")]);
      if (!alive) return;
      run.setTryIt(true);
      void loop.want("try", true);
      void loop.want("practice", true);
      uns.push(() => run.setTryIt(false), () => void loop.want("try", false), () => void loop.want("practice", false));
      uns.push(cam.onCam((ev) => ev.kind === "gesture" && setS((cur) => (cur ? sessionSaw(cur, ev.id as Gesture) : cur))));
    })();
    return () => {
      alive = false;
      uns.forEach((f) => f());
    };
  }, [running, props.on]);
  // The clock: phases move on, each "go" is recorded, the end trains.
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      const n = Date.now();
      setNow(n);
      const cur = ref.current;
      if (!cur || cur.phase === "done") return;
      const r = tickSession(cur, n);
      if (r.s === cur) return;
      setS(r.s);
      if (r.record) {
        const rec = r.record;
        void import("../../../lib/camera/doctor/run").then((m) => m.recordStep(rec.l, rec.from, rec.to) && setSaved((k) => k + 1));
      }
      if (r.s.phase === "done") finish();
    }, 100);
    return () => window.clearInterval(t);
  }, [running]);

  if (!props.on)
    return (
      <div className="cam-row">
        <span className="cam-muted">The practice needs the camera.</span>
        <button className="btn" onClick={props.onCameraOn}>Turn camera on</button>
      </div>
    );
  if (!s)
    return (
      <div className="cam-row">
        <button className="btn btn-primary" onClick={() => (setOut(null), setSaved(0), setS(startSession(Date.now(), doctorPlan())))}>
          Start the gesture doctor (about 3 minutes)
        </button>
        <span className="cam-muted grow">Swipes, wave and points first (8 each), then thumbs and the open palm, then a few moves that aren't gestures. It learns from your hand, then shows before and after.</span>
      </div>
    );
  const line = sessionLine(s);
  const pr = sessionProgress(s, now);
  return (
    <div className="doc-practice" aria-label="Gesture doctor practice">
      <div className={"doc-prompt" + (s.phase === "go" ? " go" : "")} role="status">
        <b>{line.title}</b>
        <span>{line.how}</span>
      </div>
      <pre className="doc-progress" aria-label="Progress">{`${textBar(pr.pct)}  ${pr.done} of ${pr.total} · about ${Math.floor(pr.left / 60)}:${String(pr.left % 60).padStart(2, "0")} left · ${saved} saved`}</pre>
      {running && (
        <div className="cam-row">
          <button className="btn btn-sm" onClick={() => setS(skipStep(s, Date.now()))}>Skip this one</button>
          <button className="link-btn" onClick={() => (setS({ ...s, phase: "done" }), finish())}>Stop and train on what I did</button>
          <span className="cam-muted grow">{s.tried ? `Caught while practicing: ${s.caught} of ${s.tried}` : ""}</span>
        </div>
      )}
      {s.phase === "done" && (
        <div className="doc-result">
          {!out ? (
            <span className="cam-muted">Training…</span>
          ) : (
            <>
              <b>{out.kept ? "Your personal model is on." : "Kept what you had."}</b>
              <span>{out.reason}</span>
              {out.after.n > 0 && (
                <span>
                  Held-out examples ({out.after.n}): rules alone {pct(out.rules.score)} · before {pct(out.before.score)} · after {pct(out.after.score)}
                </span>
              )}
              <span className="cam-muted">While practicing the camera caught {s.caught} of {s.tried}.</span>
            </>
          )}
          <div className="cam-row">
            <button className="btn btn-sm" onClick={() => (setOut(null), setSaved(0), setS(startSession(Date.now(), doctorPlan())))}>Practice again</button>
          </div>
        </div>
      )}
    </div>
  );
}
