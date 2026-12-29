// Argus, the holographic companion, inside the companion window (its own lazy chunk: runtime.ts imports it only
// when Argus is the character). Each frame it turns the voice payload into a look (listening, thinking,
// speaking, error, idle), feeds the mic level, the voice's bands and tone to the model and paints the canvas.
// About 60 frames a second while it shows; a few a second while it sleeps as a dim dot.
import { listen } from "@tauri-apps/api/event";
import type { VoicePayload } from "../lib/companion/events";
import { paintHolo } from "../lib/companion/holo/draw";
import { holoCanvasPx, holoHit } from "../lib/companion/holo/id";
import { HoloModel, holoMood, holoState, voiceLevel } from "../lib/companion/holo/model";

/** How long a new voice error shows amber, ms. */
const ERROR_MS = 2500;

export interface HoloFrame {
  voice: VoicePayload | null;
  /** The runtime's "talking" (holds the speaking look between sentences). */
  talking: boolean;
  awake: boolean;
  /** Ring size, px. */
  size: number;
  dragging: boolean;
  /** Its center on screen. */
  x: number;
  y: number;
}

/** Spotify's beat (Rust, the PC's sound: spotify/beat.rs), only sent while Spotify plays with the beat setting on. */
const BEAT_EVENT = "omnex://spotify-beat";

export class HoloRt {
  readonly model = new HoloModel();
  private last = 0;
  private lastDraw = 0;
  private errorUntil = 0;

  constructor() {
    if (typeof window !== "undefined") void listen<{ s?: number }>(BEAT_EVENT, (e) => this.model.beat(Number(e.payload?.s) || 0.5)).catch(() => {});
  }

  onVoice(p: VoicePayload, prev: VoicePayload | null, now: number) {
    if (p.error && p.error !== prev?.error) this.errorUntil = now + ERROR_MS;
  }

  /** Steps the animation every call; paints when a frame is due. */
  frame(now: number, canvas: HTMLCanvasElement, f: HoloFrame) {
    const dt = Math.min(0.05, Math.max(0, (now - (this.last || now)) / 1000));
    this.last = now;
    const v = f.voice;
    const m = this.model;
    m.step(dt, now, {
      state: holoState(v, { talking: f.talking, errorActive: now < this.errorUntil }),
      awake: f.awake,
      mic: v?.level ?? 0,
      voice: voiceLevel(v?.speakLevel ?? 0, v?.speakBands),
      bands: v?.speakBands?.length ? v.speakBands : null,
      mood: holoMood(v?.speakTone, v?.reply ?? ""),
      dragging: f.dragging,
    });
    if (!f.dragging) m.moveTo(f.x, f.y);
    if (now - this.lastDraw < (m.lively() ? 15 : 120)) return;
    this.lastDraw = now;
    const side = holoCanvasPx(f.size);
    const dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
    const px = Math.round(side * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const ctx = canvas.getContext("2d");
    if (ctx) paintHolo(ctx, m, { w: side, h: side, size: f.size, dpr, bob: f.dragging ? 0 : f.size * 0.008 });
  }

  /** Is a point (px from its center) on it? */
  hit(dx: number, dy: number, size: number): boolean {
    return holoHit(dx, dy, size, this.model.boot);
  }
}
