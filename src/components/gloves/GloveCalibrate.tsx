// Settings → Gloves → Calibrate: open hand, fist, pinch each finger, spread. Each step gets a second to get ready,
// then records the glove's raw fingers; the math is src/lib/gloves/calib.ts. Save stores device.gloves.calib.<id>.
import { useEffect, useRef, useState } from "react";
import { buildCalib, STEPS, type Calib, type StepId } from "../../lib/gloves/calib";
import type { GloveFrame } from "../../lib/gloves/protocol";

export interface CalibrateProps {
  id: string;
  label: string;
  /** Subscribes to this glove's raw frames; returns the unsubscribe. */
  subscribe: (f: (frame: GloveFrame) => void) => () => void;
  onSave: (c: Calib) => Promise<void>;
  onCancel: () => void;
  onStep?: (step: number) => void;
  /** Time factor (tests run it fast). */
  speed?: number;
}

const READY_MS = 1000;

export default function GloveCalibrate(p: CalibrateProps) {
  const speed = p.speed ?? 1;
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<"ready" | "record" | "done">("ready");
  const [result, setResult] = useState<{ calib: Calib; warnings: string[] } | null>(null);
  const samples = useRef<Partial<Record<StepId, number[][]>>>({});
  const splay = useRef<number[][]>([]);
  const recording = useRef<StepId | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => p.subscribe((f) => {
    const id = recording.current;
    if (!id) return;
    (samples.current[id] ??= []).push(f.fingers);
    if (id === "spread" && f.splay) splay.current.push(f.splay);
  }), [p.subscribe]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    samples.current = {};
    splay.current = [];
    setResult(null);
    let alive = true;
    const timers: number[] = [];
    const go = (i: number) => {
      if (!alive) return;
      if (i >= STEPS.length) {
        recording.current = null;
        setPhase("done");
        setResult(buildCalib(samples.current, splay.current));
        return;
      }
      setStep(i);
      setPhase("ready");
      p.onStep?.(i);
      timers.push(window.setTimeout(() => {
        recording.current = STEPS[i].id;
        setPhase("record");
        timers.push(window.setTimeout(() => {
          recording.current = null;
          go(i + 1);
        }, STEPS[i].ms * speed));
      }, READY_MS * speed));
    };
    go(0);
    return () => {
      alive = false;
      recording.current = null;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = STEPS[step];
  return (
    <div className="card" role="dialog" aria-label="Calibrate gloves">
      <h3>Calibrate {p.label}</h3>
      {phase !== "done" ? (
        <>
          <p className="small muted">
            Step {step + 1} of {STEPS.length}: {s.label}
          </p>
          <p style={{ fontSize: "1.15em" }}>{s.say}</p>
          <p className="small muted">{phase === "ready" ? "Get ready…" : "Hold it…"}</p>
          <div className="row">
            <button className="btn btn-sm" onClick={p.onCancel}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          {result && result.warnings.length ? (
            <ul className="small">
              {result.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : (
            <p>All seven steps recorded. Every finger moved well.</p>
          )}
          <div className="row">
            <button className="btn btn-sm btn-primary" disabled={!result || result.calib.at === 0} onClick={() => result && void p.onSave(result.calib)}>
              Save calibration
            </button>
            <button className="btn btn-sm" onClick={() => setRun((r) => r + 1)}>
              Do it again
            </button>
            <button className="btn btn-sm" onClick={p.onCancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
