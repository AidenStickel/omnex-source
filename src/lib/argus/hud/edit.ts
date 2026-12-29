// Full HUD editing (owner, 2026-12-28: "make everything in hud draggable wherever i want + ability to add things to
// hud"). In edit mode ("edit the HUD"; "done" ends it) every piece can be dragged and resized; spots are kept per
// monitor; "reset the HUD" goes back to the default. "Add to HUD" (a button in edit mode, or "add the weather / clock
// / CPU graph / calendar / notes / camera / music / a website / a folder shortcut to the HUD") adds widgets from a
// catalog of what Omnex already has; each has a ×. The layout is one setting (`device.argus.hudLayout`).
// Pure. Tests: tests/ui/hudEdit.test.mjs.

export interface Pos {
  x: number;
  y: number;
  w?: number;
  h?: number;
}
export type WidgetKind = "clock" | "rings" | "system" | "cpu" | "tasks" | "calendar" | "weather" | "song" | "cards" | "reminders" | "messages" | "whatsnew" | "camera" | "notes" | "web" | "shortcut";
export interface Widget {
  id: string;
  kind: WidgetKind;
  /** Monitor index it lives on. */
  screen: number;
  /** A web address or a folder/app (for "web" and "shortcut"). */
  arg?: string;
}
export interface HudLayoutState {
  /** "screen|id" → where the owner put it (CSS px inside that monitor). */
  moved: Record<string, Pos>;
  added: Widget[];
  /** Default pieces the owner removed. */
  removed: string[];
}

export const HUD_LAYOUT_KEY = "device.argus.hudLayout";
/** Main window → HUD window: the layout setting changed (read it again). */
export const HUD_LAYOUT_EVENT = "omnex://argus-hud-layout";
export const MAX_WIDGETS = 24;
export const MIN_W = 120, MIN_H = 60;

export interface CatalogItem {
  kind: WidgetKind;
  title: string;
  words: string[];
  arg?: "url" | "path";
}
/** What can be added: the HUD's own pieces and the Omnex data that already exists. */
export const CATALOG: CatalogItem[] = [
  { kind: "clock", title: "Clock and date", words: ["clock", "time", "date"] },
  { kind: "system", title: "System status", words: ["system", "system status", "pc stats", "temperatures"] },
  { kind: "cpu", title: "CPU graph", words: ["cpu", "cpu graph", "processor", "cpu usage"] },
  { kind: "tasks", title: "Tasks", words: ["tasks", "jobs", "what you're doing"] },
  { kind: "calendar", title: "Calendar", words: ["calendar", "schedule", "meetings", "agenda"] },
  { kind: "weather", title: "Weather", words: ["weather", "forecast"] },
  { kind: "song", title: "Now playing", words: ["music", "now playing", "song", "spotify"] },
  { kind: "cards", title: "Latest cards", words: ["cards", "popups", "alerts"] },
  { kind: "reminders", title: "Reminders and timers", words: ["reminders", "timers", "timer"] },
  { kind: "messages", title: "Messages", words: ["messages", "inbox", "reports"] },
  { kind: "whatsnew", title: "What's new", words: ["whats new", "updates", "news"] },
  { kind: "camera", title: "Camera", words: ["camera", "webcam"] },
  { kind: "notes", title: "Notes", words: ["notes", "my notes"] },
  { kind: "web", title: "A web page", words: ["website", "web page", "site", "page"], arg: "url" },
  { kind: "shortcut", title: "A folder or app shortcut", words: ["folder", "shortcut", "app shortcut", "folder shortcut"], arg: "path" },
];
export const DEFAULT_PIECES = ["clock", "rings", "song", "system", "tasks", "calendar", "cards", "weather"];

export const emptyLayout = (): HudLayoutState => ({ moved: {}, added: [], removed: [] });

export function parseLayout(raw: string | undefined | null): HudLayoutState {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<HudLayoutState>;
    const kinds = new Set(CATALOG.map((c) => c.kind).concat("rings" as WidgetKind));
    return {
      moved: v.moved && typeof v.moved === "object" ? v.moved : {},
      added: Array.isArray(v.added) ? v.added.filter((w) => w && typeof w.id === "string" && kinds.has(w.kind)).slice(0, MAX_WIDGETS) : [],
      removed: Array.isArray(v.removed) ? v.removed.filter((x) => typeof x === "string") : [],
    };
  } catch {
    return emptyLayout();
  }
}
export const encodeLayout = (s: HudLayoutState) => JSON.stringify(s);
export const posKey = (screen: number, id: string) => `${screen}|${id}`;

