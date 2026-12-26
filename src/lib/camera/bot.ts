// Camera: CRT Bot drawn inside camera pictures (the call view, the studio view, recordings, photo-bombs). Uses the
// companion's own sprite engine (lib/companion/engine.ts) without touching the desktop companion.
import { CompanionEngine } from "../companion/engine";
import { draw } from "../companion/render";
import type { StateId } from "../companion/types";

export class BotSprite {
  readonly engine = new CompanionEngine("crt", 24);
  readonly canvas: HTMLCanvasElement = document.createElement("canvas");
  /** -1, 0 or 1: it tilts its screen with your head (mirroring). */
  tilt = 0;
  private shown = 0;
  private scale: number;

  constructor(scale = 6) {
    this.scale = scale;
    this.engine.frame(performance.now(), true);
    draw(this.canvas, this.engine.buf, this.scale);
  }

  play(s: StateId) {
    this.engine.play(s, performance.now());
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

  /** Draws it on another canvas: centered at (cx, cy), `size` pixels tall, tilted with your head. */
  drawOn(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, now = performance.now()) {
    const c = this.frame(now);
    // Ease the tilt so the screen leans smoothly.
    this.shown += (this.tilt * 0.18 - this.shown) * 0.2;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, cy);
    ctx.rotate(this.shown);
    ctx.drawImage(c, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}
