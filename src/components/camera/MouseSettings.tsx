// Camera page → Settings → Hands-free mouse: which mode starts, speed, smoothing, acceleration, dead zone, what
// clicks with the head mouse, the gesture that turns it on and off, auto-off, scrolling, and the corner calibration
// ("point at / look at the 4 corners of your screens") for each mode; snap to buttons loads on its own (SnapSettings).
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ACTIVATE_LABEL, CLICK_LABEL, MODE_LABEL, type Activate, type ClickTrigger, type MouseMode } from "../../lib/camera/mouse/mouseCfg";
import { boxFrom, boxProblem, CornerCapture, CORNER_LABEL, CORNERS, type Corner } from "../../lib/camera/mouse/calib";
import type { Pt } from "../../lib/camera/mouse/pointer";
import { Panel, Row, Seg } from "./CamParts";
import { useMouseCfg, useMouseView, type SetMouse } from "./useMouse";

const SnapSettings = lazy(() => import("./SnapSettings"));

function Calibrate(props: { mode: MouseMode; onDone: (msg: string) => void; set: SetMouse }) {
  const { mode } = props;
  const [got, setGot] = useState<Partial<Record<Corner, Pt>>>({});
  const [prog, setProg] = useState(0);
  const [seen, setSeen] = useState(false);
  const cap = useRef(new CornerCapture());
  const gotRef = useRef(got);
  gotRef.current = got;
  const next = CORNERS.find((c) => !got[c]);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/mouse/control").then((c) =>
      c
        .calibrateFeed(mode, (p) => {
          const now = performance.now();
          setSeen(!!p);
          const at = CORNERS.find((k) => !gotRef.current[k]);
          if (!at) return;
          // The next corner starts only once you've moved away from the last one.
          const prev = CORNERS.map((k) => gotRef.current[k]).filter((q): q is Pt => !!q).pop();
          const near = !!p && !!prev && Math.hypot(p.x - prev.x, p.y - prev.y) < (mode === "finger" ? 0.06 : 0.025);
          const hit = cap.current.update(near ? null : p, now);
          setProg(cap.current.progress(now));
          if (hit) setGot((g) => ({ ...g, [at]: hit }));
        })
        .then((f) => (alive ? (stop = f) : f())),
    );
    return () => {
      alive = false;
      stop?.();
    };
  }, [mode]);
  useEffect(() => {
    if (next) return;
    const box = boxFrom(got);
    if (box) {
      props.set(mode === "finger" ? "calFinger" : "calHead", box);
      props.onDone(`${MODE_LABEL[mode]} calibrated. The corners of your screens now match where you pointed.`);
    } else props.onDone(`That didn't work: ${boxProblem(got)} Try again.`);
  }, [next]);
  const what = mode === "finger" ? "Point your index finger at" : "Turn your head (nose first) toward";
  return (
    <div className="modal-backdrop" onClick={() => props.onDone("Calibration stopped.")}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`Calibrate the ${MODE_LABEL[mode].toLowerCase()}`} onClick={(e) => e.stopPropagation()}>
        <h2>Calibrate the {MODE_LABEL[mode].toLowerCase()}</h2>
        <p className="cam-muted">Sit how you normally sit. {what} each corner of your screens (all of them together, as one big screen) and hold still for a second. Nothing is clicked while you do this.</p>
        <div className="cam-corners" aria-hidden="true">
          {CORNERS.map((c) => (
            <i key={c} className={`${c}${got[c] ? " done" : c === next ? " now" : ""}`} />
          ))}
          <b>{next ? `${what} the ${CORNER_LABEL[next]} corner` : "Done"}</b>
        </div>
        <div className="cam-bar" role="progressbar" aria-valuenow={Math.round(prog * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Holding still">
          <span style={{ width: `${Math.round(prog * 100)}%` }} />
        </div>
        <p className="cam-muted" role="status">{seen ? "Hold still…" : mode === "finger" ? "I can't see your hand yet." : "I can't see your face yet."}</p>
        <div className="modal-actions">
          <button className="btn" onClick={() => (setGot({}), cap.current.reset())}>Start over</button>
          <button className="btn" onClick={() => props.onDone("Calibration stopped.")}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function MouseSettings() {
  const { m, set } = useMouseCfg();
  const v = useMouseView();
  const [cal, setCal] = useState<MouseMode | null>(null);
  const [msg, setMsg] = useState("");
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return (
    <>
      <Panel title="Hands-free mouse" right={v.on ? `${MODE_LABEL[v.mode]} on` : "Off"}>
        {v.supported === false && <p className="cam-err" role="alert">The hands-free mouse works on Windows and Mac for now. It isn't supported on this OS yet.</p>}
        <Row label="Mode" sub="What “mouse mode on” and the hold gesture start">
          <Seg<MouseMode> label="Mouse mode" value={m.mode} onChange={(x) => set("mode", x)} options={[["finger", "Finger mouse"], ["head", "Head mouse"]]} />
        </Row>
        <Row label="Turn on and off with" sub="Voice (“mouse mode on / off”) and the buttons always work">
          <select className="cam-sel" value={m.activate} onChange={(e) => set("activate", e.target.value as Activate)} aria-label="Gesture that turns mouse mode on and off">
            {(Object.keys(ACTIVATE_LABEL) as Activate[]).map((a) => (
              <option key={a} value={a}>{ACTIVATE_LABEL[a]}</option>
            ))}
          </select>
        </Row>
        <Row label="Auto-off" sub={`Turns off after ${m.autoOffSecs} s without your hand (finger) or face (head)`}>
          <input type="range" min={3} max={120} step={1} value={m.autoOffSecs} onChange={(e) => set("autoOffSecs", Number(e.target.value))} aria-label="Auto-off seconds" />
        </Row>
      </Panel>
      <Panel title="Movement">
        <Row label="Speed" sub={`${m.speed.toFixed(1)}×: higher reaches the edges with a smaller move`}>
          <input type="range" min={0.5} max={3} step={0.1} value={m.speed} onChange={(e) => set("speed", Number(e.target.value))} aria-label="Mouse speed" />
        </Row>
        <Row label="Smoothing" sub={`${pct(m.smoothing)}: higher is steadier with a little more lag`}>
          <input type="range" min={0} max={1} step={0.05} value={m.smoothing} onChange={(e) => set("smoothing", Number(e.target.value))} aria-label="Mouse smoothing" />
        </Row>
        <Row label="Acceleration" sub={m.accel === 0 ? "Off: the cursor follows one to one" : "Slow moves are extra precise; fast moves still go far"}>
          <input type="range" min={0} max={2} step={0.1} value={m.accel} onChange={(e) => set("accel", Number(e.target.value))} aria-label="Mouse acceleration" />
        </Row>
        <Row label="Dead zone" sub={m.deadZone ? "Tiny moves are ignored so holding still holds still" : "Off"}>
          <input type="range" min={0} max={0.02} step={0.001} value={m.deadZone} onChange={(e) => set("deadZone", Number(e.target.value))} aria-label="Mouse dead zone" />
        </Row>
        <Row label="Scroll speed" sub="Finger mouse: two fingers up, move up or down">
          <input type="range" min={0.2} max={3} step={0.1} value={m.scrollSpeed} onChange={(e) => set("scrollSpeed", Number(e.target.value))} aria-label="Scroll speed" />
        </Row>
      </Panel>
      <Suspense fallback={<p className="cam-muted">Loading snap to buttons…</p>}>
        <SnapSettings m={m} set={set} supported={v.supported} />
      </Suspense>
      <Panel title="Clicking">
        <p className="cam-muted">Finger mouse: pinch to click, pinch and hold to drag, pinch your thumb and middle finger to right-click.</p>
        <Row label="Head mouse clicks with" sub="Hold it a little longer to right-click (except dwell)">
          <select className="cam-sel" value={m.click} onChange={(e) => set("click", e.target.value as ClickTrigger)} aria-label="Head mouse click">
            {(Object.keys(CLICK_LABEL) as ClickTrigger[]).map((c) => (
              <option key={c} value={c}>{CLICK_LABEL[c]}</option>
            ))}
          </select>
        </Row>
        {m.click === "blink" && <p className="cam-muted">Every blink clicks. A long blink is easier on purpose; ordinary blinks don't count.</p>}
        {m.click === "mouth" && <p className="cam-muted">Talking can click too: pick a long blink if you talk to Omnex while using the head mouse.</p>}
      </Panel>
      <Panel title="Calibrate the corners" right="maps the camera to your screens">
        <p className="cam-muted">Point at (finger) or look at (head) the 4 corners of your screens. With more than one screen, use the outer corners of all of them: the cursor reaches every screen.</p>
        {(["finger", "head"] as MouseMode[]).map((x) => {
          const done = x === "finger" ? m.calFinger : m.calHead;
          return (
            <Row key={x} label={MODE_LABEL[x]} sub={done ? "Calibrated" : "Not calibrated: using a sensible default"}>
              <button className="btn" onClick={() => (setMsg(""), setCal(x))}>Calibrate</button>
              {done && <button className="link-btn" onClick={() => set(x === "finger" ? "calFinger" : "calHead", null)}>Reset</button>}
            </Row>
          );
        })}
        {msg && <p className="cam-muted" role="status">{msg}</p>}
      </Panel>
      {cal && <Calibrate mode={cal} set={set} onDone={(t) => (setCal(null), setMsg(t))} />}
    </>
  );
}
