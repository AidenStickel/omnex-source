// Pill Tabs: the hover dropdowns under the hub pills (owner, 2026-12-27: "hover over each menu button … a drop down
// menu under the original button with the other pages"). One menu is open at a time. Opening waits OPEN_MS so a
// mouse passing over the bar opens nothing; closing waits CLOSE_MS so moving into the menu never closes it. While one
// menu is open, pointing at another pill switches at once.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Page } from "../Sidebar";
import type { PillPage } from "../../lib/pillHubs";
import { CAMERA_TAB } from "../../lib/camera/events";

export const OPEN_MS = 120;
export const CLOSE_MS = 250;

export function useHoverMenu() {
  const [open, setOpenNow] = useState<string | null>(null);
  const openRef = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const set = useCallback((k: string | null) => {
    openRef.current = k;
    setOpenNow(k);
  }, []);
  const clear = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  /** The pointer reached a pill or its menu. */
  const enter = useCallback((k: string) => {
    clear();
    if (openRef.current === k) return;
    if (openRef.current) set(k);
    else timer.current = window.setTimeout(() => set(k), OPEN_MS);
  }, [set]);
  /** The pointer left a pill and its menu. */
  const leave = useCallback(() => {
    clear();
    if (openRef.current) timer.current = window.setTimeout(() => set(null), CLOSE_MS);
  }, [set]);
  /** Open (or close with null) right away: keyboard, touch, a click on a page. */
  const now = useCallback((k: string | null) => {
    clear();
    set(k);
  }, [set]);
  useEffect(() => clear, []);
  return { open, enter, leave, now };
}

const sendCameraTab = (tab: string) => window.dispatchEvent(new CustomEvent(CAMERA_TAB, { detail: tab }));

/** Opens a page from the menu or the tabs. A Camera section is sent a few times while the page's file loads. */
export function openPillPage(p: Pick<PillPage, "id" | "sub">, onNavigate: (p: Page) => void) {
  onNavigate(p.id);
  const sub = p.sub;
  if (sub) for (const ms of [60, 450, 1500]) window.setTimeout(() => sendCameraTab(sub), ms);
}

/** The hub's gear: a Settings category opens already unfolded, or the Camera page's Settings tab. */
export function openGear(target: string, onNavigate: (p: Page) => void) {
  const [page, part] = target.split(":");
  if (page === "settings" && part) {
    try {
      const was: unknown = JSON.parse(localStorage.getItem("omnex.settingsOpen") || "[]");
      const list = Array.isArray(was) ? was.filter((x) => x !== part) : [];
      localStorage.setItem("omnex.settingsOpen", JSON.stringify([part, ...list]));
    } catch {
      // storage unavailable: Settings opens as it was
    }
    onNavigate("settings");
    return;
  }
  openPillPage({ id: page as Page, sub: part }, onNavigate);
}
