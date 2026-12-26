// Calibration limits fix 2 (docs/tracking-guide section 9, item 2): swipes and waves are learned, not only counted.
// The wave and swipe steps record the palm's path (x, y, ms, shape, hand size); here each path is replayed through
// the real gesture reader with other swipe distances, swipe times and wave turns, and the values that catch your
// swipes and waves best with no false ones win (a swipe read during a wave is the worst mistake: it skips a song).
// Ties keep what is closest to the defaults, and nothing changes unless it reads your takes better. Your Part 6
// per-gesture sensitivity stays the base the learned values scale. Pure: tests/ui/calibLimits.test.mjs.
import { GestureTracker, NO_LEARNED, type Gesture, type GestureLearned, type HandPose } from "../gestures.ts";

export interface PathSample {
  /** The asked gesture: "wave" or "swipe". */
  id: string;
  /** Flat x, y, ms, shape code (1 palm, 2 point, 0 other), hand size per picture. */
  path: number[];
}

export const POSE_CODE: Record<string, number> = { palm: 1, point: 2 };
const POSE_OF: HandPose[] = ["other", "palm", "point"];

/** Replays one path: did the asked gesture come, and did a wrong one (a wave during a swipe, a swipe during a wave)? */
export function replayPath(s: PathSample, learned: GestureLearned, sensOf: (g: Gesture) => number): { hit: boolean; wrong: boolean } {
  const t = new GestureTracker(sensOf("swipeLeft"));
  t.sensOf = sensOf;
  t.learned = learned;
  let hit = false;
  let wrong = false;
  for (let i = 0; i + 4 < s.path.length; i += 5) {
    const [x, y, ms, code, size] = s.path.slice(i, i + 5);
    if (![x, y, ms].every(Number.isFinite)) continue;
    const g = t.feed(x, y, POSE_OF[code] ?? "other", 0, size || 0, ms);
    if (!g) continue;
    const swipe = g === "swipeLeft" || g === "swipeRight";
    if (s.id === "swipe" ? swipe : g === "wave") hit = true;
    else if (swipe || g === "wave") wrong = true;
  }
  return { hit, wrong };
}

/** Points for a set of takes with these values: +1 per caught gesture, −1 per false wave, −1.5 per false swipe. */
export function scoreLearned(samples: PathSample[], learned: GestureLearned, sensOf: (g: Gesture) => number): { score: number; hits: number } {
  let score = 0;
  let hits = 0;
  for (const s of samples) {
    const r = replayPath(s, learned, sensOf);
    if (r.hit) (hits++, score++);
    if (r.wrong) score -= s.id === "wave" ? 1.5 : 1;
  }
  return { score, hits };
}

/** The hand's typical size in these paths (0 when unknown). */
export function medianSize(samples: PathSample[]): number {
  const v: number[] = [];
  for (const s of samples) for (let i = 4; i < s.path.length; i += 5) if (s.path[i] > 0) v.push(s.path[i]);
  v.sort((a, b) => a - b);
  return v.length ? Math.round(v[Math.floor(v.length / 2)] * 1000) / 1000 : 0;
}

const SWIPE_K = [0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3];
const SWIPE_MS = [450, 600, 750];
const TURNS = [0, 2, 3];
const fromDefault = (g: GestureLearned) => Math.abs(g.swipeK - 1) + Math.abs(g.swipeMs - 450) / 300 + (g.waveTurns ? 0.5 : 0);

/** The values that read your takes best (kept only when better than what runs now). */
export function learnGestures(samples: PathSample[], current: GestureLearned, sensOf: (g: Gesture) => number): { learned: GestureLearned; changed: boolean; before: number; after: number; n: number } {
  const usable = samples.filter((s) => (s.id === "wave" || s.id === "swipe") && s.path.length >= 10);
  const n = usable.length;
  if (!n) return { learned: current, changed: false, before: 0, after: 0, n };
  const palmRef = medianSize(usable) || current.palmRef;
  const now = scoreLearned(usable, current, sensOf);
  let best = { g: current, s: now.score, hits: now.hits };
  for (const swipeK of SWIPE_K)
    for (const swipeMs of SWIPE_MS)
      for (const waveTurns of TURNS) {
        const g: GestureLearned = { swipeK, swipeMs, waveTurns, palmRef };
        const r = scoreLearned(usable, g, sensOf);
        if (r.score > best.s + 1e-9 || (Math.abs(r.score - best.s) <= 1e-9 && best.g !== current && fromDefault(g) < fromDefault(best.g))) best = { g, s: r.score, hits: r.hits };
      }
  const changed = best.g !== current;
  return { learned: changed ? best.g : current, changed, before: now.hits, after: best.hits, n };
}

/** "swipe distance 80% of normal, up to 0.6 s; waves: 2 turns" for the summary. */
export function describeLearned(g: GestureLearned): string {
  if (g === NO_LEARNED) return "default swipes and waves";
  const parts = [`swipe distance ${Math.round(g.swipeK * 100)}% of normal`, `swipes up to ${(g.swipeMs / 1000).toFixed(2).replace(/0$/, "")} s`];
  if (g.waveTurns) parts.push(`waves need ${g.waveTurns} turns`);
  return parts.join(", ");
}
