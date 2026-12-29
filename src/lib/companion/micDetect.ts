// Companion Part 1d: mic sound reactions (owner's answer: clap, laugh, whistle; local only). Simple signal rules on
// the voice microphone's blocks, nothing recorded or sent: a double clap (two sharp, broadband bursts that die away
// fast, 0.15–0.8 s apart), a whistle (one clear pitch, 500–4000 Hz, held 0.3 s or more), laughing (4+ short voiced
// "ha" bursts in a steady rhythm). Each event has a cool-down. Tests feed synthetic signals:
// tests/ui/companionInteract.test.mjs.

import { tune, tuneDefault } from "./tune.ts";

export type SoundEvent = "clap" | "laugh" | "whistle";
/** One analysis hop, ms. */
export const HOP_MS = 10;
// The cool-downs and detection thresholds are Tune everything tunables (tune/talk3.ts, "mic.*"), read when used.
const COOL_KEYS = { clap: "mic.clapCooldownMs", laugh: "mic.laughCooldownMs", whistle: "mic.whistleCooldownMs" } as const;
/** The built-in cool-downs. */
export const COOLDOWN_MS: Record<SoundEvent, number> = { clap: tuneDefault(COOL_KEYS.clap), laugh: tuneDefault(COOL_KEYS.laugh), whistle: tuneDefault(COOL_KEYS.whistle) };

interface Hop { t: number; rms: number; zcr: number }

/** RMS and zero-crossing rate (crossings per sample) of a stretch of samples. */
export function hopStats(x: Float32Array, from: number, to: number): { rms: number; zcr: number } {
  let s = 0;
  let z = 0;
  for (let i = from; i < to; i++) {
    s += x[i] * x[i];
    if (i > from && (x[i] >= 0) !== (x[i - 1] >= 0)) z++;
  }
  const n = Math.max(1, to - from);
  return { rms: Math.sqrt(s / n), zcr: z / n };
}

/** The clearest pitch 500–4000 Hz (normalized autocorrelation), or null. Returns the frequency and how clear (0–1). */
export function clearPitch(x: Float32Array, rate: number): { hz: number; clarity: number } | null {
  const lo = Math.floor(rate / 4000);
  const hi = Math.ceil(rate / 500);
  const n = x.length - hi;
  if (n < 64) return null;
  const r: number[] = [];
  let best = 0;
  for (let lag = lo; lag <= hi; lag++) {
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < n; i++) {
      xy += x[i] * x[i + lag];
      xx += x[i] * x[i];
      yy += x[i + lag] * x[i + lag];
    }
    const v = xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
    r.push(v);
    best = Math.max(best, v);
  }
  if (best <= 0) return null;
  // The first lag close to the best one (a clean tone repeats at 2×, 3× its period too).
  for (let k = 1; k < r.length - 1; k++) if (r[k] >= best * 0.95 && r[k] >= r[k - 1] && r[k] >= r[k + 1]) return { hz: rate / (lo + k), clarity: r[k] };
  return null;
}

export class SoundSense {
  private hops: Hop[] = [];
  private t = 0;
  private floor = 0.004;
  private claps: number[] = [];
  private checked = -1;
  private pitchBuf: number[] = [];
  private whistle: { since: number; hz: number; last: number } | null = null;
  private bursts: { on: number; off: number; zcr: number }[] = [];
  private burst: { on: number; z: number; n: number } | null = null;
  private fired: Record<SoundEvent, number> = { clap: -Infinity, laugh: -Infinity, whistle: -Infinity };

  /** One microphone block. Returns a sound event at most once per block. */
  feed(x: Float32Array, rate: number): SoundEvent | null {
    const hop = Math.max(1, Math.round((rate * HOP_MS) / 1000));
    let out: SoundEvent | null = null;
    for (let i = 0; i + hop <= x.length; i += hop) {
      const h = { t: this.t, ...hopStats(x, i, i + hop) };
      this.t += HOP_MS;
      this.hops.push(h);
      if (this.hops.length > 300) this.hops.shift();
      this.track(h);
      out ??= this.clap() ?? this.laugh();
    }
    // Pitch on ~1024-sample windows.
    for (let i = 0; i < x.length; i++) this.pitchBuf.push(x[i]);
    while (this.pitchBuf.length >= 1024) {
      const w = Float32Array.from(this.pitchBuf.splice(0, 1024));
      out ??= this.whistleCheck(w, rate);
    }
    return out;
  }