/** Kept on its monitor, at least the minimum size. */
export function clampPos(p: Pos, screen: { w: number; h: number }): Pos {
  const w = p.w !== undefined ? Math.max(MIN_W, Math.min(screen.w, p.w)) : undefined;
  const h = p.h !== undefined ? Math.max(MIN_H, Math.min(screen.h, p.h)) : undefined;
  const x = Math.max(0, Math.min(screen.w - (w ?? MIN_W), p.x));
  const y = Math.max(0, Math.min(screen.h - (h ?? MIN_H), p.y));
  return { x: Math.round(x), y: Math.round(y), ...(w !== undefined ? { w: Math.round(w) } : {}), ...(h !== undefined ? { h: Math.round(h) } : {}) };
}

export const movePiece = (s: HudLayoutState, screen: number, id: string, p: Pos): HudLayoutState => ({ ...s, moved: { ...s.moved, [posKey(screen, id)]: { ...s.moved[posKey(screen, id)], ...p } } });

export function addWidget(s: HudLayoutState, kind: WidgetKind, screen: number, arg?: string): { state: HudLayoutState; id: string } {
  // A default piece the owner removed comes back instead of a copy.
  if (DEFAULT_PIECES.includes(kind) && s.removed.includes(kind)) return { state: { ...s, removed: s.removed.filter((r) => r !== kind) }, id: kind };
  const n = s.added.filter((w) => w.kind === kind).length + 1;
  const id = `${kind}-${n}-${s.added.length + 1}`;
  const w: Widget = { id, kind, screen, ...(arg ? { arg: arg.slice(0, 300) } : {}) };
  return { state: { ...s, added: [...s.added, w].slice(-MAX_WIDGETS) }, id };
}

/** Takes a piece away: an added widget is deleted, a default piece is hidden (reset brings it back). */
export function removePiece(s: HudLayoutState, id: string): HudLayoutState {
  if (s.added.some((w) => w.id === id)) return { ...s, added: s.added.filter((w) => w.id !== id), moved: Object.fromEntries(Object.entries(s.moved).filter(([k]) => !k.endsWith(`|${id}`))) };
  return DEFAULT_PIECES.includes(id) && !s.removed.includes(id) ? { ...s, removed: [...s.removed, id] } : s;
}

/** The newest widget of a kind ("remove the weather"), or the default piece of that name. */
export function pieceOf(s: HudLayoutState, kind: WidgetKind): string | null {
  const added = [...s.added].reverse().find((w) => w.kind === kind);
  return added?.id ?? (DEFAULT_PIECES.includes(kind) && !s.removed.includes(kind) ? kind : null);
}

const norm = (t: string) => t.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9.:/\\ -]+/g, " ").replace(/\s+/g, " ").trim();
const URL_RE = /\b((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?)\b/i;
const PATH_RE = /\b([a-z]:\\[^"]+|downloads|documents|desktop|pictures|music|videos)\b/i;

/** What "add the weather to the HUD" or "pin reddit.com to the HUD" means. */
export function kindFromWords(text: string): { kind: WidgetKind; arg?: string } | null {
  const t = norm(text).replace(/\b(?:to|on|onto) (?:the|my) hud\b|\b(?:add|put|pin|show|place|stick|a|an|the|my|widget|please)\b/g, " ").replace(/\s+/g, " ").trim();
  const url = URL_RE.exec(t)?.[1];
  if (url && !/^\d+(\.\d+)*$/.test(url)) return { kind: "web", arg: /^https?:/.test(url) ? url : `https://${url}` };
  let best: { kind: WidgetKind; n: number } | null = null;
  for (const c of CATALOG) for (const w of c.words) if (` ${t} `.includes(` ${w} `) && (!best || w.length > best.n)) best = { kind: c.kind, n: w.length };
  if (!best) return null;
  if (best.kind === "shortcut") {
    const p = PATH_RE.exec(text)?.[1] ?? t.replace(/\b(?:folder|shortcut|app shortcut|folder shortcut|for|of)\b/g, " ").trim();
    return p ? { kind: "shortcut", arg: p } : null;
  }
  return { kind: best.kind };
}
