// Camera calibration: the air-drawing step. The Part 4 air pen (index up or pinch, with hysteresis and smoothing)
// draws; when the pen stays up the drawing is done and becomes the step's sample (each stroke as flat x, y, at most
// 64 points). Gives up politely after 15 seconds.
import { AirPen } from "../../../lib/camera/games/airPen";
import { penParams, trackSettings } from "../../../lib/camera/track/learn";
import type { Hand } from "../../../lib/camera/track/handTrack";
import type { LiveLike, Runner, Tick } from "../../../lib/camera/calib/runners";
import type { Cursor } from "../../../lib/camera/games/airPen";

const thin = (s: { x: number; y: number }[], n = 64) => (s.length <= n ? s : Array.from({ length: n }, (_, k) => s[Math.floor((k * (s.length - 1)) / (n - 1))]));

export class DrawRunner implements Runner {
  private pen: AirPen;
  private t0 = -1;
  private label: string;
  private limitMs: number;
  /** For the preview: the strokes so far and the pen tip. */
  view: { strokes: number[][]; cursor: Cursor | null } = { strokes: [], cursor: null };

  constructor(label: string, limitMs = 15000) {
    const ts = trackSettings();
    this.pen = new AirPen(ts.pen, penParams(), ts.doneMs);
    this.label = label;
    this.limitMs = limitMs;
  }

  frame(l: LiveLike, now: number): Tick {
    if (this.t0 < 0) this.t0 = now;
    const h = (l.hands[0] as Hand | undefined) ?? null;
    const r = this.pen.frame(h, now);
    this.view = { strokes: this.pen.pen.strokes.map((s) => s.flatMap((p) => [p.x, p.y])), cursor: r.cursor };
    if (r.done) {
      const d = this.pen.take();
      const s = d.strokes.map((st) => thin(st).flatMap((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]));
      return { status: "done", progress: 1, line: "Nice!", ok: s.length > 0, sample: { k: "draw", l: this.label, s } };
    }
    const el = now - this.t0;
    if (el > this.limitMs) return { status: "done", progress: 1, line: "Let's move on.", ok: false };
    return { status: h ? "watch" : "wait", progress: Math.min(1, el / this.limitMs), line: r.down ? "Drawing… lift the pen when you're done." : h ? (trackSettings().pen === "pinch" ? "Pinch to draw." : "Index finger up to draw.") : "Show me your hand…" };
  }
}
