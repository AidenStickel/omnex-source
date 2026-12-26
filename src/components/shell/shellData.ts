// Redesign 2026-12: the data both menus share (M2 sectioned sidebar, M3 top bar + mega-menu). The places and
// their pages come from lib/places.ts; pinned pages, recent pages and the last page per place are remembered
// on this device (localStorage), so each computer keeps its own.
import { useCallback, useEffect, useState } from "react";
import { PLACES, placeOf, placeTabs, type Place, type PlaceTab } from "../../lib/places";
import type { Page } from "../Sidebar";

const PINNED_KEY = "omnex.device.pinned";
const RECENT_KEY = "omnex.device.recentPages";
const LAST_KEY = "omnex.device.placeLast";
export const DEFAULT_PINNED: Page[] = ["chat", "code", "voicecontrol", "companion"];

function read<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable: the menu still works, it just forgets */
  }
}

/** The places with the pages this mode shows. Developer tools join Settings when developer mode is on. */
export function shellPlaces(advanced: boolean, devMode: boolean): Place[] {
  return PLACES.map((p) => {
    const tabs: PlaceTab[] = placeTabs(p, advanced);
    if (p.key === "settings" && devMode) tabs.push({ id: "developer", label: "Developer tools", icon: "⌘" });
    return { ...p, tabs };
  });
}

/** The place a page lives in; Developer tools belong to Settings, ChatGPT to Chat. */
export function shellPlaceOf(page: Page): Place | undefined {
  if (page === "developer") return PLACES.find((p) => p.key === "settings");
  if (page === "chatgpt" || page === "messages") return PLACES.find((p) => p.key === "chat");
  return placeOf(page);
}

/** "AI Chat, Multi-AI +6": the hint under a place's name. */
export function placeHint(p: Place): string {
  const names = p.tabs.map((t) => t.label);
  return names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "");
}

const LABELS = new Map<string, string>(PLACES.flatMap((p) => p.tabs.map((t) => [t.id, t.label] as [string, string])));
LABELS.set("developer", "Developer tools");
LABELS.set("chatgpt", "ChatGPT");
export const pageLabel = (id: string) => LABELS.get(id) ?? id;
const GLYPHS = new Map<string, string>(PLACES.flatMap((p) => p.tabs.map((t) => [t.id, t.icon ?? p.icon] as [string, string])));
export const pageGlyph = (id: string) => GLYPHS.get(id) ?? "◈";

/** Pinned pages (Pinned section and the mega-menu); pin or unpin from a page row. */
export function usePinned() {
  const [pinned, setPinned] = useState<Page[]>(() => read<Page[]>(PINNED_KEY, DEFAULT_PINNED).filter((id) => LABELS.has(id)));
  const toggle = useCallback((id: Page) => {
    setPinned((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      write(PINNED_KEY, next);
      return next;
    });
  }, []);
  return { pinned, toggle };
}

/** The pages you opened last (newest first), and the last page you used in each place. */
export function useRecent(page: Page, max = 4) {
  const [recent, setRecent] = useState<Page[]>(() => read<Page[]>(RECENT_KEY, []));
  useEffect(() => {
    if (!LABELS.has(page)) return;
    setRecent((cur) => {
      const next = [page, ...cur.filter((x) => x !== page)].slice(0, 8);
      write(RECENT_KEY, next);
      return next;
    });
    const place = shellPlaceOf(page);
    if (place) write(LAST_KEY, { ...read<Record<string, string>>(LAST_KEY, {}), [place.key]: page });
  }, [page]);
  return recent.filter((x) => x !== page).slice(0, max);
}

/** Where clicking a place goes: the last page you used there, else its first page. */
export function placeTarget(p: Place): Page {
  const last = read<Record<string, string>>(LAST_KEY, {})[p.key] as Page | undefined;
  return last && p.tabs.some((t) => t.id === last) ? last : p.id;
}
