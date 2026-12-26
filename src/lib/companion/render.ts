// Companion: draws the engine's pixel buffer on a canvas, image smoothing off, whole-number scale only.
import type { PixelBuffer } from "./pixels.ts";

const small = new WeakMap<PixelBuffer, { c: HTMLCanvasElement; img: ImageData }>();

export function draw(canvas: HTMLCanvasElement, buf: PixelBuffer, scale: number) {
  const s = Math.max(1, Math.round(scale));
  const w = buf.w * s;
  const h = buf.h * s;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  let off = small.get(buf);
  if (!off) {
    const c = document.createElement("canvas");
    c.width = buf.w;
    c.height = buf.h;
    off = { c, img: new ImageData(buf.w, buf.h) };
    small.set(buf, off);
  }
  new Uint32Array(off.img.data.buffer).set(buf.px);
  off.c.getContext("2d")?.putImageData(off.img, 0, 0);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(off.c, 0, 0, w, h);
}
