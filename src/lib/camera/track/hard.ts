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
