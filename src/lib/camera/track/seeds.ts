// Camera Part 4: the sign and finger-count classifiers' built-in examples, made from the synthetic hand
// (synthHand.ts) at many angles, both hands, near and far: every sign the games use, shapes that are none of them
// ("other"), and every combination of raised fingers for counting. Always the same (seeded). Pure.
import { features } from "./handFeat.ts";
import { rollFor, seeded, synthHand, type HandSpec, type Thumb } from "./synthHand.ts";
import type { Ex } from "./knn.ts";

type C4 = [number, number, number, number];
const UP = 0.05;
const DN = 0.95;
const c = (s: string): C4 => s.split("").map((ch) => (ch === "1" ? UP : DN)) as C4;

/** Each sign as finger shapes (index, middle, ring, pinky; 1 = up) and thumb places. */
const SIGNS: { l: string; curl: C4; thumbs: Thumb[]; up?: number; partIndex?: number }[] = [
  { l: "fist", curl: c("0000"), thumbs: ["tucked", "side"] },
  { l: "palm", curl: c("1111"), thumbs: ["out", "side", "tucked"] },
  { l: "peace", curl: c("1100"), thumbs: ["tucked", "side"] },
  { l: "three", curl: c("1110"), thumbs: ["tucked", "side"] },
  { l: "rockOn", curl: c("1001"), thumbs: ["tucked", "out", "side"] },
  { l: "point", curl: c("1000"), thumbs: ["tucked", "side"] },
  { l: "ok", curl: [0.45, UP, UP, UP], thumbs: ["touch"] },
  { l: "pinch", curl: [0.45, DN, DN, DN], thumbs: ["touch"] },
  { l: "thumbsUp", curl: c("0000"), thumbs: ["out"], up: -Math.PI / 2 },
  { l: "thumbsDown", curl: c("0000"), thumbs: ["out"], up: Math.PI / 2 },
  // Shapes that are none of the signs, so they don't get forced into one.
  { l: "other", curl: c("0100"), thumbs: ["tucked"] },
  { l: "other", curl: c("0001"), thumbs: ["out"] },
  { l: "other", curl: c("1000"), thumbs: ["out"] },
  { l: "other", curl: c("0110"), thumbs: ["tucked"] },
  { l: "other", curl: c("1111"), thumbs: ["touch"] },
  { l: "other", curl: [0.5, 0.5, 0.5, 0.5], thumbs: ["side"] },
];

function variant(rnd: () => number, base: Omit<HandSpec, "rnd">, i: number): HandSpec {
  const r = (k: number) => (rnd() - 0.5) * 2 * k;
  return { ...base, roll: (base.roll ?? 0) + r(0.5), yaw: (base.yaw ?? 0) + r(0.7), pitch: r(0.4), scale: 0.1 + rnd() * 0.15, cx: 0.3 + rnd() * 0.4, cy: 0.35 + rnd() * 0.3, aspect: i % 3 === 0 ? 4 / 3 : 16 / 9, left: i % 2 === 1, noise: 0.015, spread: r(0.05), rnd };
}

let signCache: Ex[] | null = null;
/** Built-in sign examples (about 12 per sign shape). */
export function signSeeds(): Ex[] {
  if (signCache) return signCache;
  const rnd = seeded(20261226);
  const out: Ex[] = [];
  for (const s of SIGNS) {
    for (let i = 0; i < 12; i++) {
      const left = i % 2 === 1;
      const thumb = s.thumbs[i % s.thumbs.length];
      const curl = s.curl.map((v) => Math.min(1, Math.max(0, v + (rnd() - 0.5) * 0.2))) as C4;
      const spec = variant(rnd, { curl, thumb }, i);
      if (s.up !== undefined) {
        spec.roll = rollFor(s.up, left) + (rnd() - 0.5) * 0.6;
        spec.yaw = (rnd() - 0.5) * 2.2;
        spec.pitch = (rnd() - 0.5) * 0.4;
      } else if (s.l === "fist" || s.l === "point" || s.l === "pinch") {
        // A fist or a point is held at any angle; the thumb mostly sideways.
        spec.roll = (rnd() - 0.5) * 1.6;
      }
      const h = synthHand(spec);
      out.push({ l: s.l, f: features(h.image, h.world, spec.aspect) });
    }
  }
  signCache = out;
  return out;
}

let countCache: Ex[] | null = null;
/** Built-in finger-count examples: every combination of raised fingers (the thumb counts when it is out). */
export function countSeeds(): Ex[] {
  if (countCache) return countCache;
  const rnd = seeded(5150);
  const out: Ex[] = [];
  for (let m = 0; m < 32; m++) {
    const thumbOut = (m & 16) !== 0;
    const fingers = [m & 1, m & 2, m & 4, m & 8].map((b) => (b ? UP : DN)) as C4;
    const n = [m & 1, m & 2, m & 4, m & 8].filter(Boolean).length + (thumbOut ? 1 : 0);
    for (let i = 0; i < 5; i++) {
      const curl = fingers.map((v) => Math.min(1, Math.max(0, v + (rnd() - 0.5) * 0.2))) as C4;
      const thumb: Thumb = thumbOut ? "out" : i % 2 ? "side" : "tucked";
      const spec = variant(rnd, { curl, thumb }, i);
      const h = synthHand(spec);
      out.push({ l: String(n), f: features(h.image, h.world, spec.aspect) });
    }
  }
  countCache = out;
  return out;
}
