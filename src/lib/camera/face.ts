// Camera Part 2 + 3: your expressions from the face landmarker's blend shapes (0..1 each) and head moves: smile and
// laugh (two levels), surprise, sad, angry, tired and yawn, looking away, wink, kiss, tongue out, nod, head shake,
// eyebrow raise, mouth open, talking, covering your face, eyes closed, and blink / wink counts. No face recognition
// here: nothing here knows who you are (the opt-in recognition is people/faceId.ts). Pure: tests/ui/cameraFace.test.mjs.
import { HeadTracker, sensK, type Head, type HeadMove } from "./headMoves.ts";
import { tune, type TuneKey } from "../companion/tune.ts";
import { palmCenter, type P3 } from "./gestures.ts";

export type Expr = "smile" | "laugh" | "surprise" | "sad" | "angry" | "tired" | "yawn" | "lookAway" | "wink" | "kiss" | "tongue" | "nod" | "shake" | "browRaise" | "mouthOpen" | "talking" | "cover" | "eyesClosed";
export const EXPRS: Expr[] = ["smile", "laugh", "surprise", "sad", "angry", "tired", "yawn", "lookAway", "wink", "kiss", "tongue", "nod", "shake", "browRaise", "mouthOpen", "talking", "cover", "eyesClosed"];
export const EXPR_LABEL: Record<Expr, string> = {
  smile: "Smile", laugh: "Laugh", surprise: "Surprise", sad: "Sad / frown", angry: "Angry / annoyed", tired: "Tired", yawn: "Yawn",
  lookAway: "Looking away", wink: "Wink", kiss: "Kiss", tongue: "Tongue out", nod: "Nod (yes)", shake: "Head shake (no)",
  browRaise: "Eyebrows raised", mouthOpen: "Mouth open", talking: "Talking", cover: "Covering your face", eyesClosed: "Eyes closed",
};

export type Scores = Record<string, number>;
type Shape = { categoryName: string; score: number };

/** The expression scores (0..1) from one picture's blend shapes; null without a face. Tongue out is a best guess:
 *  MediaPipe's face model has no tongue reading, so it looks for an open jaw with the lower lip rolled out. */
export function readFace(shapes: Shape[] | undefined | null): Scores | null {
  if (!shapes?.length) return null;
  const m = new Map(shapes.map((c) => [c.categoryName, c.score]));
  const g = (n: string) => m.get(n) ?? 0;
  const avg = (a: string, b: string) => (g(a) + g(b)) / 2;
  const c = (v: number) => Math.max(0, Math.min(1, v));
  const smile = avg("mouthSmileLeft", "mouthSmileRight");
  const jaw = g("jawOpen");
  const brows = Math.max(g("browInnerUp"), avg("browOuterUpLeft", "browOuterUpRight"));
  const wide = avg("eyeWideLeft", "eyeWideRight");
  const blinkL = g("eyeBlinkLeft");
  const blinkR = g("eyeBlinkRight");
  const frown = avg("mouthFrownLeft", "mouthFrownRight");
  const browDown = avg("browDownLeft", "browDownRight");
  const tongue = m.has("tongueOut") ? g("tongueOut") : jaw > 0.15 && jaw < 0.65 ? c(g("mouthRollLower") * 1.2 + g("mouthLowerDownLeft") * 0.2) : 0;
  return {
    smile,
    laugh: Math.min(smile, c(jaw * 1.6)),
    surprise: Math.min(brows, Math.max(c(jaw * 1.3), c(wide * 1.5))),
    browRaise: c(brows * (1 - jaw)),
    sad: smile < 0.25 ? c(frown * 1.3 + 0.3 * g("browInnerUp") * (browDown < 0.3 ? 1 : 0)) : 0,
    angry: smile < 0.3 ? c(browDown * 1.1 + 0.3 * avg("noseSneerLeft", "noseSneerRight") + 0.2 * avg("mouthPressLeft", "mouthPressRight")) : 0,
    kiss: jaw < 0.4 ? Math.max(g("mouthPucker"), g("mouthFunnel") * 0.8) : 0,
    tongue,
    mouthOpen: jaw,
    blinkL,
    blinkR,
    eyes: (blinkL + blinkR) / 2,
  };
}

