// Paints the holographic companion (model.ts) on a 2D canvas: the Pulse Core layers (outer tick ring, thin circle
// with data blips, four big arcs with the radar sweep, inner circle with its sweep, 72 radial bars, dashed ring,
// inner ring, glowing core), the wave ring while it speaks, inward ripples, the drag trail and the drop ripple.
// The window is transparent over any wallpaper, so every line gets a thin dark-navy edge under its glow (the
// demo's light-wallpaper mode): it reads on dark and light wallpapers alike. Ported from the picked demo.
import { holoRadius } from "./id.ts";
import { clamp, MOODS, NB, type HoloModel } from "./model.ts";

const TAU = Math.PI * 2;
type Ctx = CanvasRenderingContext2D;

export interface PaintBox {
  /** Canvas size in CSS px. */
  w: number;
  h: number;
  /** Ring size (diameter) in CSS px. */
  size: number;
  dpr: number;
  /** Gentle float (px up and down); 0 = still. */
  bob?: number;
}

let glowA = 1;
function rgba(m: HoloModel, a: number, boost = 0) {
  const c = m.col;
  return `rgba(${Math.min(255, Math.round(c[0] + boost))},${Math.min(255, Math.round(c[1] + boost))},${Math.min(255, Math.round(c[2] + boost))},${Math.max(0, a * glowA)})`;
}
/** Strokes the current path as light: a dark edge (for light wallpapers), a wide soft glow, then the bright line. */
function glow(ctx: Ctx, m: HoloModel, w: number, a = 1, boost = 0) {
  ctx.lineWidth = w + 2.2;
  ctx.strokeStyle = `rgba(4,18,34,${Math.max(0, 0.55 * a * glowA)})`;
  ctx.stroke();
  ctx.lineWidth = w * 3.2;
  ctx.strokeStyle = rgba(m, 0.13 * a, boost);
  ctx.stroke();
  ctx.lineWidth = w;
  ctx.strokeStyle = rgba(m, 0.95 * a, boost);
  ctx.stroke();
}
function arc(ctx: Ctx, r: number, a0: number, a1: number) {
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0, r), a0, a1);
}
/** Layer k draws itself in during boot-up (and out, reversed, going to sleep). */
export const reveal = (boot: number, k: number) => clamp((boot - k * 0.1) / 0.35);

/** Clears the canvas and paints one frame. Line widths scale gently with the size (thin at 120 px). */
export function paintHolo(ctx: Ctx, m: HoloModel, box: PaintBox) {
  ctx.setTransform(box.dpr, 0, 0, box.dpr, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, box.w, box.h);
  const cx = box.w / 2;
  const cy = box.h / 2 + (box.bob ?? 0) * Math.sin(m.t * 0.8);
  const R = holoRadius(box.size);
  const lw = clamp(box.size / 300, 0.55, 1.35);
  drawTrail(ctx, m, cx, cy, R);
  drawCore(ctx, m, cx, cy, R, lw);
  drawRipples(ctx, m, cx, cy, R);
}

