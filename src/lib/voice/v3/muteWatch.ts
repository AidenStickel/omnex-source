// Muted-mic warning (owner, 2026-12-28). A real microphone always picks up a little room noise; seconds of exact
// zeros mean it is muted at the mic itself (the Yeti's front button mutes it without Windows or Omnex knowing), so
// Argus says so once and shows an alert card instead of silently hearing nothing. Plain code, no AI.
// Tests: tests/ui/micMuteWatch.test.mjs.

/** Below this every sample counts as digital silence (real room noise is ~100x louder). */
const ZERO = 1e-5;
/** This much continuous digital silence means muted, seconds. */
const MUTED_S = 4;
/** This much sound again means it's back, seconds. */
const BACK_S = 0.2;

/** Feed microphone frames; push() returns "muted" or "back" once per change, otherwise null. */
export class SilenceWatch {
  private silent = 0;
  private loud = 0;
  private muted = false;
  push(s: Float32Array, rate: number): "muted" | "back" | null {
    let pk = 0;
    for (let i = 0; i < s.length; i++) {
      const a = Math.abs(s[i]);
      if (a > pk) pk = a;
    }
    const secs = s.length / Math.max(1, rate);
    if (pk < ZERO) {
      this.silent += secs;
      this.loud = 0;
      if (!this.muted && this.silent >= MUTED_S - 1e-9) {
        this.muted = true;
        return "muted";
      }
      return null;
    }
    this.silent = 0;
    this.loud += secs;
    if (this.muted && this.loud >= BACK_S - 1e-9) {
      this.muted = false;
      return "back";
    }
    return null;
  }
}

/** What to tell the owner, from the microphone's name. */
export function muteHint(label: string): string {
  return /yeti/i.test(label)
    ? "Your Yeti mic is muted. Press its front button so the light stays solid red."
    : "Your microphone is sending silence. Check its mute switch or button.";
}

interface Speaker {
  ui: { phase: string };
  speak(text: string, a?: boolean, b?: unknown, c?: boolean): Promise<void>;
}

/** Spoken at most this often, ms (the card shows every time). */
const SAY_EVERY_MS = 10 * 60 * 1000;

/** Hooks the watch to the microphone for this voice controller (the main window). */
let muteInstalled = false;
export async function installMuteWatch(ctl: Speaker, raw: Record<string, string>) {
  // Voice control calls this on every settings load: one watch only (each call used to add another).
  if (muteInstalled) return;
  muteInstalled = true;
  const [{ micTaps, micInUse }, cards] = await Promise.all([import("./mic"), import("../../argus/talk/cardsRt")]);
  const w = new SilenceWatch();
  let lastSaid = 0;
  const label = async () => {
    // The microphone actually open now (it may not be the one picked: an unplugged mic falls back to the default).
    const now = micInUse();
    if (now?.label) return now.label;
    const id = (raw["device.voice.micId"] ?? "").trim();
    const devs = await navigator.mediaDevices?.enumerateDevices?.().catch(() => [] as MediaDeviceInfo[]) ?? [];
    const mics = devs.filter((d) => d.kind === "audioinput");
    return (mics.find((d) => d.deviceId === id) ?? mics.find((d) => d.deviceId === "default") ?? mics[0])?.label ?? "";
  };
  micTaps.add((s, rate) => {
    const r = w.push(s, rate);
    if (r !== "muted" || ctl.ui.phase === "off") return;
    void label().then((l) => {
      const hint = muteHint(l);
      cards.alertShown("mic-muted", "Mic muted", hint, "warn");
      if (Date.now() - lastSaid > SAY_EVERY_MS) {
        lastSaid = Date.now();
        void ctl.speak(/yeti/i.test(l) ? "Your mic seems to be muted, sir. Press the Yeti's front button." : "Your mic seems to be muted, sir.").catch(() => {});
      }
    });
  });
}
