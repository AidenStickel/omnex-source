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
  const [l, brain, pen, air, glyphs, loop, cam, scene, smart, check, gest, cfg, bodyMod, bt, { tune }, { api }, settings] = await Promise.all([
    learn(),
    import("../../../lib/camera/track/brain"),
    import("../../../lib/camera/track/penGate"),
    import("../../../lib/camera/games/airDraw"),
    import("../../../lib/camera/track/glyphs"),
    import("../../../lib/camera/loop"),
    import("../../camera/useCamera"),
    import("../../../lib/camera/track/seeing"),
    import("../../../lib/camera/track/smart"),
    import("../../../lib/camera/track/labelCheck"),
    import("../../../lib/camera/gestures"),
    import("../../../lib/camera/gestureCfg"),
    import("../../../lib/camera/games/body"),
    import("../../../lib/camera/track/bodyTune"),
    import("../../../lib/companion/tune"),
    import("../../../lib/api"),
    import("../../../lib/camera/settings"),
  ]);
  const ts = l.trackSettings();
  // Fix 4: holds are checked against your examples from before this calibration's apply.
  const before = l.profile();
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const bodyDef = { punchSpeed: tune("game.box.speed"), dodgeShift: tune("game.box.dodgeShift"), freezeMax: tune("game.dance.freezeMax") };
  const gate = new pen.PenGate(ts.pen, l.penParams());
  return {
    learnHand: (sign, count, f, tag) => l.learnHand(sign, count, f, "cal", tag),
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
    // Fix 6: Chapter 11 tunes the head-move sensitivity only.
    headSens: () => loop.loopSettings()?.plus.headSens ?? 0.25,
    setHeadSens: (v) => cam.setCamera("headSens", v),
    fingerprint: () => {
      const s = loop.loopSettings()?.s;
      return `${s?.deviceId || "default"}|${scene.sceneNow()?.light ?? "?"}`;
    },
    fits: tune("calib.checkHolds") ? (f, sign, count) => check.fitsHold(f, sign, count, before.signs.filter((e) => e.l !== "other"), before.counts) : undefined,
    // Fix 2: swipes and waves (stored in the camera settings; the vision loop picks them up).
    gestureLearned: () => gest.decodeLearned(raw[settings.cameraKey("gestureLearn")]),
    setGestureLearned: (g) => cam.setCamera("gestureLearn", JSON.stringify(g)),
    gestureSens: (g) => {
      const ls = loop.loopSettings();
      return ls ? cfg.gestureSens(ls.g, g, ls.s.sensitivity) : 0.3;
    },
    // Fix 12: punch, dodge and freeze thresholds (never stricter than the game settings).
    bodyNow: () => ({ def: bodyDef, now: bodyMod.ownThresholds(bodyDef, bt.bodyTune(), tune("game.body.useLearned")) }),
    setBodyTune: (t) => bt.setBodyTune(t),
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
