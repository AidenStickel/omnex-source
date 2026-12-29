// Camera Part 4: hard cases for the AI helper, the pure parts: which hand readings count as hard, the question the
// local vision model is asked, its answer back as a sign, and which saved frames must go (labeled ones at once
// unless storage keeps frames for 7 days; everything after 7 days). Pure: tests/ui/cameraLearn.test.mjs.
import type { Keep } from "./trackSettings.ts";

export const HARD_QUESTION =
  "Look only at the hand in this picture. Which hand sign is it? Answer with exactly one of: fist, open hand, peace, three fingers, rock on, pointing, OK, pinch, thumbs up, thumbs down, none.";

const WORDS: [RegExp, string][] = [
  [/thumbs?[ -]?up/, "thumbsUp"],
  [/thumbs?[ -]?down/, "thumbsDown"],
  [/rock[ -]?on|horns/, "rockOn"],
  [/open hand|open palm|palm|paper|high five/, "palm"],
  [/peace|victory|\bv\b|scissors/, "peace"],
  [/three/, "three"],
  [/point/, "point"],
  [/\bok\b|okay/, "ok"],
  [/pinch/, "pinch"],
  [/fist|rock/, "fist"],
];

/** The model's answer as a sign, or null ("none", unclear, or more than one sign named). */
export function signFromAnswer(text: string): string | null {
  const t = text.toLowerCase();
  if (/\bnone\b|not sure|can'?t tell|no hand/.test(t)) return null;
  const hits = new Set<string>();
  let rest = t;
  for (const [re, s] of WORDS) {
    if (re.test(rest)) {
      hits.add(s);
      rest = rest.replace(re, " ");
    }
  }
  return hits.size === 1 ? [...hits][0] : null;
}

/** Fingers a sign shows, when it shows a count clearly. */
export const COUNT_OF: Record<string, number> = { fist: 0, point: 1, peace: 2, three: 3, palm: 5 };

/** A reading is hard when two signs nearly tie and the hand is clearly there (not filled in, not moving fast). */
export const isHard = (r: { margin: number; conf: number }, margin: number, predicted: boolean) => !predicted && r.conf > 0 && r.margin < margin;

export interface FrameMeta {
  id: string;
  t: number;
  labeled: boolean;
}
/** Frames to delete now: labeled ones unless kept 7 days, and anything older than 7 days. */
export function framesToDrop(list: FrameMeta[], now: number, keep: Keep): string[] {
  const week = 7 * 86400_000;
  return list.filter((f) => now - f.t > week || (f.labeled && keep === "points")).map((f) => f.id);
}

/** Calibration limits fix 10: a kept calibration picture's label as a sign and / or a count ("peace", "3"; "custom"
 *  and faces are not hand examples). */
export function cropLabel(label: string): { sign: string | null; count: number | null } | null {
  if (/^(10|[0-9])$/.test(label)) {
    const n = Number(label);
    return n <= 5 ? { sign: null, count: n } : null;
  }
  return label in SIGN_COUNT ? { sign: label, count: SIGN_COUNT[label] } : null;
}
const SIGN_COUNT: Record<string, number | null> = { palm: 5, fist: 0, point: 1, peace: 2, three: 3, thumbsUp: null, thumbsDown: null, ok: null, rockOn: null, pinch: null };

/** Calibration limits fix 9: a game answer the reader read as the confirmed one, and surely: what to learn from it
 *  (null when it isn't a clear, verified example). Counts only with one hand in view, 0–5. */
export function confirmedHand(rd: { sign: string; conf: number; count: number; countConf: number }, want: { sign?: string | null; count?: number | null }, hands: number, minConf = 0.8): { sign: string | null; count: number | null } | null {
  if (want.sign) return rd.sign === want.sign && rd.conf >= minConf ? { sign: want.sign, count: COUNT_OF[want.sign] ?? null } : null;
  const c = want.count;
  if (typeof c === "number" && c >= 0 && c <= 5 && hands === 1 && rd.count === c && rd.countConf >= minConf) return { sign: null, count: c };
  return null;
}