/** Hands over the face (the face box grown by a fifth): covering your face, peekaboo. */
export function covering(face: { x: number; y: number; w: number; h: number } | null, hands: P3[][]): boolean {
  if (!face || !hands.length) return false;
  const pad = tune("cam.coverPad");
  const gx = face.w * pad;
  const gy = face.h * pad;
  return hands.some((h) => {
    const c = palmCenter(h);
    return c.x >= face.x - gx && c.x <= face.x + face.w + gx && c.y >= face.y - gy && c.y <= face.y + face.h + gy;
  });
}

/** The face box from face mesh points. */
export function boxOf(pts: P3[] | null | undefined): { x: number; y: number; w: number; h: number } | null {
  if (!pts?.length) return null;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Score an expression needs at sensitivity 0..1 (0 = only clear faces, 1 = catch small ones; default careful). The
 *  base scores live in Tune everything (tune/camera2.ts; smile 0.55, laugh 0.5, surprise 0.45…). */
const BASE: Partial<Record<Expr, TuneKey>> = { smile: "cam.need.smile", laugh: "cam.need.laugh", surprise: "cam.need.surprise", browRaise: "cam.need.browRaise", sad: "cam.need.sad", angry: "cam.need.angry", kiss: "cam.need.kiss", tongue: "cam.need.tongue", mouthOpen: "cam.need.mouthOpen" };
const base = (e: Expr): number => {
  const k = BASE[e];
  return k ? (tune(k) as number) : 0.5;
};
export const need = (e: Expr, sensitivity: number) => base(e) * sensK(sensitivity);
/** How long an expression is held before it fires (700 ms careful → 300 ms sensitive by default). */
export const holdFor = (sensitivity: number) => {
  const slow = tune("cam.holdSlowMs");
  return Math.round(slow - (slow - tune("cam.holdFastMs")) * Math.max(0, Math.min(1, sensitivity)));
};

export interface FaceInput {
  scores: Scores | null;
  head: Head | null;
  /** Hands over where the face was. */
  covered: boolean;
}

export interface FaceOutput {
  fired: { e: Expr; level: number }[];
  head: HeadMove[];
  blink: boolean;
  wink: boolean;
  /** The strongest expression above its threshold right now (charades, copy me), or null. */
  top: Expr | null;
  /** An expression just under its threshold for 1.5 s (a cloud AI may double-check it, when allowed). */
  unsure: Expr | null;
}

const SCORED: Expr[] = ["laugh", "smile", "surprise", "browRaise", "sad", "angry", "kiss", "tongue", "mouthOpen"];

/** Turns face pictures over time into expressions. Each fires once while held (careful by default: clear and held
 *  for a moment), then waits for the face to relax. Counts blinks and winks. */
export class FaceTracker {
  head: HeadTracker;
  sensitivity: number;
  /** Calibration limits fix 6: head moves have their own sensitivity (null = the expression one, as before). */
  headSensitivity: number | null = null;
  blinks = 0;
  winks = 0;
  private since = new Map<Expr, number>();
  private latched = new Set<Expr>();
  private near = new Map<Expr, number>();
  private closed = -1;
  private oneEye = -1;
  private jaws: { t: number; v: number }[] = [];
  private lastTalk = -Infinity;
  private coverSince = -1;

  constructor(sensitivity = 0.25) {
    this.sensitivity = sensitivity;
    this.head = new HeadTracker(sensitivity);
  }

  private hold(e: Expr, on: boolean, now: number, ms: number, out: FaceOutput, level = 1) {
    if (!on) {
      this.since.delete(e);
      return;
    }
    if (!this.since.has(e)) this.since.set(e, now);
    if (!this.latched.has(e) && now - (this.since.get(e) ?? now) >= ms) {
      this.latched.add(e);
      out.fired.push({ e, level });
    }
  }

  update(inp: FaceInput, now: number): FaceOutput {
    const s = this.sensitivity;
    this.head.sensitivity = this.headSensitivity ?? s;
    const out: FaceOutput = { fired: [], head: [], blink: false, wink: false, top: null, unsure: null };
    // Covering your face: the face is hidden behind your hands for a moment.
    if (inp.covered && !inp.scores) {
      if (this.coverSince < 0) this.coverSince = now;
      this.hold("cover", now - this.coverSince >= tune("cam.coverMs"), now, 0, out);
    } else {
      this.coverSince = -1;
      this.since.delete("cover");
      this.latched.delete("cover");
    }
    out.head = this.head.update(inp.head, now);
    for (const m of out.head) if (m === "nod" || m === "shake") out.fired.push({ e: m, level: 1 });
    this.hold("lookAway", this.head.away, now, 0, out);
    if (!this.head.away) this.latched.delete("lookAway");
    const sc = inp.scores;
    if (!sc) {
      for (const e of SCORED) this.since.delete(e);
      this.jaws = [];
      return out;
    }
    const hold = holdFor(s);
    let best = 0;
    const relax = tune("cam.relaxRatio");
    const unsure = tune("cam.unsureRatio");
    for (const e of SCORED) {
      const v = sc[e] ?? 0;
      const thr = need(e, s);
      if (v < thr * relax) this.latched.delete(e);
      // A laugh is a bigger smile: it counts as level 2 and the smile stays quiet.
      const on = v >= thr && !(e === "smile" && this.latched.has("laugh")) && !(e === "mouthOpen" && (sc.laugh >= need("laugh", s) || sc.surprise >= need("surprise", s)));
      this.hold(e, on, now, e === "mouthOpen" ? hold + tune("cam.mouthOpenExtraMs") : hold, out, e === "laugh" ? 2 : 1);
      if (e === "laugh" && on) this.latched.add("smile");
      if (on && v / thr > best && e !== "mouthOpen") {
        best = v / thr;
        out.top = e;
      }
      if (v >= thr * unsure && v < thr) {
        if (!this.near.has(e)) this.near.set(e, now);
        if (now - (this.near.get(e) ?? now) >= tune("cam.unsureMs")) out.unsure = e;
      } else this.near.delete(e);
    }
    // Blinks and winks (a blink is short; closed for 1.5 s is "eyes closed").
    const both = sc.blinkL > 0.5 && sc.blinkR > 0.5;
    const one = (sc.blinkL > 0.55 && sc.blinkR < 0.3) || (sc.blinkR > 0.55 && sc.blinkL < 0.3);
    if (both) {
      if (this.closed < 0) this.closed = now;
    } else if (this.closed >= 0) {
      if (now - this.closed <= tune("cam.blinkMaxMs")) {
        this.blinks++;
        out.blink = true;
      }
      this.closed = -1;
    }
    this.hold("eyesClosed", both && now - this.closed >= tune("cam.eyesClosedMs"), now, 0, out);
    if (!both) this.latched.delete("eyesClosed");
    if (one) {
      if (this.oneEye < 0) this.oneEye = now;
    } else if (this.oneEye >= 0) {
      const held = now - this.oneEye;
      this.oneEye = -1;
      if (held >= tune("cam.winkMinMs") && held <= tune("cam.winkMaxMs") && !both) {
        this.winks++;
        out.wink = true;
        out.fired.push({ e: "wink", level: 1 });
      }
    }
    // Yawn: a wide open jaw held over a second. Tired: heavy eyes for four seconds.
    this.hold("yawn", sc.mouthOpen > tune("cam.yawnOpen") * sensK(s), now, tune("cam.yawnMs"), out);
    if (sc.mouthOpen < 0.35) this.latched.delete("yawn");
    this.hold("tired", sc.eyes > tune("cam.tiredEyesMin") && sc.eyes < tune("cam.tiredEyesMax"), now, tune("cam.tiredMs"), out);
    if (sc.eyes < 0.25) this.latched.delete("tired");
    // Talking: the jaw opens and closes a few times in 1.5 s without opening wide.
    this.jaws.push({ t: now, v: sc.mouthOpen });
    this.jaws = this.jaws.filter((x) => now - x.t <= 1500);
    let cycles = 0;
    let open = false;
    for (const j of this.jaws) {
      if (!open && j.v > 0.18) {
        open = true;
        cycles++;
      } else if (open && j.v < 0.08) open = false;
    }
    const maxJaw = Math.max(...this.jaws.map((j) => j.v));
    if (cycles >= tune("cam.talkCycles") && maxJaw < 0.6 && now - this.lastTalk >= tune("cam.talkGapMs")) {
      this.lastTalk = now;
      out.fired.push({ e: "talking", level: 1 });
    }
    return out;
  }
}
