// Made-up hands for the hands on update's tests (never anyone's real hand): track/synthHand.ts shapes, with the
// thumb pushed out where a shape needs it, placed and turned in the picture, with world points like MediaPipe's.
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";

export const ASPECT = 16 / 9;

/** Shapes by name: finger bends (index, middle, ring, pinky) and the thumb. */
export const SHAPES = {
  palm: [[0, 0, 0, 0], "wide"],
  four: [[0, 0, 0, 0], "tucked"],
  fist: [[1, 1, 1, 1], "tucked"],
  point: [[0, 1, 1, 1], "tucked"],
  L: [[0, 1, 1, 1], "wide"],
  two: [[0, 0, 1, 1], "tucked"],
  three: [[0, 0, 0, 1], "tucked"],
  rock: [[0, 1, 1, 0], "tucked"],
  shaka: [[1, 1, 1, 0], "wide"],
  relaxed: [[0.2, 0.25, 0.3, 0.3], "side"],
};

const mixP = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: (a.z ?? 0) + ((b.z ?? 0) - (a.z ?? 0)) * k });

/** A hand: `curl` (or a shape name), `thumb` ("wide" = clearly out to the side), place / size / turn. */
export function hand({ shape, curl, thumb = "side", cx = 0.5, cy = 0.5, scale = 0.15, roll = 0, yaw = 0, pitch = 0, seed = 3, noise = 0 } = {}) {
  if (shape) [curl, thumb] = SHAPES[shape];
  const wide = thumb === "wide";
  const s = synthHand({ curl, thumb: wide ? "out" : thumb, scale, aspect: ASPECT, cx, cy, roll, yaw, pitch, noise, rnd: seeded(seed) });
  const img = s.image.map((p) => ({ ...p }));
  const world = s.world.map((p) => ({ ...p }));
  if (wide) {
    // Push the thumb's joints away from the index knuckle (a thumb clearly sticking out).
    for (const arr of [img, world]) for (const i of [2, 3, 4]) arr[i] = mixP(arr[5], arr[i], 1 + (i - 1) * 0.45);
  }
  img.world = world;
  return img;
}

/** The thumb tip moved onto a fingertip (8 index, 12 middle), `k` of the way (1 = touching). */
export function touch(h, tip, k = 1) {
  const out = h.map((p) => ({ ...p }));
  const w = h.world.map((p) => ({ ...p }));
  out[4] = mixP(h[4], h[tip], k);
  w[4] = mixP(h.world[4], h.world[tip], k);
  out.world = w;
  return out;
}

/** Times of checks at `fps` from 0 to `ms`. */
export const times = (fps, ms) => Array.from({ length: Math.floor((ms * fps) / 1000) + 1 }, (_, i) => Math.round((i * 1000) / fps));
