// Camera calibration: one step's body in the calibration window. A live preview (your camera, mirrored) with the
// hand skeleton, the live outline guide (amber until you're there, then green and it captures on its own), the
// drawing and the pen-practice path, the step's meter, and the line it says ("Hold it…", "Nice!"). The vision loop
// runs with what the chapter needs while the window is open; each kind of step is a runner (lib/camera/calib/
// runners.ts, runners2.ts, drawRunner.ts) fed every frame and the camera events; its sample goes to the window
// (onSample, onNext). With the frames setting on, a small crop of the hand or face is kept too. Force camera off
// ends it at once: the loop stops and the preview goes dark. Calibration limits fix 14: the stage takes the video's
// own shape, so nothing is cropped and the outline and skeleton sit on the hand on 4:3 and 16:9 cameras alike.
import { useEffect, useRef, useState } from "react";
import type { StepBodyProps } from "../types";
import type { Runner, Tick } from "../../../lib/camera/calib/runners";
import type { Live } from "../../../lib/camera/loop";
import { outlineRect, type Target } from "../../../lib/camera/calib/outline";
import { makeRunner } from "./makeRunner";
import "./calcam.css";

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
type View = { strokes: number[][]; cursor: { x: number; y: number; mode: string } | null };
const pts = (s: number[]) => s.reduce<string[]>((a, v, j) => (j % 2 ? a : [...a, `${v},${s[j + 1]}`]), []).join(" ");

