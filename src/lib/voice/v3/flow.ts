// Voice control 3: the time rules that keep voice control from ever getting stuck (owner's answers 5 and 6).
// - Built-in commands are instant. The home AI gets 1 s, then the panel says "Still thinking…" (Omnex keeps
//   listening); at the hard limit it gives up and asks again instead of hanging.
// - A watchdog: whatever happens, a busy state returns to listening within its limit.
// - Newer speech supersedes an older pending understanding (each request has a number; old answers are dropped).
// Timers are injected, so tests run with a fake clock. Tests: tests/ui/voice3Flow.test.mjs.

/** 0.7 s: "Let me check." is playing before 1 s has passed (owner, 2026-12-28: always say something within 1 s). */
export const SLOW_MS = 700;
/** The home AI is dropped after this (then "Did you mean …?" or "Sorry, say that again?"). */
export const GIVE_UP_MS = 5000;
/** Hearing (speech to text) never takes longer than this. */
export const HEAR_LIMIT_MS = 6000;
/** No busy state (hearing, understanding, a step) holds the panel longer than this. */
export const WATCHDOG_MS = 15000;
/** After a reply or a question, no wake phrase is needed for this long. */
export const FOLLOW_UP_MS = 8000;

export interface Clock {
  set: (fn: () => void, ms: number) => unknown;
  clear: (h: unknown) => void;
}

export const realClock: Clock = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export type Raced<T> = { status: "done"; value: T } | { status: "error"; error: unknown } | { status: "timeout" } | { status: "superseded" };

/** Requests in order: `begin()` gives a number, `current(n)` says whether nothing newer started since. */
export class Generations {
  private n = 0;
  begin(): number {
    return ++this.n;
  }
  current(id: number): boolean {
    return id === this.n;
  }
  /** Drops whatever is pending (e.g. "stop" or newer speech). */
  cancel() {
    this.n++;
  }
}

/** Races `work` against the 1 s "still thinking" mark and the hard limit. Never rejects. */
export function withBudget<T>(work: Promise<T>, opts: { clock?: Clock; slowMs?: number; limitMs?: number; onSlow?: () => void; alive?: () => boolean }): Promise<Raced<T>> {
  const clock = opts.clock ?? realClock;
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: Raced<T>) => {
      if (done) return;
      done = true;
      clock.clear(slow);
      clock.clear(hard);
      resolve(opts.alive && !opts.alive() && r.status !== "timeout" ? { status: "superseded" } : r);
    };
    const slow = clock.set(() => {
      if (!done && (!opts.alive || opts.alive())) opts.onSlow?.();
    }, opts.slowMs ?? SLOW_MS);
    const hard = clock.set(() => finish({ status: "timeout" }), opts.limitMs ?? GIVE_UP_MS);
    work.then((value) => finish({ status: "done", value }), (error) => finish({ status: "error", error }));
  });
}

/** Guards one busy state: `arm(id)` when it starts; if `id` is still current after `ms`, `rescue()` runs. */
export class Watchdog {
  private h: unknown = null;
  private clock: Clock;
  private ms: number;
  constructor(clock: Clock = realClock, ms = WATCHDOG_MS) {
    this.clock = clock;
    this.ms = ms;
  }
  arm(isStuck: () => boolean, rescue: () => void, ms = this.ms) {
    this.disarm();
    this.h = this.clock.set(() => {
      this.h = null;
      if (isStuck()) rescue();
    }, ms);
  }
  disarm() {
    if (this.h !== null) this.clock.clear(this.h);
    this.h = null;
  }
}

/** A fake clock for tests: `tick(ms)` runs every timer that comes due, in order. */
export class FakeClock implements Clock {
  now = 0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private next = 1;
  set = (fn: () => void, ms: number) => {
    const id = this.next++;
    this.timers.push({ at: this.now + ms, fn, id });
    return id;
  };
  clear = (h: unknown) => {
    this.timers = this.timers.filter((t) => t.id !== h);
  };
  async tick(ms: number) {
    const end = this.now + ms;
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at);
      const t = this.timers[0];
      if (!t || t.at > end) break;
      this.timers.shift();
      this.now = t.at;
      t.fn();
      await Promise.resolve();
    }
    this.now = end;
    await Promise.resolve();
  }
}
