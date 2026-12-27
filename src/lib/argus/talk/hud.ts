// Argus's HUD panels (owner's answer 8, 2026-12-27): small cyan glass panels beside the hologram when they're useful
// (briefings, timers, PC stats, search results, lesson steps) that fade when done. Any part of Omnex calls
// panels.ts `showPanel({ id, title, lines, ttlMs })` in the main window; the companion window keeps them here and
// draws them (HudPanels.tsx). Pure: tests in tests/ui/argusTalk.test.mjs.

export interface Panel {
  /** Same id = the panel is updated in place (a timer counting down). */
  id: string;
  title: string;
  lines: string[];
  /** How long it stays (ms); 0 = until hidePanel(id). */
  ttlMs: number;
}

export interface ShownPanel extends Panel {
  at: number;
  /** When it goes (Infinity = until hidden). */
  until: number;
}

/** Main → companion window: { panel } to show or update, { hide: id } to take one away. */
export const HUD_EVENT = "omnex://argus-panel";
/** Panel width (px) and how many show at once. */
export const PANEL_W = 236;
export const MAX_PANELS = 3;
/** The fade-out at the end of a panel's time (ms). */
export const FADE_MS = 600;
const TTL_DEFAULT = 12000;

/** Tidies what a caller sent: an id and a title, at most 8 lines of 90 characters, a sane time. */
export function cleanPanel(p: Partial<Panel> | null | undefined): Panel | null {
  if (!p || typeof p.id !== "string" || !p.id.trim()) return null;
  const title = String(p.title ?? "").trim().slice(0, 48);
  const lines = (Array.isArray(p.lines) ? p.lines : []).map((l) => String(l ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 8).map((l) => (l.length > 90 ? `${l.slice(0, 89)}…` : l));
  if (!title && !lines.length) return null;
  const ttl = typeof p.ttlMs === "number" && Number.isFinite(p.ttlMs) ? p.ttlMs : TTL_DEFAULT;
  return { id: p.id.trim().slice(0, 40), title, lines, ttlMs: ttl <= 0 ? 0 : Math.min(30 * 60000, Math.max(1500, ttl)) };
}

export class HudStore {
  list: ShownPanel[] = [];

  /** Shows or updates a panel (newest on top); the oldest goes when there are too many. */
  show(p: Panel, now: number): void {
    const until = p.ttlMs > 0 ? now + p.ttlMs : Number.POSITIVE_INFINITY;
    const had = this.list.find((x) => x.id === p.id);
    const next: ShownPanel = { ...p, at: had?.at ?? now, until };
    this.list = [next, ...this.list.filter((x) => x.id !== p.id)].slice(0, MAX_PANELS);
  }

  hide(id: string): void {
    this.list = this.list.filter((x) => x.id !== id);
  }

  /** Drops panels whose time is up. True when something changed. */
  prune(now: number): boolean {
    const keep = this.list.filter((x) => x.until > now);
    const changed = keep.length !== this.list.length;
    this.list = keep;
    return changed;
  }

  /** 1 while showing, easing to 0 over the last FADE_MS. */
  static alpha(p: ShownPanel, now: number): number {
    if (!Number.isFinite(p.until)) return 1;
    return Math.max(0, Math.min(1, (p.until - now) / FADE_MS));
  }
}

/** Panels go on the side of the ring with more room on its screen (right unless it's near the right edge). */
export function panelSide(ringX: number, area: { left: number; right: number }, size: number): "left" | "right" {
  const roomRight = area.right - (ringX + size / 2);
  const roomLeft = ringX - size / 2 - area.left;
  return roomRight >= PANEL_W + 12 || roomRight >= roomLeft ? "right" : "left";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const STEP_PANELS: Record<string, { id: string; title: string; ttlMs: number; split?: RegExp }> = {
  timer: { id: "timer", title: "Timer", ttlMs: 15000 },
  timers_status: { id: "timer", title: "Timers", ttlMs: 15000, split: /(?<=\.)\s+/ },
  pc_status: { id: "pc", title: "PC status", ttlMs: 20000, split: /,\s+/ },
  web_search: { id: "results", title: "Search", ttlMs: 15000 },
  find_file: { id: "results", title: "Files", ttlMs: 20000, split: /(?<=\.)\s+|,\s+/ },
  calc: { id: "answer", title: "Answer", ttlMs: 12000 },
  convert: { id: "answer", title: "Answer", ttlMs: 12000 },
  tell_time: { id: "answer", title: "Time", ttlMs: 8000 },
  tell_date: { id: "answer", title: "Date", ttlMs: 8000 },
};

/** The panel a finished voice command shows (timers, PC stats, search results, quick answers), or null. */
export function panelForStep(action: string, say: string): Panel | null {
  const d = STEP_PANELS[action];
  const t = say.trim();
  if (!d || !t || /^(That didn't work|I couldn't|There's no)/.test(t)) return null;
  const lines = (d.split ? t.replace(/\.$/, "").split(d.split) : [t]).map((l) => cap(l.trim())).filter(Boolean);
  return cleanPanel({ id: d.id, title: d.title, lines, ttlMs: d.ttlMs });
}
