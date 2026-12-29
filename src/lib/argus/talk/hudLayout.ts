// HUD panel layout (owner, 2026-12-28: "more organized like 3 panels on either side ... even on both sides, can be
// dragged around and exited"). Panels split evenly into a left and a right column around Argus's ring, at most 3 a
// side; past 6, the oldest go into a "+N more" chip. A column never covers the answer bubble or the ring. A panel the
// owner dragged keeps its spot (kept inside the window). Pure. Tests: tests/ui/hudLayout.test.mjs.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface LayoutIn {
  id: string;
  /** Measured height (px). */
  h: number;
  /** Where the owner dragged it (window px), if anywhere. */
  pin?: { x: number; y: number };
}
export interface Box {
  /** The window. */
  w: number;
  h: number;
  /** The ring's center and radius. */
  cx: number;
  cy: number;
  r: number;
  /** Column width and the gaps. */
  colW: number;
  gap: number;
  /** The answer bubble, when it shows. */
  answer?: Rect | null;
}
export interface Placed extends Rect {
  id: string;
  side: "left" | "right" | "pin";
}
export interface Layout {
  placed: Placed[];
  /** Panels that didn't fit (the "+N more" chip). */
  more: string[];
  /** The tallest column (the window grows to fit it). */
  needH: number;
}

export const PER_SIDE = 3;
const EDGE = 6;

export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Newest first in, positions out. `all`: show every panel (the chip was clicked). */
export function layoutPanels(list: LayoutIn[], box: Box, all = false): Layout {
  const pinned = list.filter((p) => p.pin);
  const free = list.filter((p) => !p.pin);
  const cap = all ? free.length : PER_SIDE * 2;
  const shown = free.slice(0, cap);
  const more = free.slice(cap).map((p) => p.id);
  // Even split: each panel goes to the side with less in it (fewer panels, then less height); left first on a tie.
  const cols: { left: LayoutIn[]; right: LayoutIn[] } = { left: [], right: [] };
  const height = (c: LayoutIn[]) => c.reduce((s, p) => s + p.h, 0) + Math.max(0, c.length - 1) * box.gap;
  for (const p of shown) {
    const l = cols.left, r = cols.right;
    const toLeft = l.length < r.length || (l.length === r.length && height(l) <= height(r));
    (toLeft ? l : r).push(p);
  }
  const placed: Placed[] = [];
  let needH = 0;
  for (const side of ["left", "right"] as const) {
    const c = cols[side];
    if (!c.length) continue;
    const x = side === "left" ? Math.max(EDGE, box.cx - box.r - box.gap - box.colW) : Math.min(box.w - box.colW - EDGE, box.cx + box.r + box.gap);
    const colH = height(c);
    let y = Math.max(EDGE, Math.min(box.h - colH - EDGE, box.cy - colH / 2));
    // Never over the answer bubble: below it when the column would touch it.
    const a = box.answer;
    if (a && overlaps({ x, y, w: box.colW, h: colH }, a)) y = a.y + a.h + box.gap;
    needH = Math.max(needH, y + colH + EDGE);
    for (const p of c) {
      placed.push({ id: p.id, side, x, y, w: box.colW, h: p.h });
      y += p.h + box.gap;
    }
  }
  for (const p of pinned) {
    const x = Math.max(0, Math.min(box.w - box.colW, p.pin!.x));
    const y = Math.max(0, Math.min(box.h - p.h, p.pin!.y));
    placed.push({ id: p.id, side: "pin", x, y, w: box.colW, h: p.h });
  }
  return { placed, more, needH: Math.ceil(needH) };
}

/** Dragged spots, per monitor: "monitorKey|panelId" → { x, y }. */
export type Pins = Record<string, { x: number; y: number }>;
export const PINS_KEY = "omnex.argus.hudPins";
export const pinKey = (monitor: string, id: string) => `${monitor}|${id.replace(/-\d+$/, "")}`;
export function parsePins(raw: string | null): Pins {
  try {
    const v = JSON.parse(raw ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