/** "Name your gesture" (Teach a new gesture): the name and the command it runs. */
function NameStep(props: StepBodyProps) {
  const [name, setName] = useState("");
  const [cmd, setCmd] = useState("");
  const done = () => {
    props.onSample({ k: "name", name: name.trim(), cmd: cmd.trim() }, !!name.trim());
    props.onNext();
  };
  return (
    <div className="calcam calcam-form">
      <label>
        Name <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Spock salute" autoFocus />
      </label>
      <label>
        What it does (a command, as you'd say it) <input className="input" value={cmd} maxLength={200} onChange={(e) => setCmd(e.target.value)} placeholder="open notes" />
      </label>
      <button className="btn btn-primary" disabled={!name.trim()} onClick={done}>Next: show it to me</button>
    </div>
  );
}

function LiveStep(props: StepBodyProps) {
  const video = useRef<HTMLVideoElement | null>(null);
  const runner = useRef<Runner | null>(null);
  const finished = useRef(false);
  const [tick, setTick] = useState<Tick>({ status: "wait", progress: 0, line: "Getting the camera ready…" });
  const [hands, setHands] = useState<{ x: number; y: number }[][]>([]);
  const [view, setView] = useState<View | null>(null);
  const [path, setPath] = useState<{ x: number; y: number }[] | null>(null);
  const [err, setErr] = useState("");
  const [ar, setAr] = useState(16 / 9);
  const { step } = props;
  const tgt = (step.data?.target ?? null) as Target | null;

  // The preview and the vision loop with what this chapter needs.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [stream, loop, steps] = await Promise.all([import("../../../lib/camera/stream"), import("../../../lib/camera/loop"), import("../../../lib/camera/calib/steps")]);
        const st = await stream.acquire("calibrate");
        if (!alive) return;
        if (video.current && video.current.srcObject !== st) {
          video.current.srcObject = st;
          await video.current.play().catch(() => {});
        }
        await loop.want("calibrate", true, steps.NEEDS[step.section] ?? { hands: true });
        const e = loop.liveView().error;
        if (e && alive) setErr(e);
      } catch (e) {
        if (alive) setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [step.section]);

  // The runner: built when CRT Bot has said the instruction, fed every frame and camera event.
  useEffect(() => {
    if (!props.ready) return;
    let alive = true;
    let unLive: (() => void) | null = null;
    let unCam: (() => void) | null = null;
    let lastUi = 0;
    finished.current = false;
    void (async () => {
      const seed = step.id.split("").reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) + props.samples.length + Math.floor(Date.now() / 86400_000);
      const r = await makeRunner(step, seed);
      if (!alive || !r) return;
      runner.current = r;
      const withPath = r as Runner & { path?: { x: number; y: number }[] };
      if (withPath.path) setPath(withPath.path);
      const [loop, cam, { tune }, session, crops, smart] = await Promise.all([import("../../../lib/camera/loop"), import("../../../lib/camera/camEvents"), import("../../../lib/companion/tune"), import("./session"), import("../../../lib/camera/track/crops"), import("../../../lib/camera/track/smart")]);
      unCam = cam.onCam((e) => runner.current?.event?.(e.kind, e.id, performance.now()));
      unLive = loop.onLive((l: Live) => {
        if (!alive || finished.current || !runner.current) return;
        const now = performance.now();
        const t = runner.current.frame({ hands: l.hands, scores: l.scores as Record<string, number> | null, head: l.head, scene: l.scene, gesture: l.gesture, body: l.body }, now);
        if (now - lastUi > 80 || t.status === "done") {
          lastUi = now;
          setTick(t);
          setHands(l.hands.slice(0, 2).map((h) => h.map((p) => ({ x: 1 - p.x, y: p.y }))));
          const v = (runner.current as Runner & { view?: View }).view;
          if (v) setView({ ...v });
        }
        if (t.status === "done") {
          finished.current = true;
          if (t.sample !== undefined) {
            session.addSession(t.sample);
            props.onSample(t.sample, t.ok);
            // The frames setting: a crop of the hand or the face with its label.
            const k = (t.sample as { k?: string } | null)?.k;
            const h = l.hands[0];
            if (k === "hand" && h) {
              const xs = h.map((p) => p.x);
              const ys = h.map((p) => p.y);
              void crops.keepCrop(loop.liveVideo(), { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, "hand", String((step.data?.sign as string | null) ?? step.data?.count ?? "custom"), smart.setupNow());
            } else if (k === "face" && l.faceBox) void crops.keepCrop(loop.liveVideo(), l.faceBox, "face", String(step.data?.expr ?? ""), smart.setupNow());
          }
          window.setTimeout(() => alive && props.onNext(), tune("calib.niceMs"));
        }
      });
    })();
    return () => {
      alive = false;
      unLive?.();
      unCam?.();
      runner.current = null;
    };
    // The window remounts the body for a new step or a Redo, so `ready` is the only thing that changes here.
  }, [props.ready]);

  const pct = Math.round(tick.progress * 100);
  const box = tgt ? outlineRect(tgt, ar) : null;
  const shape = (v: HTMLVideoElement) => v.videoWidth && v.videoHeight && setAr(v.videoWidth / v.videoHeight);
  return (
    <div className="calcam">
      <div className="calcam-stage" style={{ aspectRatio: `${Math.round(ar * 1000) / 1000}` }}>
        <video ref={video} muted playsInline className="calcam-video" aria-label="Your camera" onLoadedMetadata={(e) => shape(e.currentTarget)} onResize={(e) => shape(e.currentTarget)} />
        <svg className="calcam-over" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
          {box && <rect className={`calcam-guide ${tick.guide ?? "idle"}`} x={box.x} y={box.y} width={box.w} height={box.h} rx={0.02} />}
          {path && <polyline className="calcam-path" points={path.map((p) => `${p.x},${p.y}`).join(" ")} />}
          {path && <circle className="calcam-start" cx={path[0].x} cy={path[0].y} r={0.018} />}
          {hands.map((h, i) => (
            <g key={i}>
              {BONES.map(([a, b]) => (h[a] && h[b] ? <line key={`${a}-${b}`} x1={h[a].x} y1={h[a].y} x2={h[b].x} y2={h[b].y} /> : null))}
            </g>
          ))}
          {view?.strokes.map((s, i) => <polyline key={`s${i}`} className="calcam-ink" points={pts(s)} />)}
          {view?.cursor && <circle className={`calcam-tip ${view.cursor.mode}`} cx={view.cursor.x} cy={view.cursor.y} r={0.012} />}
        </svg>
        {err && <p className="calcam-err" role="alert">{err}</p>}
      </div>
      <div className="calcam-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="This step">
        <i style={{ width: `${pct}%` }} className={tick.status === "done" ? (tick.ok ? "ok" : "meh") : ""} />
      </div>
      <p className={`calcam-line${tick.status === "done" && tick.ok ? " nice" : ""}`} role="status">
        {props.ready ? tick.line : "Listen to CRT Bot…"}
      </p>
    </div>
  );
}

export function CameraStep(props: StepBodyProps) {
  return props.step.kind === "name" ? <NameStep {...props} /> : <LiveStep {...props} />;
}
