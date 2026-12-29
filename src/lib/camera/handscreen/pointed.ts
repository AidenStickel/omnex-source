// Where the pointing hand points on screen, for the last few seconds (hands on screen notes it each camera frame;
// Argus brain part 2's "what's that" / "put that there" read it: src/lib/argus/brain/point.ts). Memory only.
export interface Spot {
  x: number;
  y: number;
  t: number;
}

const KEEP_MS = 8000;
const MIN_GAP_MS = 100;
const spots: Spot[] = [];

export function notePoint(x: number, y: number, t: number): void {
  const last = spots[spots.length - 1];
  if (last && t - last.t < MIN_GAP_MS) return;
  spots.push({ x, y, t });
  while (spots.length && t - spots[0].t > KEEP_MS) spots.shift();
}

export const pointHistory = (): Spot[] => spots.slice();
