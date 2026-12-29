// Clap twice to wake (owner, 2026-12-27: "clap twice to wake my Argus"). Listens to the same microphone frames as
// voice control (mic.ts micTaps) and, while voice control waits for the wake phrase, two sharp claps 0.15–0.7 s
// apart start listening, as if "Hey Argus" was heard. A clap is a sudden loud click that dies away within ~0.1 s;
// speech and music stay loud longer, so they don't count. On by default while Argus is the companion; the setting
// `device.voice.clapWake` ("1" on, "0" off) overrides. Plain code, no AI. Tests: tests/ui/clapWake.test.mjs.

export interface ClapTune {
  /** A clap's loudest 5 ms must reach this level (0–1, as voice control's microphone blocks carry it)… */
  peak: number;
  /** …and be this many times louder than the room just before it. */
  jump: number;
  /** 40–100 ms after the onset the level must have dropped under this share of the clap's level. */
  decay: number;
  /** The second clap comes this soon after the first, ms. */
  gapMin: number;
  gapMax: number;
  /** No other sharp sound this long before the first clap, ms (typing and music are runs of clicks). */
  quietBefore: number;
  /** …and none this long after the second one, ms (a third click means it wasn't a double clap). */
  quietAfter: number;
  /** After a double clap, nothing more for this long, ms. */
  coolMs: number;
}

/** Claps don't wake it while the welcome-home song plays (its drums can sound like claps). */
export const clapPause = { song: false };

/** Fix (owner, 2026-12-28: "double clap to wake isn't working"). The blocks this hears come after voice control's
 *  limiter, which halves the level (mic.ts), and after the browser's noise suppression and auto level, which squash
 *  a clap's peak toward the room: a real clap reached about 0.1–0.25 there, under the old 0.3. So a clap is now
 *  mostly relative (8x the room, dying away fast) with a low floor, and typing is kept out by asking for two clicks
 *  on their own: quiet before the first and after the second. */
export const CLAP_TUNE: ClapTune = { peak: 0.06, jump: 8, decay: 0.3, gapMin: 150, gapMax: 700, quietBefore: 500, quietAfter: 300, coolMs: 1500 };
/** The first version's numbers (peak 0.3, 6x), kept for the tests that show why it missed. */
export const CLAP_TUNE_V1: ClapTune = { peak: 0.3, jump: 6, decay: 0.3, gapMin: 150, gapMax: 700, quietBefore: 0, quietAfter: 0, coolMs: 1500 };

/** Feed microphone frames; push() returns true on a double clap. */
export class ClapDetector {
  private t: ClapTune;
  private room = 0.01;
  private now = 0;
  private cand: { at: number; rms: number; after: number[] } | null = null;
  /** The first clap of a pair (ms), or none. */
  private first = -1e9;
  /** The last sharp sound of any kind (ms). */
  private lastOnset = -1e9;
  /** A pair heard, waiting for quiet after it until this time (ms); 0 = none. */
  private pendingUntil = 0;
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
    if (this.pendingUntil && this.now >= this.pendingUntil) {
      this.pendingUntil = 0;
      if (this.now >= this.coolUntil) {
        fired = true;
        this.coolUntil = this.now + t.coolMs;
      }
    }
    if (this.cand) {
      const age = this.now - this.cand.at;
      if (age > 40 && age <= 100) this.cand.after.push(rms);
      if (age > 100) {
        const mean = this.cand.after.reduce((a, b) => a + b, 0) / Math.max(1, this.cand.after.length);
        const at = this.cand.at;
        const short = mean < this.cand.rms * t.decay;
        this.cand = null;
        if (short) this.clap(at);
        else this.first = -1e9;
      }
    } else if (peak >= t.peak && peak >= this.room * t.jump) {
      // Any sharp sound while a pair waits for quiet cancels it (a third click: typing, drums, applause).
      if (this.pendingUntil) this.pendingUntil = 0;
      const before = this.lastOnset;
      this.lastOnset = this.now;
      this.cand = { at: this.now, rms, after: [] };
      // A first clap needs quiet before it; a sound too soon after another can only be a second clap.
      if (this.now - before < t.quietBefore && this.now - this.first > t.gapMax) this.first = -2e9;
    }
    // The room level follows quiet moments slowly (claps and speech barely move it).
    if (!this.cand) this.room = Math.max(0.002, this.room * 0.98 + rms * 0.02);
    return fired;
  }

  /** A sharp sound that died away fast, heard at `at`. */
  private clap(at: number) {
    const t = this.t;
    if (this.first === -2e9) {
      // Not alone (another sharp sound just before it): not a first clap.
      this.first = -1e9;
      return;
    }
    const gap = at - this.first;
    if (gap >= t.gapMin && gap <= t.gapMax) {
      this.first = -1e9;
      // Wait for quiet after the pair (none = fire at once, the first version's way).
      this.pendingUntil = Math.max(this.now, at + 100 + t.quietAfter);
      if (t.quietAfter <= 0) this.pendingUntil = this.now;
    } else this.first = at;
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

let installed: { ctl: Waker; setOn: (v: boolean) => void } | null = null;

/** Hooks the detector to the microphone for this voice controller (the main window). Voice control calls this on
 *  every settings load: the hook is added once (it used to add another detector each time), later calls only
 *  update whether it's on. */
export async function installClapWake(ctl: Waker, raw: Record<string, string>) {
  if (installed) {
    installed.ctl = ctl;
    installed.setOn(clapWakeOn(raw));
    return;
  }
  const [{ micTaps }, { listen }, { api }] = await Promise.all([import("./mic"), import("@tauri-apps/api/event"), import("../../api")]);
  if (installed) return void (installed as { setOn: (v: boolean) => void }).setOn(clapWakeOn(raw));
  let on = clapWakeOn(raw);
  const det = new ClapDetector();
  const me = { ctl, setOn: (v: boolean) => void (on = v) };
  installed = me;
  micTaps.add((s, rate) => {
    if (!on || clapPause.song) return;
    if (det.push(s, rate) && me.ctl.ui.phase === "wake") void me.ctl.listen(true);
  });
  void listen("omnex://companion-settings", () => void api.settingsAll().then((r) => (on = clapWakeOn(r))).catch(() => {}));
}
