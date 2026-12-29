// Hands on screen: how fast it really runs, measured while it's on (pure but for the storage passed in;
// tests/ui/handsMeter.test.mjs). Per check: how old the camera picture was when the check began, the tracking
// (hand model and the rest of the check), the engine, and handing the drawing to the overlay. Camera pictures no
// check looked at count as dropped. After a session a short summary stays on this computer (localStorage, never
// synced): numbers and the chip's name only, no pictures and no hand points.

export interface Check {
  /** performance.now() when the check reached hands on screen. */
  at: number;
  trackMs: number;
  engineMs: number;
}

export interface Summary {
  /** When the session ended (ms since 1970). */
  end: number;
  secs: number;
  checks: number;
  /** Checks a second over the session. */
  perSec: number;
  /** Averages, ms. null: the browser didn't say. */
  cameraMs: number | null;
  trackMs: number;
  engineMs: number;
  drawMs: number | null;
  /** 19 checks in 20 had tracking at or under this, ms. */
  trackP95: number;
  /** Camera pictures no check looked at (null: camera frames not reported). */
  dropped: number | null;
  frames: number | null;
  chip: "GPU" | "CPU" | "both";
}

export const SESSIONS_KEY = "omnex.camera.handScreen.sessions";
export const SESSIONS_KEPT = 20;

const r1 = (v: number) => Math.round(v * 10) / 10;

class Avg {
  sum = 0;
  n = 0;
  add(v: number) {
    if (!Number.isFinite(v) || v < 0) return;
    this.sum += v;
    this.n++;
  }
  get value(): number | null {
    return this.n ? r1(this.sum / this.n) : null;
  }
}

export class Meter {
  private start: number;
  private last: number;
  private checks = 0;
  private cam = new Avg();
  private track = new Avg();
  private engine = new Avg();
  private draw = new Avg();
  /** Tracking times, 1 ms buckets up to 500. */
  private hist = new Uint32Array(501);
  private recent: number[] = [];
  private frames: { t: number }[] = [];
  /** When each camera picture of the last two seconds was taken (the camera's real rate). */
  private camTimes: number[] = [];
  private first = -1;
  private presented = -1;
  private gpu = false;
  private cpu = false;

  constructor(now: number) {
    this.start = now;
    this.last = now;
  }

  /** A camera picture arrived: when it was taken (performance.now clock) and the camera's running count. */
  cameraFrame(takenAt: number, presented: number) {
    if (this.first < 0) this.first = presented;
    this.presented = presented;
    this.frames.push({ t: takenAt });
    if (this.frames.length > 12) this.frames.shift();
    this.camTimes.push(takenAt);
    while (this.camTimes.length > 2 && takenAt - this.camTimes[0] > 2000) this.camTimes.shift();
  }

  check(c: Check, gpu: boolean) {
    this.checks++;
    this.last = c.at;
    if (gpu) this.gpu = true;
    else this.cpu = true;
    this.track.add(c.trackMs);
    this.engine.add(c.engineMs);
    this.hist[Math.max(0, Math.min(500, Math.round(c.trackMs)))]++;
    const began = c.at - c.trackMs;
    // The newest picture taken before the check began is the one it looked at.
    for (let i = this.frames.length - 1; i >= 0; i--)
      if (this.frames[i].t <= began) {
        this.cam.add(began - this.frames[i].t);
        break;
      }
    this.recent.push(c.at);
    while (this.recent.length && c.at - this.recent[0] > 2000) this.recent.shift();
  }

  /** One drawing handed to the overlay took this long. */
  drawn(ms: number) {
    this.draw.add(ms);
  }

  /** Checks a second over the last two seconds. */
  perSecNow(): number {
    const n = this.recent.length;
    return n < 2 ? 0 : r1(((n - 1) * 1000) / Math.max(1, this.recent[n - 1] - this.recent[0]));
  }

  /** Pictures the camera delivered a second over the last two seconds (0 = not known: the browser doesn't say). */
  camFpsNow(): number {
    const n = this.camTimes.length;
    return n < 5 ? 0 : r1(((n - 1) * 1000) / Math.max(1, this.camTimes[n - 1] - this.camTimes[0]));
  }

  private p95(): number {
    let seen = 0;
    for (let ms = 0; ms <= 500; ms++) if ((seen += this.hist[ms]) >= this.checks * 0.95) return ms;
    return 500;
  }

  summary(end: number): Summary {
    const secs = Math.max(0, (this.last - this.start) / 1000);
    const frames = this.first < 0 || this.presented <= this.first ? null : this.presented - this.first + 1;
    return {
      end,
      secs: r1(secs),
      checks: this.checks,
      perSec: secs > 0 ? r1(this.checks / secs) : 0,
      cameraMs: this.cam.value,
      trackMs: this.track.value ?? 0,
      engineMs: this.engine.value ?? 0,
      drawMs: this.draw.value,
      trackP95: this.checks ? this.p95() : 0,
      dropped: frames === null ? null : Math.max(0, frames - this.checks),
      frames,
      chip: this.gpu && this.cpu ? "both" : this.gpu ? "GPU" : "CPU",
    };
  }
}

/** One line for the meter and the Camera page. */
export function meterText(s: Summary, perSec = s.perSec): string {
  const ms = (v: number | null) => (v === null ? "?" : `${Math.round(v)}`);
  const drop = s.dropped === null ? "dropped ?" : `dropped ${s.dropped} of ${s.frames}`;
  return `${perSec} checks/s · camera ${ms(s.cameraMs)} · tracking ${ms(s.trackMs)} · engine ${ms(s.engineMs)} · draw ${ms(s.drawMs)} ms · ${drop} · ${s.chip === "both" ? "GPU and CPU" : s.chip}`;
}

type Store = Pick<Storage, "getItem" | "setItem">;
const local = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

export function loadSessions(store: Store | null = local()): Summary[] {
  try {
    const a = JSON.parse(store?.getItem(SESSIONS_KEY) ?? "[]");
    return Array.isArray(a) ? a.filter((s) => s && typeof s.checks === "number") : [];
  } catch {
    return [];
  }
}

/** Keeps the newest sessions; one under 2 s or without checks isn't worth keeping. */
export function saveSession(s: Summary, store: Store | null = local()) {
  if (s.secs < 2 || !s.checks) return;
  try {
    store?.setItem(SESSIONS_KEY, JSON.stringify([...loadSessions(store), s].slice(-SESSIONS_KEPT)));
  } catch {
    /* storage full or blocked: the meter still works */
  }
}
