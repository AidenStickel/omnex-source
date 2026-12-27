// Gestures hub practice: the guided drill (owner: pick a gesture, do it 5 times, a score per try, tips like
// "closer", "slower", "more light", until it is reliable) and the confidence a practice event shows. Each try waits
// up to TRY_MS for the gesture; the right one passes (with its confidence), another one or nothing misses with a
// tip from what the camera saw (no hand, light, distance, speed). Pure: tests/ui/gestureHub.test.mjs.

export const TRY_MS = 7000;
export const DRILL_TRIES = 5;
/** Reliable after a round: at least 4 of 5 passed. */
export const PASS_NEEDED = 4;
/** Below this a pass still gets a "hold it steadier" tip. */
export const LOW_CONF = 0.6;

export interface Try {
  ok: boolean;
  /** 0..1 (0 for a miss). */
  conf: number;
  /** How long it took (ms). */
  ms: number;
  /** What it saw instead (another gesture's id). */
  saw?: string;
  tip: string;
}
export interface Drill {
  target: string;
  n: number;
  tries: Try[];
  /** When the current try began. */
  tryAt: number;
  done: boolean;
}

/** What the camera saw during a missed try (hub practice reads it from the live view). */
export interface Scene {
  /** A hand (or a face for face gestures, a body for body moves) was in view. */
  seen: boolean;
  light?: string;
  distance?: string;
  /** The hand moved fast (fingertip path per second, picture widths). */
  speed?: number;
}

export const startDrill = (target: string, now: number, n = DRILL_TRIES): Drill => ({ target, n, tries: [], tryAt: now, done: false });

const push = (d: Drill, t: Try, now: number): Drill => {
  const tries = [...d.tries, t];
  return { ...d, tries, tryAt: now, done: tries.length >= d.n };
};

/** The tip for a try that missed, from what the camera saw. */
export function missTip(sc: Scene, face = false): string {
  if (!sc.seen) return face ? "Keep your face in view of the camera." : "Keep your hand in view of the camera.";
  if (sc.light === "dark" || sc.light === "dim" || sc.light === "backlit") return "More light: a lamp in front of you helps.";
  if (sc.distance === "far") return "Come a little closer to the camera.";
  if (sc.distance === "close") return "Move back a little so all of it fits.";
  if ((sc.speed ?? 0) > 1.6) return "Slower: make the move smoothly and hold the end for a moment.";
  return "Make the shape clearer and hold it for a moment.";
}

/** The camera saw a gesture during the drill (`label` names another gesture for the tip). */
export function drillSeen(d: Drill, id: string, conf: number, now: number, label: (id: string) => string = (x) => x): Drill {
  if (d.done) return d;
  const ms = Math.max(0, now - d.tryAt);
  if (id === d.target) {
    const c = Math.max(0, Math.min(1, conf));
    return push(d, { ok: true, conf: c, ms, tip: c < LOW_CONF ? "Got it, barely: hold it steadier and a bit slower." : "Nice!" }, now);
  }
  return push(d, { ok: false, conf: 0, ms, saw: id, tip: `That looked like ${label(id)}. Try again, a bit slower and clearer.` }, now);
}

/** A try ran out of time. */
export function drillTimeout(d: Drill, now: number, sc: Scene, face = false): Drill {
  if (d.done || now - d.tryAt < TRY_MS) return d;
  return push(d, { ok: false, conf: 0, ms: now - d.tryAt, tip: missTip(sc, face) }, now);
}

/** Passed, out of how many, the average confidence of the passes, and whether it is reliable now. */
export function drillScore(d: Drill): { passed: number; total: number; avgConf: number; reliable: boolean; line: string } {
  const passed = d.tries.filter((t) => t.ok).length;
  const avg = passed ? d.tries.filter((t) => t.ok).reduce((a, t) => a + t.conf, 0) / passed : 0;
  const reliable = d.done && passed >= Math.min(PASS_NEEDED, d.n);
  const line = !d.done ? `Try ${d.tries.length + 1} of ${d.n}` : reliable ? `${passed} of ${d.n}: reliable!` : `${passed} of ${d.n}: let's go again.`;
  return { passed, total: d.tries.length, avgConf: avg, reliable, line };
}

/** The most common tip of the missed tries (what to fix first), or "". */
export function mainTip(d: Drill): string {
  const counts = new Map<string, number>();
  for (const t of d.tries) if (!t.ok || t.conf < LOW_CONF) counts.set(t.tip, (counts.get(t.tip) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** A camera event as a hub gesture id ("gesture"/"thumbsUp" → "thumbsUp", "sign"/"peace" → "sign:peace",
 *  "count"/"3" → "count:3", "expr"/"nod" → "expr:nod", "wink" → "expr:wink"), or null. */
export function eventId(kind: string, id: string): string | null {
  switch (kind) {
    case "gesture":
      return id;
    case "count":
      return /^[1-5]$/.test(id) ? `count:${id}` : null;
    case "head":
      return id === "nod" || id === "shake" ? `expr:${id}` : `head:${id}`;
    case "sign":
    case "pose":
    case "draw":
      return `${kind}:${id}`;
    case "expr":
      return `expr:${id}`;
    case "wink":
      return "expr:wink";
    default:
      return null;
  }
}

/** How sure the camera was, for the practice view: a drawing's shape score, a sign's or count's reading; for hand
 *  gestures and moves the hand reading (an estimate: they are decided by movement, not a score). */
export function practiceConf(kind: string, level: number | undefined, live: { signConf?: number; countConf?: number }): number {
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  if (kind === "draw") return clamp(level ?? 0);
  if (kind === "count") return clamp(live.countConf || 0.8);
  if (kind === "sign") return clamp(live.signConf || 0.8);
  if (kind === "expr") return clamp(level ?? 0.8);
  if (kind === "gesture") return clamp(live.signConf ? 0.5 + live.signConf / 2 : 0.8);
  return 0.8;
}