function drawCore(ctx: Ctx, m: HoloModel, cx: number, cy: number, R: number, lw: number) {
  const md = MOODS[m.mood];
  const t = m.t;
  const listening = m.state === "listen";
  const thinking = m.state === "think";
  const busy = m.state === "idle";
  if (m.boot <= 0.001) {
    // Asleep: a dim point so you can find it.
    ctx.fillStyle = "rgba(4,18,34,.5)";
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(47,230,255,.45)";
    ctx.beginPath();
    ctx.arc(cx, cy, 2.4, 0, TAU);
    ctx.fill();
    return;
  }
  ctx.save();
  ctx.translate(cx, cy);
  // Tilt toward the drag direction: squash on the axis it moves along, slight turn.
  ctx.rotate(m.tiltY * 0.18);
  ctx.scale((1 - Math.abs(m.tiltY) * 0.38) * m.tight * m.pop, (1 - Math.abs(m.tiltX) * 0.38) * m.tight * m.pop);
  ctx.lineCap = "round";
  const fade = 1 - m.morph * 0.78; // the HUD rings step back while it talks
  const b = m.boot;
  // L0 outer tick ring
  glowA = reveal(b, 0) * fade;
  if (glowA > 0) {
    ctx.save();
    ctx.rotate(m.rot * 0.35);
    ctx.beginPath();
    const n = 72;
    const shown = Math.floor(n * reveal(b, 0));
    for (let i = 0; i < shown; i++) {
      const a = (i / n) * TAU;
      const len = i % 6 === 0 ? 0.085 : 0.045;
      ctx.moveTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.lineTo(Math.cos(a) * R * (1 - len), Math.sin(a) * R * (1 - len));
    }
    glow(ctx, m, 1.2 * lw, 0.75);
    ctx.restore();
  }
  // L1 thin circle + orbiting data blips (busy HUD idle)
  glowA = reveal(b, 1) * fade;
  if (glowA > 0) {
    arc(ctx, R * 0.93, -Math.PI / 2, -Math.PI / 2 + TAU * reveal(b, 1));
    glow(ctx, m, lw, 0.55);
    if (busy)
      for (let i = 0; i < 6; i++) {
        const a = m.rot * (1.6 + i * 0.13) + i;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * R * 0.93, Math.sin(a) * R * 0.93, 1.6 * lw, 0, TAU);
        glow(ctx, m, 2.2 * lw, 0.9, 40);
      }
  }
  // L2 four big segmented arcs, and the radar sweep while thinking
  glowA = reveal(b, 2) * fade;
  if (glowA > 0) {
    ctx.save();
    ctx.rotate(-m.rot * 0.5);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      arc(ctx, R * 0.86, a + 0.12, a + 0.12 + 1.22 * reveal(b, 2));
      glow(ctx, m, 3.4 * lw, 0.85);
    }
    ctx.restore();
    if (thinking) {
      const a = t * 4.2 * md.spd;
      for (let j = 0; j < 14; j++) {
        arc(ctx, R * 0.86, a - j * 0.06 - 0.06, a - j * 0.06);
        glow(ctx, m, 5 * lw, (1 - j / 14) * 1.2, 50);
      }
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98);
      glow(ctx, m, lw, 0.35);
    }
  }
  // L3 inner thin circle + its sweeping arc
  glowA = reveal(b, 3) * fade;
  if (glowA > 0) {
    arc(ctx, R * 0.72, 0, TAU * reveal(b, 3));
    glow(ctx, m, lw, 0.5);
    if (busy) {
      const a = m.rot * 2.4;
      arc(ctx, R * 0.72, a, a + 0.6);
      glow(ctx, m, 2.4 * lw, 1, 40);
    }
  }
  // L4 radial bars (they fade into the wave ring when it talks)
  glowA = reveal(b, 4) * (1 - m.morph);
  if (glowA > 0.01) {
    ctx.beginPath();
    const n = NB * 2;
    for (let i = 0; i < n; i++) {
      const k = i < NB ? i : n - 1 - i;
      const a = (i / n) * TAU - Math.PI / 2;
      const idleWob = (0.05 + 0.035 * Math.sin(t * 1.3 * md.spd + i * 0.7)) * (busy ? 1.4 : 1);
      const v = listening ? m.micBands[k] * 0.8 + 0.04 : thinking ? 0.04 + 0.03 * Math.sin(t * 6 + i) : idleWob;
      const len = R * (0.05 + v * 0.3 * md.amp);
      ctx.moveTo(Math.cos(a) * R * 0.42, Math.sin(a) * R * 0.42);
      ctx.lineTo(Math.cos(a) * (R * 0.42 + len), Math.sin(a) * (R * 0.42 + len));
    }
    glow(ctx, m, 2 * lw, 0.85);
  }
  // The wave ring (speaking), driven by the voice's bands
  glowA = reveal(b, 4) * m.morph;
  if (glowA > 0.01) drawWave(ctx, m, R, lw);
  // L5 dashed ring, L6 inner ring (flares on stressed syllables)
  glowA = reveal(b, 5);
  if (glowA > 0) {
    ctx.save();
    ctx.rotate(m.rot * 0.8);
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      ctx.moveTo(Math.cos(a) * R * 0.33, Math.sin(a) * R * 0.33);
      ctx.arc(0, 0, R * 0.33, a, a + 0.14);
    }
    glow(ctx, m, 1.4 * lw, 0.7);
    ctx.restore();
  }
  glowA = reveal(b, 6);
  if (glowA > 0) {
    arc(ctx, R * 0.24, 0, TAU);
    glow(ctx, m, (2.6 + m.flash * 2) * lw, 0.9 + m.flash, m.flash * 60);
  }
  // L7 the core: flares with the voice, the mic and on emphasis
  glowA = reveal(b, 7);
  if (glowA > 0) {
    const e = clamp(0.8 + m.voiceLvl * 1.4 * md.amp + m.micLvl * 0.6 + m.flash * 1.5, 0, 2.2);
    if (m.state === "error") glowA *= 0.5 + 0.5 * (Math.sin(t * 10) > 0 ? 1 : 0.2);
    const rr = R * (0.16 + e * 0.05);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rr);
    g.addColorStop(0, rgba(m, 0.9, 80));
    g.addColorStop(0.35, rgba(m, 0.35 * e));
    g.addColorStop(1, rgba(m, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, TAU);
    ctx.fill();
    ctx.fillStyle = `rgba(4,18,34,${0.6 * glowA})`;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.06 + 1.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(m, 1, 120);
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.05 * (0.9 + e * 0.15), 0, TAU);
    ctx.fill();
  }
  // Listening: ripples flowing inward with your voice
  glowA = 1;
  for (const r of m.inward) {
    arc(ctx, R * r.r, 0, TAU);
    glow(ctx, m, 1.6 * lw, r.a, 30);
  }
  ctx.restore();
}

