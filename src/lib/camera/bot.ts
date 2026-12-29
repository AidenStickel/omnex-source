// Camera: CRT Bot drawn inside camera pictures (the call view, the studio view, recordings, photo-bombs). Uses the
// companion's own sprite engine (lib/companion/engine.ts) without touching the desktop companion. Part 2: he shows
// the same expression reactions here as on the desktop (follow()). He never rotates or leans sideways (owner).
import { CompanionEngine } from "../companion/engine";
import { draw } from "../companion/render";
import { playOr } from "../companion/playOr";
import type { StateId } from "../companion/types";
import { onReact } from "./camEvents";

export class BotSprite {
  readonly engine = new CompanionEngine("crt", 24);
  readonly canvas: HTMLCanvasElement = document.createElement("canvas");
  /** Kept for old callers; always 0: he never leans sideways (owner, 2026-12-26). */
  tilt = 0;
  private scale: number;

  constructor(scale = 6) {
    this.scale = scale;
    this.engine.frame(performance.now(), true);
    draw(this.canvas, this.engine.buf, this.scale);
  }

  play(s: StateId) {
    this.engine.play(s, performance.now());
  }

  /** An animation by name, or its fallback until it exists. */
  playOr(id: string, fallback: string) {
    playOr(this.engine, id, fallback);
  }

  /** Shows every camera reaction (smile back, gasp…) until the returned function is called. */
  follow(): () => void {
    return onReact((r) => this.playOr(r.anim, r.fallback));
  }

  look(x: number, y: number) {
    this.engine.inputs.look = { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  }

  /** Talking mouth/screen level while Omnex speaks (0..1). */
  level(v: number) {
    this.engine.inputs.level = v;
  }

  /** Draws the next frame (when due) into its canvas and returns it. */
  frame(now = performance.now()): HTMLCanvasElement {
    if (this.engine.frame(now)) draw(this.canvas, this.engine.buf, this.scale);
    return this.canvas;
  }

  /** Draws it on another canvas: centered at (cx, cy), `size` pixels tall, always upright. */
  drawOn(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, now = performance.now()) {
    const c = this.frame(now);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c, cx - size / 2, cy - size / 2, size, size);
    ctx.restore();
  }
}
