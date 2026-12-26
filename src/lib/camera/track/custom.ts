// Advanced camera calibration: "Teach a new gesture" (owner's answer 14). A custom hand shape shown about five times
// from a few distances gets a name and any command. It is read by nearest match against your examples, with the
// built-in signs as the "not it" side, so a peace sign never sets off your custom one; it has to be held for a moment
// and fires once until the hand changes (then the sign-command mapping runs its command). Pure:
// tests/ui/cameraCalib3.test.mjs.
import { Knn, DEFAULT_KNN, type Ex } from "./knn.ts";

export interface CustomGesture {
  id: string;
  name: string;
  /** What it runs (as if typed to voice control). */
  cmd: string;
  ex: number[][];
  t: number;
}

export const MAX_CUSTOM = 20;
export const customLabel = (id: string) => `custom:${id}`;

/** A short id from a name ("Spock salute" → "spock-salute"). */
export const customId = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);

export function decodeCustom(o: unknown): CustomGesture[] {
  if (!Array.isArray(o)) return [];
  return o
    .filter((g): g is CustomGesture => !!g && typeof g.id === "string" && /^[a-z0-9-]{1,24}$/.test(g.id) && typeof g.name === "string" && typeof g.cmd === "string" && Array.isArray(g.ex))
    .map((g) => ({ id: g.id, name: g.name.slice(0, 40), cmd: g.cmd.slice(0, 200), ex: g.ex.filter((f) => Array.isArray(f) && f.length === 12 && f.every((x) => typeof x === "number" && Number.isFinite(x))).slice(0, 60), t: Number(g.t) || 0 }))
    .filter((g) => g.ex.length >= 3)
    .slice(0, MAX_CUSTOM);
}

/** Adds or replaces a gesture (more examples of the same name build on the old ones). */
export function upsertCustom(list: CustomGesture[], g: CustomGesture): CustomGesture[] {
  const old = list.find((x) => x.id === g.id);
  const merged = old ? { ...g, ex: [...old.ex, ...g.ex].slice(-60) } : g;
  return [...list.filter((x) => x.id !== g.id), merged].slice(-MAX_CUSTOM);
}

/** Reads custom gestures from shape numbers: a custom label only when it is the nearest match and close. */
export class CustomReader {
  private knn: Knn | null;
  constructor(list: CustomGesture[], negatives: Ex[]) {
    const mine: Ex[] = list.flatMap((g) => g.ex.map((f) => ({ l: customLabel(g.id), f, u: true })));
    this.knn = mine.length ? new Knn([...negatives, ...mine], { ...DEFAULT_KNN, k: 5, reject: 0.25, userBoost: 2 }) : null;
  }
  read(f: number[]): string | null {
    if (!this.knn) return null;
    const r = this.knn.classify(f);
    return r.label.startsWith("custom:") && r.conf >= 0.6 ? r.label.slice(7) : null;
  }
}

/** Fires a custom gesture once it is held `holdMs`, then not again until the hand shows something else. */
export class CustomHold {
  private cur: string | null = null;
  private since = 0;
  private fired = false;
  holdMs: number;
  /** Part 6: a gesture's own hold time (its sensitivity in the gesture manager); `holdMs` otherwise. */
  holdFor: ((id: string) => number) | null = null;
  constructor(holdMs = 600) {
    this.holdMs = holdMs;
  }
  update(id: string | null, now: number): string | null {
    if (id !== this.cur) {
      this.cur = id;
      this.since = now;
      this.fired = false;
    }
    if (id && !this.fired && now - this.since >= (this.holdFor ? this.holdFor(id) : this.holdMs)) {
      this.fired = true;
      return id;
    }
    return null;
  }
}