  private fire(e: SoundEvent): SoundEvent | null {
    if (this.t - this.fired[e] < tune(COOL_KEYS[e])) return null;
    this.fired[e] = this.t;
    return e;
  }

  /** The noise floor follows quiet stretches; bursts (for laughing) start and end around it. */
  private track(h: Hop) {
    if (h.rms < this.floor * 3) this.floor = this.floor * 0.98 + h.rms * 0.02;
    this.floor = Math.max(0.0005, Math.min(0.05, this.floor));
    const on = Math.max(0.03, this.floor * 6);
    if (!this.burst && h.rms > on) this.burst = { on: h.t, z: 0, n: 0 };
    if (this.burst) {
      this.burst.z += h.zcr;
      this.burst.n++;
      if (h.rms < on * 0.5) {
        this.bursts.push({ on: this.burst.on, off: h.t, zcr: this.burst.z / this.burst.n });
        if (this.bursts.length > 12) this.bursts.shift();
        this.burst = null;
      }
    }
  }

  /** A clap: a loud broadband hop out of quiet that dies away within ~20 ms. Two in 0.15–0.8 s = a double clap
   *  ("mic.clapMinGapMs" … "mic.clapMaxGapMs"). */
  private clap(): SoundEvent | null {
    const H = this.hops;
    const p = H.length - 3;
    if (p < 4 || H[p].t <= this.checked) return null;
    this.checked = H[p].t;
    const peak = H[p];
    const before = (H[p - 1].rms + H[p - 2].rms + H[p - 3].rms + H[p - 4].rms) / 4;
    const isClap = peak.rms > Math.max(tune("mic.clapLoudness"), this.floor * 8) && before < peak.rms / 5 && H[p + 2].rms < peak.rms * 0.35 && peak.zcr > 0.12 && H[p + 1].rms <= peak.rms;
    if (!isClap) return null;
    this.claps = this.claps.filter((t) => peak.t - t <= tune("mic.clapMaxGapMs"));
    const prev = this.claps.find((t) => peak.t - t >= tune("mic.clapMinGapMs"));
    this.claps.push(peak.t);
    if (prev === undefined) return null;
    this.claps = [];
    return this.fire("clap");
  }

  /** Laughing: 4+ voiced bursts ("mic.laughBursts"), 40–250 ms long, starting 120–400 ms apart in a steady rhythm. */
  private laugh(): SoundEvent | null {
    const b = this.bursts.filter((x) => this.t - x.on < 2200 && x.off - x.on >= 40 && x.off - x.on <= 250 && x.zcr < 0.2);
    const need = Math.max(2, Math.round(tune("mic.laughBursts")));
    if (b.length < need) return null;
    const last = b.slice(-(need + 1));
    const gaps = last.slice(1).map((x, i) => x.on - last[i].on);
    const lo = tune("mic.laughMinGapMs");
    const hi = tune("mic.laughMaxGapMs");
    if (gaps.some((g) => g < lo || g > hi)) return null;
    if (Math.max(...gaps) / Math.min(...gaps) > 1.6) return null;
    this.bursts = [];
    return this.fire("laugh");
  }

  /** A whistle: a clear pitch 500–4000 Hz, steady (within 20%), held 300 ms or more ("mic.whistleHoldMs"). */
  private whistleCheck(w: Float32Array, rate: number): SoundEvent | null {
    const { rms } = hopStats(w, 0, w.length);
    const p = rms > Math.max(tune("mic.whistleLoudness"), this.floor * 4) ? clearPitch(w, rate) : null;
    const now = this.t;
    if (!p || p.clarity < tune("mic.whistleClarity")) {
      if (this.whistle && now - this.whistle.last > 120) this.whistle = null;
      return null;
    }
    if (!this.whistle || Math.abs(p.hz - this.whistle.hz) / this.whistle.hz > 0.2) this.whistle = { since: now, hz: p.hz, last: now };
    else this.whistle = { ...this.whistle, hz: p.hz, last: now };
    if (now - this.whistle.since >= tune("mic.whistleHoldMs")) {
      this.whistle = null;
      return this.fire("whistle");
    }
    return null;
  }
}
