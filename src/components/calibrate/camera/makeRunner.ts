// Camera calibration: the runner for a step, by its kind. Hand items get the adaptive per-item target (a self-test
// of each hold against the learned examples plus everything this session captured), the outline guide when the step
// asks for a place, and drills that skip pairs the reader already tells apart. Faces and drawings retry up to three
// times; the blind tests read with what runs now and learn nothing.
import type { CalStep } from "../../../lib/calibrate/types";
import type { Runner } from "../../../lib/camera/calib/runners";
import type { Judge } from "../../../lib/camera/calib/runners2";
import type { Target } from "../../../lib/camera/calib/outline";
import { DrawDrill, DrawItem, DrawVerify } from "./drawRunner";
import { sessionExamples } from "./session";

/** Reads shape numbers with the learned examples plus extras (cached while the extras don't change). */
async function makeJudge(): Promise<Judge> {
  const [learn, brain] = await Promise.all([import("../../../lib/camera/track/learn"), import("../../../lib/camera/track/brain")]);
  const p = learn.profile();
  let cache: { n: number; last: number[] | null; b: InstanceType<typeof brain.Brain> } | null = null;
  return (f, extra) => {
    const last = extra.length ? extra[extra.length - 1].f : null;
    if (!cache || cache.n !== extra.length || cache.last !== last) {
      // Examples shared from another setup count like the built-ins (calibration limits fix 5).
      const signs = [...p.signs.filter((e) => e.l !== "other").map((e) => ({ l: e.l, f: e.f, u: !e.x })), ...extra.filter((e) => !e.l.startsWith("#") && e.l !== "custom").map((e) => ({ l: e.l, f: e.f }))];
      const counts = [...p.counts.map((e) => ({ l: e.l, f: e.f, u: !e.x })), ...extra.filter((e) => e.count !== null && e.count >= 0 && e.count <= 5).map((e) => ({ l: String(e.count), f: e.f }))];
      cache = { n: extra.length, last, b: new brain.Brain({ signs, counts }, learn.brainParams()) };
    }
    const r = cache.b.readFeatures(f);
    return { sign: r.sign, count: r.count };
  };
}

export async function makeRunner(step: CalStep, seed: number): Promise<Runner | null> {
  const [r, r2, { tune }, learn, steps, signs, face, loop, botKit, talk, airPen, pen, feat] = await Promise.all([
    import("../../../lib/camera/calib/runners"),
    import("../../../lib/camera/calib/runners2"),
    import("../../../lib/companion/tune"),
    import("../../../lib/camera/track/learn"),
    import("../../../lib/camera/calib/steps"),
    import("../../../lib/camera/signs"),
    import("../../../lib/camera/face"),
    import("../../../lib/camera/loop"),
    import("../../../lib/camera/botKit"),
    import("../../../lib/companion/talk"),
    import("../../../lib/camera/games/airPen"),
    import("../../../lib/camera/track/penGate"),
    import("../../../lib/camera/track/handFeat"),
  ]);
  // Calibration limits fix 14: the picture's shape (the vision loop sets it from the video).
  const aspect = feat.aspectNow();
  const data = (step.data ?? {}) as Record<string, unknown>;
  const o = { holdMs: tune("calib.signMs"), waitMs: tune("calib.waitS") * 1000, samples: tune("calib.samples"), read: (h: Parameters<typeof signs.readHand>[0]) => signs.readHand(h) };
  const sens = loop.loopSettings()?.plus.faceSens ?? 0.25;
  const need = (e: string) => face.need(e as Parameters<typeof face.need>[0], sens);
  const off = learn.faceOffsets();
  const say = (text: string) => void botKit.botLine(text, talk.chatterAloud() ? "voice" : "bubble");
  const adapt = async () => ({ ...o, target: 0.95, maxHolds: 5, judge: await makeJudge(), prior: sessionExamples(), aspect });
  switch (step.kind) {
    case "scene": return new r.SceneRunner(6000);
    case "sign": return new r2.AdaptiveRunner({ sign: (data.sign as string | null) ?? null, count: (data.count as number | null) ?? null }, (data.target as Target | undefined) ?? null, await adapt());
    case "custom": {
      // Teach a new gesture: it must read as itself and not as a built-in sign.
      const [{ CustomReader }, seeds] = await Promise.all([import("../../../lib/camera/track/custom"), import("../../../lib/camera/track/seeds")]);
      const judge: Judge = (f, extra) => {
        const mine = extra.filter((e) => e.l === "custom");
        const cr = new CustomReader(mine.length ? [{ id: "new", name: "", cmd: "", ex: mine.map((e) => e.f), t: 0 }] : [], seeds.signSeeds());
        return { sign: cr.read(f) ? "custom" : "other", count: 0 };
      };
      return new r2.AdaptiveRunner({ sign: "custom", count: null }, (data.target as Target | undefined) ?? null, { ...o, target: 0.9, maxHolds: 4, judge, prior: sessionExamples().filter((e) => e.l === "custom"), aspect });
    }
    case "count2": return new r.Count2Runner(Number(data.n), o);
    case "drill": {
      const a = data.a as { sign: string | null; count: number | null };
      const b = data.b as { sign: string | null; count: number | null };
      const ad = await adapt();
      const lab = (w: typeof a) => w.sign ?? `#${w.count}`;
      const p = learn.profile();
      const exOf = (w: typeof a) => [...(w.sign ? p.signs.filter((e) => e.l === w.sign) : p.counts.filter((e) => e.l === String(w.count))).map((e) => ({ l: lab(w), f: e.f, count: w.count })), ...sessionExamples().filter((e) => e.l === lab(w))];
      return new r2.DrillRunner(a, b, 2, ad, r2.pairSolid(ad.judge, exOf(a).slice(-12), exOf(b).slice(-12)));
    }
    case "pen": return new r.PenRunner(learn.trackSettings().pen, o);
    case "trace": {
      const mode = learn.trackSettings().pen;
      const gate = new pen.PenGate(mode, learn.penParams());
      return new r2.TraceRunner(r2.TRACE_PATH, (f, now) => gate.update(f, now), (h) => airPen.tipOf(h, mode), mode, 20000, aspect);
    }
    case "draw": return new DrawItem(String(data.l));
    case "drawDrill": return new DrawDrill(String(data.a), String(data.b));
    // Fix 2: the palm's path is recorded with the shape the everyday gestures read (an open palm must point up).
    case "gesture": return new r.GestureRunner(String(data.gesture), 8000, (h) => {
      const sg = signs.handSign(h);
      return sg === "palm" ? (h[12].y < h[0].y ? "palm" : "other") : sg;
    });
    case "face": {
      const make = () => new r.FaceRunner(String(data.expr), need, (e, v) => Math.min(1, v + (off[e] ?? 0)), o);
      return data.strength === "slight" || data.expr === "neutral" ? make() : new r2.Retry(make, 3);
    }
    case "head": return new r.HeadRunner(String(data.move), 8000);
    case "pose": return new r.PoseRunner((data.move as string | null) ?? null, data.move === "away" ? 20000 : data.move ? 12000 : 6000, data.game === true);
    case "game": return new r.GameRunner(steps.gameTargets(String(data.game), Number(data.rounds) || 3, seed), { ...o, holdMs: 1500, settleMs: 1300 }, say);
    case "verify": return new r2.VerifyRunner(r2.verifyItems(Number(data.n) || 6, seed, data.faces === true), o.read, need, say);
    case "verifyDraw": return new DrawVerify(steps.verifyLetters(Number(data.n) || 3, seed), say);
  }
  return null;
}
