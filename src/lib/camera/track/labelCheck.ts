// Calibration limits fix 4 (docs/tracking-guide section 9, item 4): before a calibration hold is learned as the sign
// it asked for, each picture is checked against your own examples: a picture nearer to another label's examples than
// to its own is held back (a wrong sign or a half-seen hand). With too few of your own examples of that label it
// can't be judged (null), and the caller decides. Also the condition tag of a calibration step (fix 1). Pure:
// tests/ui/calibLimits.test.mjs.
import { DEFAULT_KNN, weightsOf } from "./knn.ts";

const W = weightsOf(DEFAULT_KNN);
const WSUM = W.reduce((a, b) => a + b, 0) || 1;

/** The nearest match's distance (the same weights as the hand reader). */
export function featDist(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length, W.length); i++) {
    const d = a[i] - b[i];
    s += W[i] * d * d;
  }
  return Math.sqrt(s / WSUM);
}

/** Does `f` fit `label` among `examples`? true / false, or null with fewer than `min` examples of the label. */
export function fitsLabel(f: number[], label: string, examples: { l: string; f: number[] }[], min = 3): boolean | null {
  let own = Infinity;
  let other = Infinity;
  let n = 0;
  for (const e of examples) {
    const d = featDist(f, e.f);
    if (e.l === label) {
      n++;
      own = Math.min(own, d);
    } else other = Math.min(other, d);
  }
  if (n < min) return null;
  return own <= other;
}

/** Both checks for a hold that has a sign and / or a count: false if either clearly fails, null if neither can
 *  be judged, else true. */
export function fitsHold(f: number[], sign: string | null, count: number | null, signs: { l: string; f: number[] }[], counts: { l: string; f: number[] }[]): boolean | null {
  const a = sign ? fitsLabel(f, sign, signs) : null;
  const b = count !== null && count >= 0 && count <= 5 ? fitsLabel(f, String(count), counts) : null;
  if (a === false || b === false) return false;
  if (a === null && b === null) return null;
  return true;
}

/** Fix 1: the condition a calibration step asks for, as a short tag ("far,stand", "side", "other", "dim"). */
export function condTag(d: Record<string, unknown> | undefined | null): string | undefined {
  if (!d) return undefined;
  const t: string[] = [];
  const tg = d.target as { x?: number; y?: number; s?: number } | undefined;
  if (tg && typeof tg.s === "number") {
    if (tg.s >= 0.3) t.push("close");
    else if (tg.s <= 0.12) t.push("far");
    if (typeof tg.x === "number" && tg.x < 0.4) t.push("left");
    if (typeof tg.x === "number" && tg.x > 0.6) t.push("right");
    if (typeof tg.y === "number" && tg.y < 0.4) t.push("high");
    if (typeof tg.y === "number" && tg.y > 0.6) t.push("low");
  }
  if (d.stand === true) t.push("stand");
  if (typeof d.angle === "string" && /^[a-z]{1,8}$/.test(d.angle)) t.push(d.angle);
  if (d.other === true) t.push("other");
  if (d.light === "dim" || d.light === "bright") t.push(d.light);
  if (d.accessories === true) t.push("acc");
  const s = t.join(",").slice(0, 24).replace(/,$/, "");
  return s || undefined;
}
