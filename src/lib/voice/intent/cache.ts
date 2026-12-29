// "Understand any wording": recent paraphrase → phrase results (spec 2026-12-27-understanding.md). A wording the
// model understood is kept here (in memory, 200 at most, 30 minutes), so saying it again needs no model call; each
// use is also fed to voice control's learning (learning.ts learnFromAi), and after PHRASING_AFTER uses the wording
// is a learned phrasing that resolve.ts runs at once, even after a restart. Pure. Tests: tests/ui/intentCache.test.mjs.
import { normalize } from "../text.ts";

export interface CacheHit {
  /** The built-in phrase it meant ("brighten the lights"). */
  phrase: string;
  /** How many times it was used. */
  n: number;
  at: number;
}

export class IntentCache {
  private map = new Map<string, CacheHit>();
  private readonly max: number;
  private readonly ttlMs: number;
  constructor(max = 200, ttlMs = 30 * 60_000) {
    this.max = max;
    this.ttlMs = ttlMs;
  }

  get(said: string, now = Date.now()): CacheHit | null {
    const k = normalize(said);
    const hit = this.map.get(k);
    if (!hit) return null;
    if (now - hit.at > this.ttlMs) {
      this.map.delete(k);
      return null;
    }
    return hit;
  }

  /** Remembers a wording (or counts another use of it). Returns the use count. */
  put(said: string, phrase: string, now = Date.now()): number {
    const k = normalize(said);
    if (!k) return 0;
    const old = this.map.get(k);
    const n = old && old.phrase === phrase ? old.n + 1 : 1;
    this.map.delete(k);
    this.map.set(k, { phrase, n, at: now });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
    return n;
  }

  /** "No, that's wrong": forget a wording. */
  drop(said: string) {
    this.map.delete(normalize(said));
  }

  get size() {
    return this.map.size;
  }
}
