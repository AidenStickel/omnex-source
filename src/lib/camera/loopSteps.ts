// Camera Parts 2 and 3: what the vision loop does with each model's answer for one picture: the face landmarker's
// blend shapes and points become expressions, head moves and blinks; the hands become signs and finger counts; the
// body becomes pose moves. Everything noticed goes out as camera events (camEvents.ts).
import { emitCam } from "./camEvents";
import { boxOf, covering, FaceTracker, readFace, type Expr, type Scores } from "./face";
import { headFrom, type Head } from "./headMoves";
import { PoseTracker, type PoseP } from "./pose";
import { CountTracker, playerOf, signOf, SignTracker, twoHandSign, type Sign } from "./signs";
import type { P3 } from "./gestures";

type Box = { x: number; y: number; w: number; h: number };

export class Steps {
  face: FaceTracker;
  /** One blink counter per player for a two-person staring contest. */
  pair: [FaceTracker, FaceTracker];
  /** Hold times read live from Tune everything (450 ms and 800 ms by default). */
  sign = new SignTracker();
  count = new CountTracker();
  body = new PoseTracker();
  private lastBox: Box | null = null;
  private heart = false;
  private lastCount: number | null = null;

  constructor(sensitivity: number) {
    this.face = new FaceTracker(sensitivity);
    this.pair = [new FaceTracker(sensitivity), new FaceTracker(sensitivity)];
  }

  setSensitivity(s: number) {
    this.face.sensitivity = s;
  }

  /** The face landmarker's answer. Returns what the Live view shows. */
  face1(r: { faceLandmarks?: P3[][]; faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[] }, hands: P3[][], now: number) {
    const marks = r.faceLandmarks ?? [];
    const boxes = marks.map((m) => boxOf(m));
    let main = -1;
    boxes.forEach((b, i) => {
      if (b && (main < 0 || b.w * b.h > (boxes[main]?.w ?? 0) * (boxes[main]?.h ?? 0))) main = i;
    });
    const scores: Scores | null = main >= 0 ? readFace(r.faceBlendshapes?.[main]?.categories) : null;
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
  hands(hands: P3[][], now: number): { signs: Sign[]; count: number | null } {
    const main = hands[0] ?? null;
    const s = this.sign.update(main, now);
    if (s && main) emitCam({ kind: "sign", id: s, player: hands.length > 1 ? playerOf(main) : undefined, at: now });
    const heart = twoHandSign(hands[0] ?? null, hands[1] ?? null) === "heart";
    if (heart && !this.heart) emitCam({ kind: "sign", id: "heart", at: now });
    this.heart = heart;
    const count = this.count.update(hands, now);
    if (count !== null && count !== this.lastCount) emitCam({ kind: "count", id: String(count), level: count, at: now });
    this.lastCount = count;
    return { signs: hands.map(signOf), count };
  }

  /** The body. */
  pose(marks: PoseP[] | null, now: number) {
    for (const m of this.body.update(marks, now)) emitCam({ kind: "pose", id: m, at: now });
  }
}