/** The wave ring: four translucent strands around a circle; peaks follow the voice's frequency bands. */
function drawWave(ctx: Ctx, m: HoloModel, R: number, lw: number) {
  const md = MOODS[m.mood];
  const pts = 160;
  const base = R * 0.62;
  const t = m.t;
  const at = (j: number) => m.bands[j < NB ? j : NB * 2 - 1 - j];
  for (let s = 0; s < 4; s++) {
    const k = [1, 0.78, 0.56, 0.36][s];
    const ph = s * 0.9;
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const th = (i / pts) * TAU;
      const p = (th / TAU) * NB * 2;
      const b0 = Math.floor(p) % (NB * 2);
      const f = p - Math.floor(p);
      let v = at(b0) + (at((b0 + 1) % (NB * 2)) - at(b0)) * f;
      v = Math.pow(Math.max(0, v), md.sharp * 0.9) * (0.75 + 0.25 * Math.sin(th * 7 + t * 3 * md.spd + ph));
      const r = base + R * 0.34 * v * md.amp * k + R * 0.012 * Math.sin(th * 5 + t * 1.5 + ph);
      const x = Math.cos(th - Math.PI / 2) * r;
      const y = Math.sin(th - Math.PI / 2) * r;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    glow(ctx, m, (s === 0 ? 2.2 : 1.2) * lw, s === 0 ? 1 : 0.45, s === 0 ? 30 + m.flash * 60 : 0);
  }
}

/** The faint light trail while dragged: past positions, relative to where it is now. */
function drawTrail(ctx: Ctx, m: HoloModel, cx: number, cy: number, R: number) {
  for (const p of m.trail) {
    ctx.beginPath();
    ctx.arc(cx + p.x - m.pos.x, cy + p.y - m.pos.y, R * 0.86, 0, TAU);
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = `rgba(4,18,34,${p.a * 0.12})`;
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(${Math.round(m.col[0])},${Math.round(m.col[1])},${Math.round(m.col[2])},${p.a * 0.16})`;
    ctx.stroke();
  }
}

/** The shockwave ripple on drop (it fits inside the padded canvas: 0.9 R → 1.35 R). */
function drawRipples(ctx: Ctx, m: HoloModel, cx: number, cy: number, R: number) {
  for (const r of m.ripples) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * (0.9 + r.k * 0.45), 0, TAU);
    ctx.lineWidth = 3.5 * (1 - r.k) + 0.5;
    ctx.strokeStyle = `rgba(4,18,34,${(1 - r.k) * 0.35})`;
    ctx.stroke();
    ctx.lineWidth = 2.5 * (1 - r.k);
    ctx.strokeStyle = `rgba(${Math.round(m.col[0])},${Math.round(m.col[1])},${Math.round(m.col[2])},${(1 - r.k) * 0.7})`;
    ctx.stroke();
  }
}
