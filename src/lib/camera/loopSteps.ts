// Camera Parts 2 and 3: what the vision loop does with each model's answer for one picture: the face landmarker's
// blend shapes and points become expressions, head moves and blinks; the hands become signs and finger counts; the
// body becomes pose moves. Everything noticed goes out as camera events (camEvents.ts). Part 4: signs and counts are
// voted over several pictures (signs.ts), and what the auto-improver learned from your corrections applies here:
// a raised bar per expression ("no, I'm not sad") and stricter pose moves.
import { emitCam } from "./camEvents";
import { boxOf, covering, FaceTracker, need, readFace, type Expr, type Scores } from "./face";
import { faceOffsets, noteFace, poseStrictness } from "./track/learn";
import { headFrom, type Head } from "./headMoves";
import { PoseTracker, type PoseP } from "./pose";
import { CountTracker, handSign, playerOf, SignTracker, twoHandSign, type Sign } from "./signs";
import type { P3 } from "./gestures";

type Box = { x: number; y: number; w: number; h: number };

export class Steps {
  face: FaceTracker;
  /** One blink counter per player for a two-person staring contest. */
  pair: [FaceTracker, FaceTracker];
  sign = new SignTracker(300);
  count = new CountTracker(500);
  body = new PoseTracker();
  private lastBox: Box | null = null;
  private heart = false;
  private lastCount: number | null = null;
  private poseSeen = new Map<string, number>();

  constructor(sensitivity: number) {
    this.face = new FaceTracker(sensitivity);
    this.pair = [new FaceTracker(sensitivity), new FaceTracker(sensitivity)];
  }

  /** Expression sensitivity and (calibration limits fix 6) the head moves' own. */
  setSensitivity(s: number, head: number | null = null) {
    this.face.sensitivity = s;
    this.face.headSensitivity = head;
  }

  /** Part 4: how long signs and finger counts are voted over (settings and Tune everything). */
  setHolds(signMs: number, countMs: number) {
    this.sign.setHold(signMs);
    this.count.setHold(countMs);
  }

  /** The face landmarker's answer. Returns what the Live view shows. */
  face1(r: { faceLandmarks?: P3[][]; faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[] }, hands: P3[][], now: number) {
    const marks = r.faceLandmarks ?? [];
    const boxes = marks.map((m) => boxOf(m));
    let main = -1;
    boxes.forEach((b, i) => {
      if (b && (main < 0 || b.w * b.h > (boxes[main]?.w ?? 0) * (boxes[main]?.h ?? 0))) main = i;
    });
    const raw: Scores | null = main >= 0 ? readFace(r.faceBlendshapes?.[main]?.categories) : null;
    // What you corrected raises (or lowers) that expression's bar.
    const off = faceOffsets();
    const scores: Scores | null = raw ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, off[k] ? Math.max(0, Math.min(1, v - off[k])) : v])) : null;
    noteFace(raw, (e) => need(e as Expr, this.face.sensitivity));
    const head: Head | null = main >= 0 ? headFrom(marks[main]) : null;
    if (main >= 0) this.lastBox = boxes[main];
    const covered = main < 0 && covering(this.lastBox, hands);
    const out = this.face.update({ scores, head, covered }, now);
    for (const f of out.fired) emitCam({ kind: "expr", id: f.e, level: f.level, at: now });
    for (const m of out.head) emitCam({ kind: "head", id: m, at: now });
    if (out.blink) emitCam({ kind: "blink", id: "blink", at: now });
    if (out.wink) emitCam({ kind: "wink", id: "wink", at: now });
    if (out.unsure) emitCam({ kind: "unsure", id: out.unsure, at: now });
    // Two people in view: each one's blinks (player 1 is on the picture's right, like the hands).
    if (marks.length >= 2) {
      marks.slice(0, 2).forEach((_m, i) => {
        const b = boxes[i];
        const p: 1 | 2 = b && b.x + b.w / 2 >= 0.5 ? 1 : 2;
        const o = this.pair[p - 1].update({ scores: readFace(r.faceBlendshapes?.[i]?.categories), head: null, covered: false }, now);
        if (o.blink) emitCam({ kind: "blink", id: "blink", player: p, at: now });
      });
    }
    return { scores, head, top: out.top as Expr | null, box: main >= 0 ? boxes[main] : null, covered, faces: marks.length, blinks: this.face.blinks, winks: this.face.winks, away: this.face.head.away };
  }

  /** The hands (biggest first). Returns each hand's sign and the steady finger count. */
  hands(hands: P3[][], now: number): { signs: Sign[]; count: number | null; fired: Sign | null } {
    const main = hands[0] ?? null;
    const s = this.sign.update(main, now);
    if (s && main) emitCam({ kind: "sign", id: s, player: hands.length > 1 ? playerOf(main) : undefined, at: now });
    const heart = twoHandSign(hands[0] ?? null, hands[1] ?? null) === "heart";
    if (heart && !this.heart) emitCam({ kind: "sign", id: "heart", at: now });
    this.heart = heart;
    const count = this.count.update(hands, now);
    if (count !== null && count !== this.lastCount) emitCam({ kind: "count", id: String(count), level: count, at: now });
    this.lastCount = count;
    return { signs: hands.map(handSign), count, fired: s };
  }

  /** The body. A move you said wasn't happening needs to show twice in 4 s (strict 1) or only counts in games (2). */
  pose(marks: PoseP[] | null, now: number, game = false) {
    const strict = poseStrictness();
    for (const m of this.body.update(marks, now)) {
      const st = strict[m] ?? 0;
      if (st >= 2 && !game) continue;
      if (st === 1 && !game) {
        const seen = this.poseSeen.get(m) ?? -Infinity;
        this.poseSeen.set(m, now);
        if (now - seen > 4000) continue;
      }
      emitCam({ kind: "pose", id: m, at: now });
    }
  }
}
