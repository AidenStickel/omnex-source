// Camera calibration: one step's body in the calibration window. A live preview (your camera, mirrored) with the
// hand skeleton and the drawing, the step's meter, and the line it says ("Hold it…", "Nice!"). The vision loop runs
// with what the section needs while the window is open; each kind of step is a runner (lib/camera/calib/runners.ts,
// drawRunner.ts) fed every frame and the camera events, and its sample goes to the window (onSample, onNext).
// Force camera off ends it at once: the loop stops and the preview goes dark.
import { useEffect, useRef, useState } from "react";
import type { StepBodyProps } from "../types";
import type { Runner, Tick } from "../../../lib/camera/calib/runners";
import type { Live } from "../../../lib/camera/loop";
import { DrawRunner } from "./drawRunner";
import "./calcam.css";

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

async function makeRunner(kind: string, data: Record<string, unknown>, seed: number): Promise<Runner | null> {
  const [r, { tune }, learn, steps, signs, face, loop, botKit, talk] = await Promise.all([
    import("../../../lib/camera/calib/runners"),
    import("../../../lib/companion/tune"),
    import("../../../lib/camera/track/learn"),
    import("../../../lib/camera/calib/steps"),
    import("../../../lib/camera/signs"),
    import("../../../lib/camera/face"),
    import("../../../lib/camera/loop"),
    import("../../../lib/camera/botKit"),
    import("../../../lib/companion/talk"),
  ]);
  const o = { holdMs: tune("calib.signMs"), waitMs: tune("calib.waitS") * 1000, samples: tune("calib.samples"), read: (h: Parameters<typeof signs.readHand>[0]) => signs.readHand(h) };
  const sens = loop.loopSettings()?.plus.faceSens ?? 0.25;
  const need = (e: string) => face.need(e as Parameters<typeof face.need>[0], sens);
  const off = learn.faceOffsets();
  switch (kind) {
    case "scene": return new r.SceneRunner(6000);
    case "sign": return new r.SignRunner((data.sign as string | null) ?? null, (data.count as number | null) ?? null, o);
    case "count2": return new r.Count2Runner(Number(data.n), o);
    case "pen": return new r.PenRunner(learn.trackSettings().pen, o);
    case "draw": return new DrawRunner(String(data.l));
    case "gesture": return new r.GestureRunner(String(data.gesture), 8000);
    case "face": return new r.FaceRunner(String(data.expr), need, (e, v) => Math.min(1, v + (off[e] ?? 0)), o);
    case "head": return new r.HeadRunner(String(data.move), 8000);
    case "pose": return new r.PoseRunner((data.move as string | null) ?? null, data.move ? 12000 : 6000);
    case "game": {
      const targets = steps.gameTargets(String(data.game), Number(data.rounds) || 3, seed);
      return new r.GameRunner(targets, { ...o, holdMs: 1500, settleMs: 1300 }, (text) => void botKit.botLine(text, talk.chatterAloud() ? "voice" : "bubble"));
    }
  }
  return null;
}

export function CameraStep(props: StepBodyProps) {
  const video = useRef<HTMLVideoElement | null>(null);
  const runner = useRef<Runner | null>(null);
  const finished = useRef(false);
  const [tick, setTick] = useState<Tick>({ status: "wait", progress: 0, line: "Getting the camera ready…" });
  const [hands, setHands] = useState<{ x: number; y: number }[][]>([]);
  const [drawing, setDrawing] = useState<{ strokes: number[][]; cursor: { x: number; y: number; mode: string } | null } | null>(null);
  const [err, setErr] = useState("");
  const { step } = props;

  // The preview and the vision loop with what this section needs.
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
      const seed = step.id.split("").reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) + props.samples.length;
      const r = await makeRunner(step.kind, (step.data ?? {}) as Record<string, unknown>, seed);
      if (!alive || !r) return;
      runner.current = r;
      const [loop, cam, { tune }] = await Promise.all([import("../../../lib/camera/loop"), import("../../../lib/camera/camEvents"), import("../../../lib/companion/tune")]);
      unCam = cam.onCam((e) => runner.current?.event?.(e.kind, e.id, performance.now()));
      unLive = loop.onLive((l: Live) => {
        if (!alive || finished.current || !runner.current) return;
        const now = performance.now();
        const t = runner.current.frame({ hands: l.hands, scores: l.scores as Record<string, number> | null, head: l.head, scene: l.scene, gesture: l.gesture, body: l.body }, now);
        if (now - lastUi > 80 || t.status === "done") {
          lastUi = now;
          setTick(t);
          setHands(l.hands.slice(0, 2).map((h) => h.map((p) => ({ x: 1 - p.x, y: p.y }))));
          if (runner.current instanceof DrawRunner) setDrawing({ ...runner.current.view });
        }
        if (t.status === "done") {
          finished.current = true;
          if (t.sample !== undefined) props.onSample(t.sample, t.ok);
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
  return (
    <div className="calcam">
      <div className="calcam-stage">
        <video ref={video} muted playsInline className="calcam-video" aria-label="Your camera" />
        <svg className="calcam-over" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
          {hands.map((h, i) => (
            <g key={i}>
              {BONES.map(([a, b]) => (h[a] && h[b] ? <line key={`${a}-${b}`} x1={h[a].x} y1={h[a].y} x2={h[b].x} y2={h[b].y} /> : null))}
            </g>
          ))}
          {drawing?.strokes.map((s, i) => (
            <polyline key={`s${i}`} className="calcam-ink" points={s.reduce<string[]>((a, v, j) => (j % 2 ? a : [...a, `${v},${s[j + 1]}`]), []).join(" ")} />
          ))}
          {drawing?.cursor && <circle className={`calcam-tip ${drawing.cursor.mode}`} cx={drawing.cursor.x} cy={drawing.cursor.y} r={0.012} />}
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
