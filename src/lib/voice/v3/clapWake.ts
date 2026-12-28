// Clap twice to wake (owner, 2026-12-27: "clap twice to wake my Argus"). Listens to the same microphone frames as
// voice control (mic.ts micTaps) and, while voice control waits for the wake phrase, two sharp claps 0.15–0.7 s
// apart start listening, as if "Hey Argus" was heard. A clap is a sudden loud click that dies away within ~0.1 s;
// speech and music stay loud longer, so they don't count. On by default while Argus is the companion; the setting
// `device.voice.clapWake` ("1" on, "0" off) overrides. Plain code, no AI. Tests: tests/ui/clapWake.test.mjs.

export interface ClapTune {
  /** A clap's loudest 5 ms must reach this level (0–1)… */
  peak: number;
  /** …and be this many times louder than the room just before it. */
  jump: number;
  /** 40–100 ms after the onset the level must have dropped under this share of the clap's level. */
  decay: number;
  /** The second clap comes this soon after the first, ms. */
  gapMin: number;
  gapMax: number;
  /** After a double clap, nothing more for this long, ms. */
  coolMs: number;
}

/** Claps don't wake it while the welcome-home song plays (its drums can sound like claps). */
export const clapPause = { song: false };

export const CLAP_TUNE: ClapTune = { peak: 0.3, jump: 6, decay: 0.3, gapMin: 150, gapMax: 700, coolMs: 1500 };

/** Feed microphone frames; push() returns true on a double clap. */
export class ClapDetector {
  private t: ClapTune;
  private room = 0.01;
  private now = 0;
  private cand: { at: number; rms: number; after: number[] } | null = null;
  private lastClap = -1e9;
  private coolUntil = 0;
  constructor(t: ClapTune = CLAP_TUNE) {
    this.t = t;
  }

  /** `samples` at `rate` Hz; time is kept from the samples, so it works the same in tests and live. */
  push(samples: Float32Array, rate: number): boolean {
    const win = Math.max(1, Math.round(rate * 0.005));
    let fired = false;
    for (let i = 0; i + win <= samples.length; i += win) {
      let peak = 0;
      let sum = 0;
      for (let j = i; j < i + win; j++) {
        const a = Math.abs(samples[j]);
        if (a > peak) peak = a;
        sum += samples[j] * samples[j];
      }
      const rms = Math.sqrt(sum / win);
      this.now += 5;
      if (this.step(peak, rms)) fired = true;
    }
    return fired;
  }

  private step(peak: number, rms: number): boolean {
    const t = this.t;
    let fired = false;
    if (this.cand) {
      const age = this.now - this.cand.at;
      if (age > 40 && age <= 100) this.cand.after.push(rms);
      if (age > 100) {
        const mean = this.cand.after.reduce((a, b) => a + b, 0) / Math.max(1, this.cand.after.length);
        const at = this.cand.at;
        const short = mean < this.cand.rms * t.decay;
        this.cand = null;
        if (short) {
          const gap = at - this.lastClap;
          if (gap >= t.gapMin && gap <= t.gapMax && this.now >= this.coolUntil) {
            fired = true;
            this.coolUntil = this.now + t.coolMs;
            this.lastClap = -1e9;
          } else this.lastClap = at;
        }
      }
    } else if (peak >= t.peak && peak >= this.room * t.jump) {
      this.cand = { at: this.now, rms, after: [] };
    }
    // The room level follows quiet moments slowly (claps and speech barely move it).
    if (!this.cand) this.room = Math.max(0.002, this.room * 0.98 + rms * 0.02);
    return fired;
  }
}

/** Should clapping wake voice control? The owner's setting wins; unset = on while Argus is the companion. */
export function clapWakeOn(raw: Record<string, string | undefined>): boolean {
  const v = (raw["device.voice.clapWake"] ?? "").trim();
  if (v === "1") return true;
  if (v === "0") return false;
  return raw["companion.on"] !== "0" && raw["companion.character"] === "hologram";
}

interface Waker {
  ui: { phase: string };
  listen(beep?: boolean): Promise<void>;
}

/** Hooks the detector to the microphone for this voice controller (the main window). */
export async function installClapWake(ctl: Waker, raw: Record<string, string>) {
  const [{ micTaps }, { listen }, { api }] = await Promise.all([import("./mic"), import("@tauri-apps/api/event"), import("../../api")]);
  let on = clapWakeOn(raw);
  const det = new ClapDetector();
  micTaps.add((s, rate) => {
    if (!on || clapPause.song) return;
    if (det.push(s, rate) && ctl.ui.phase === "wake") void ctl.listen(true);
  });
  void listen("omnex://companion-settings", () => void api.settingsAll().then((r) => (on = clapWakeOn(r))).catch(() => {}));
}
