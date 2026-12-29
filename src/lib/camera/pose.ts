// Camera Part 3: body and pose from the pose landmarker lite's 33 points (a separate ~5.8 MB download): lean in or
// back, stand up, walk away and come back, stretch, arms up, clap, dance or bob, and slouching (posture reminders,
// only when turned on). Pure: tests/ui/cameraPose.test.mjs. Points are 0..1 of the picture (y down).
import { swings } from "./headMoves.ts";
import type { P3 } from "./gestures.ts";
import { tune } from "../companion/tune.ts";

export type PoseMove = "leanIn" | "leanBack" | "standUp" | "away" | "back" | "stretch" | "armsUp" | "clap" | "dance" | "slouch";
export const POSE_LABEL: Record<PoseMove, string> = {
  leanIn: "Lean in", leanBack: "Lean back", standUp: "Stand up", away: "Walk away", back: "Come back", stretch: "Stretch",
  armsUp: "Arms up", clap: "Clap", dance: "Dance / bob", slouch: "Slouching",
};

export interface PoseP extends P3 {
  visibility?: number;
}

// Pose points: nose, shoulders, elbows, wrists, hips.
const NOSE = 0, LS = 11, RS = 12, LW = 15, RW = 16, LH = 23, RH = 24;
const seen = (p: PoseP | undefined) => !!p && (p.visibility ?? 1) >= 0.5;
const dist = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y);

/** Measures from one picture: shoulder width and middle, nose height above the shoulders, wrists. */
export function bodyOf(p: PoseP[] | null | undefined) {
  if (!p || p.length < 25 || !seen(p[LS]) || !seen(p[RS])) return null;
  const sw = dist(p[LS], p[RS]) || 1e-6;
  const sx = (p[LS].x + p[RS].x) / 2;
  const sy = (p[LS].y + p[RS].y) / 2;
  const nose = seen(p[NOSE]) ? p[NOSE] : null;
  const wrists = [p[LW], p[RW]].filter(seen);
  return {
    sw,
    sx,
    sy,
    neck: nose ? (sy - nose.y) / sw : null,
    noseY: nose?.y ?? null,
    wrists,
    hips: seen(p[LH]) && seen(p[RH]),
  };
}

interface Sample {
  t: number;
  sw: number;
  sx: number;
  sy: number;
  wristGap: number | null;
}

/** Turns pose pictures over time into moves. Each fires once until the body changes back. The sitting baseline
 *  (shoulder width, height, neck) is learned in the first seconds and slowly after that. */
export class PoseTracker {
  private hist: Sample[] = [];
  private base: { sw: number; sy: number; neck: number | null } | null = null;
  private lastSeen = -Infinity;
  private present = false;
  private latched = new Set<PoseMove>();
  private since = new Map<PoseMove, number>();
  private lastClap = -Infinity;
  private lastDance = -Infinity;
  private slouchSince = -1;
  /** How long slouching must last before "slouch" (ms); unset = Tune everything's (20 s by default). */
  slouchMs: number | undefined;

  constructor(slouchMs?: number) {
    this.slouchMs = slouchMs;
  }

  private hold(m: PoseMove, on: boolean, now: number, ms: number, out: PoseMove[]) {
    if (!on) {
      this.since.delete(m);
      this.latched.delete(m);
      return;
    }
    if (!this.since.has(m)) this.since.set(m, now);
    if (!this.latched.has(m) && now - (this.since.get(m) ?? now) >= ms) {
      this.latched.add(m);
      out.push(m);
    }
  }

  update(pose: PoseP[] | null, now: number): PoseMove[] {
    const out: PoseMove[] = [];
    const b = bodyOf(pose);
    if (!b) {
      if (this.present && now - this.lastSeen >= tune("cam.pose.awayMs")) {
        this.present = false;
        out.push("away");
      }
      this.hist = [];
      return out;
    }
    if (!this.present) {
      if (this.lastSeen > -Infinity) out.push("back");
      this.present = true;
    }
    this.lastSeen = now;
    const gap = b.wrists.length === 2 ? dist(b.wrists[0], b.wrists[1]) / b.sw : null;
    this.hist.push({ t: now, sw: b.sw, sx: b.sx, sy: b.sy, wristGap: gap });
    this.hist = this.hist.filter((x) => now - x.t <= 3500);
    const steadyFor = now - this.hist[0].t;
    // The baseline: learned while sitting still, slowly.
    if (!this.base) {
      if (steadyFor >= 1500) this.base = { sw: b.sw, sy: b.sy, neck: b.neck };
      return out;
    }
    const k = 0.995;
    const B = this.base;
    const leanIn = b.sw > B.sw * tune("cam.pose.leanIn");
    const leanBack = b.sw < B.sw * tune("cam.pose.leanBack");
    const leaning = leanIn || leanBack;
    const standing = b.sy < B.sy - tune("cam.pose.standUp");
    if (!leaning && !standing) {
      B.sw = B.sw * k + b.sw * (1 - k);
      B.sy = B.sy * k + b.sy * (1 - k);
    }
    const holdMs = tune("cam.pose.holdMs");
    this.hold("leanIn", leanIn, now, holdMs, out);
    this.hold("leanBack", leanBack, now, holdMs, out);
    this.hold("standUp", standing, now, holdMs, out);
    // Arms up: both wrists above the nose. Stretch: up and wide, held longer.
    const up = b.wrists.length === 2 && b.noseY !== null && b.wrists.every((w) => w.y < (b.noseY as number));
    this.hold("armsUp", up, now, tune("cam.pose.armsUpMs"), out);
    this.hold("stretch", up && gap !== null && gap > tune("cam.pose.stretchWide"), now, tune("cam.pose.stretchMs"), out);
    // Clap: the wrists meet twice within 1.5 s.
    const recent = this.hist.filter((x) => now - x.t <= 1500 && x.wristGap !== null).map((x) => x.wristGap as number);
    if (recent.length >= 4 && now - this.lastClap >= tune("cam.pose.clapGapMs")) {
      let meets = 0;
      let apart = recent[0] > 0.6;
      for (const g of recent) {
        if (apart && g < 0.3) {
          meets++;
          apart = false;
        } else if (!apart && g > 0.6) apart = true;
      }
      if (meets >= 2) {
        this.lastClap = now;
        out.push("clap");
      }
    }
    // Dance or bob: the shoulders sway or bounce steadily for 3 s.
    if (steadyFor >= tune("cam.pose.danceMs") && now - this.lastDance >= tune("cam.pose.danceGapMs")) {
      const xs = swings(this.hist.map((x) => x.sx), 0.012);
      const ys = swings(this.hist.map((x) => x.sy), 0.01);
      if ((xs.turns >= 4 && xs.range >= 0.03) || (ys.turns >= 4 && ys.range >= 0.025 && ys.range < 0.15)) {
        this.lastDance = now;
        out.push("dance");
      }
    }
    // Slouching: the head sinks toward the shoulders for a long time.
    if (B.neck !== null && b.neck !== null) {
      if (b.neck < B.neck * tune("cam.pose.slouchDrop") && !standing) {
        if (this.slouchSince < 0) this.slouchSince = now;
        if (now - this.slouchSince >= (this.slouchMs ?? tune("cam.pose.slouchMs")) && !this.latched.has("slouch")) {
          this.latched.add("slouch");
          out.push("slouch");
        }
      } else {
        this.slouchSince = -1;
        if (b.neck > B.neck * 0.9) this.latched.delete("slouch");
      }
    }
    return out;
  }
}
