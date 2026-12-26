// Camera calibration: the browser side of each chapter's apply (lib/camera/calib/apply.ts is the pure part). Learns
// through the Part 4 auto-improver as calibration examples (they count as live checks first), runs the Part 4b safe
// self-improve pass (kept only if better on held-out examples), and reads the head sensitivity and the setup
// fingerprint. Data follows the camera storage setting and the active person; nothing is synced.
import { applyMixed, type CamDeps } from "../../../lib/camera/calib/apply";
import { SECTIONS } from "../../../lib/camera/calib/steps";
import type { ApplyInput, ApplyResult, CalSection } from "../../../lib/calibrate/types";
import type { Pt } from "../../../lib/camera/track/dollarQ";

const learn = () => import("../../../lib/camera/track/learn");

/** One improve pass per Stop, however many sections ask for it (they apply one after another). */
let pending: Promise<{ decisions: import("../../../lib/camera/track/improve").Decision[] } | null> | null = null;
let pendingAt = 0;

async function deps(): Promise<CamDeps> {
  const [l, brain, pen, air, glyphs, loop, cam, scene, smart] = await Promise.all([
    learn(),
    import("../../../lib/camera/track/brain"),
    import("../../../lib/camera/track/penGate"),
    import("../../../lib/camera/games/airDraw"),
    import("../../../lib/camera/track/glyphs"),
    import("../../../lib/camera/loop"),
    import("../../camera/useCamera"),
    import("../../../lib/camera/track/seeing"),
    import("../../../lib/camera/track/smart"),
  ]);
  const ts = l.trackSettings();
  const gate = new pen.PenGate(ts.pen, l.penParams());
  return {
    learnHand: (sign, count, f) => l.learnHand(sign, count, f, "cal"),
    learnStroke: (label: string, strokes: Pt[][]) => l.learnStroke(label, strokes, null, "cal"),
    learnFace: (e, yes, v, need) => l.learnFaceValue(e, yes, v, need),
    learnPose: (m, yes) => void l.learnPose(m, yes),
    learnBody: (m, pts) => smart.addBodyExample(m, pts),
    read: (f) => {
      const r = brain.currentBrain().readFeatures(f);
      return { sign: r.sign, count: r.count };
    },
    penDown: (f) => {
      gate.reset();
      gate.p = { ...l.penParams(), downMs: 0, upMs: 0 };
      return gate.update(f, 0);
    },
    recognize: (strokes, label) => air.recognize(strokes, air.modesOf(label)[0] ?? "shapes")[0]?.name ?? null,
    sameGlyph: glyphs.sameGlyph,
    improve: () => {
      // Sections applied within a few seconds share one pass.
      if (!pending || Date.now() - pendingAt > 5000) {
        pendingAt = Date.now();
        pending = l.improveNow("calibration").catch(() => null);
      }
      return pending;
    },
    faceOffset: (e) => l.faceOffsets()[e] ?? 0,
    headSens: () => loop.loopSettings()?.plus.faceSens ?? 0.25,
    setHeadSens: (v) => cam.setCamera("faceSens", v),
    fingerprint: () => {
      const s = loop.loopSettings()?.s;
      return `${s?.deviceId || "default"}|${scene.sceneNow()?.light ?? "?"}`;
    },
  };
}

/** The apply hook for each camera section. */
export function cameraApply(): Record<string, CalSection["apply"]> {
  const out: Record<string, CalSection["apply"]> = {};
  for (const { id } of SECTIONS) {
    out[id] = async (input: ApplyInput): Promise<ApplyResult> => {
      const l = await learn();
      l.setGameContext("calibration");
      try {
        const r = await applyMixed(input, await deps());
        if (id === "hands" && Object.keys(input.fresh).length) l.markCalibrated(false);
        return r;
      } finally {
        l.setGameContext(null);
      }
    };
  }
  return out;
}
