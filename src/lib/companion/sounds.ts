// Companion: soft character sounds made with WebAudio (no files). CRT Bot beeps (the table keeps room for
// future characters). Volume and off are settings; the brain mutes them during video, coding and quiet hours.
import type { CharacterId } from "./types.ts";
import { tune, type TuneKey } from "./tune.ts";

export type SoundKind = "poke" | "wake" | "sleep" | "cheer" | "pet" | "drop" | "worried" | "hello" | "chime1" | "chime2" | "chime3";

/** Notes (Hz, ms) per sound, before the character's colour is applied. */
export const TUNES: Record<SoundKind, [number, number][]> = {
  poke: [[880, 70], [1175, 90]],
  wake: [[523, 90], [659, 90], [784, 140]],
  sleep: [[659, 160], [523, 160], [392, 260]],
  cheer: [[784, 80], [988, 80], [1175, 80], [1568, 160]],
  pet: [[1047, 90], [1319, 90], [1047, 120]],
  drop: [[220, 90], [165, 120]],
  worried: [[494, 140], [440, 200]],
  hello: [[659, 100], [880, 160]],
  // Part 1c alert chimes, one per level: soft, then two notes, then three rising.
  chime1: [[1047, 220]],
  chime2: [[880, 160], [1175, 240]],
  chime3: [[784, 140], [988, 140], [1319, 280]],
};

/** Each character's sound colour. CRT Bot's is the Tune everything tunables "sound.*" (tune/talk3.ts). */
const VOICE: Record<CharacterId, () => { wave: OscillatorType; pitch: number; glide: number; speed: number }> = {
  crt: () => ({ wave: tune("sound.wave") as OscillatorType, pitch: tune("sound.pitch"), glide: tune("sound.glide"), speed: tune("sound.speed") }),
};
/** Each sound's own volume next to the main one (the three alert chimes share one). */
const VOL: Record<SoundKind, TuneKey> = {
  poke: "sound.vol.poke", wake: "sound.vol.wake", sleep: "sound.vol.sleep", cheer: "sound.vol.cheer", pet: "sound.vol.pet", drop: "sound.vol.drop",
  worried: "sound.vol.worried", hello: "sound.vol.hello", chime1: "sound.vol.chime", chime2: "sound.vol.chime", chime3: "sound.vol.chime",
};

let ctx: AudioContext | null = null;

export function playSound(kind: SoundKind, who: CharacterId, volume: number) {
  if (volume <= 0 || typeof AudioContext === "undefined") return;
  try {
    ctx ??= new AudioContext();
    const v = (VOICE[who] ?? VOICE.crt)();
    const peak = Math.min(1, volume) * (v.wave === "square" ? 0.05 : 0.12) * Number(tune(VOL[kind]));
    if (!(peak > 0)) return;
    let t = ctx.currentTime + 0.01;
    for (const [hz, len] of TUNES[kind]) {
      const ms = len / Math.max(0.1, v.speed);
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = v.wave;
      o.frequency.setValueAtTime(hz * v.pitch, t);
      if (v.glide !== 1) o.frequency.exponentialRampToValueAtTime(hz * v.pitch * v.glide, t + ms / 1000);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + ms / 1000 + 0.02);
      t += ms / 1000;
    }
  } catch {
    // no audio device: stay silent
  }
}

/** The sound for a state change (or null). */
export function soundFor(state: string): SoundKind | null {
  switch (state) {
    case "poke": case "annoyed": return "poke";
    case "wake": return "wake";
    case "yawn": return "sleep";
    case "happy": case "excited": return "cheer";
    case "pet": return "pet";
    case "drop": return "drop";
    case "worried": case "sorry": return "worried";
    case "waving": return "hello";
    default: return null;
  }
}
