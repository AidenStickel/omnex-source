// Companion: soft per-character sounds made with WebAudio (no files). Vio boops, Axolotl squeaks, Holo Cube
// chimes, CRT Bot beeps. Volume and off are settings; the brain mutes them during video, coding and quiet hours.
import type { CharacterId } from "./types.ts";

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

const VOICE: Record<CharacterId, { wave: OscillatorType; pitch: number; glide: number }> = {
  vio: { wave: "sine", pitch: 1, glide: 1.08 },
  axolotl: { wave: "triangle", pitch: 1.35, glide: 1.15 },
  cube: { wave: "sine", pitch: 1.5, glide: 1 },
  crt: { wave: "square", pitch: 0.75, glide: 1 },
};

let ctx: AudioContext | null = null;

export function playSound(kind: SoundKind, who: CharacterId, volume: number) {
  if (volume <= 0 || typeof AudioContext === "undefined") return;
  try {
    ctx ??= new AudioContext();
    const v = VOICE[who];
    let t = ctx.currentTime + 0.01;
    const peak = Math.min(1, volume) * (v.wave === "square" ? 0.05 : 0.12);
    for (const [hz, ms] of TUNES[kind]) {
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
      // Holo Cube rings: a quiet fifth on top.
      if (who === "cube") {
        const o2 = ctx.createOscillator();
        o2.type = "sine";
        o2.frequency.setValueAtTime(hz * v.pitch * 1.5, t);
        o2.connect(g);
        o2.start(t);
        o2.stop(t + ms / 1000 + 0.02);
      }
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
