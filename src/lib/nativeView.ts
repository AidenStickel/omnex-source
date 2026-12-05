// 5.12: Slack and ChatGPT pages show a native child webview over a placeholder div. A native view
// always sits on top of the page, so it steps aside while an Omnex overlay (palette, dialogs,
// notifications, tour, the Menu) is open, and follows the placeholder when only its position changes
// (an error line or banner above it). A cheap check every 250 ms; no LLM, no backend calls unless
// something changed.
import { useEffect, type RefObject } from "react";

export const OVERLAY_SELECTOR = ".modal-backdrop, .tour, .notif-panel, .palette, .cx-float-menu, .cx-sheet-scrim";

export function useNativeViewTracking(view: RefObject<HTMLElement | null>, place: () => void, hide: () => void): void {
  useEffect(() => {
    let covered = false;
    let last = "";
    const rectKey = () => {
      const r = view.current?.getBoundingClientRect();
      return r ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}` : "";
    };
    last = rectKey();
    const t = window.setInterval(() => {
      const over = !!document.querySelector(OVERLAY_SELECTOR);
      if (over) {
        if (!covered) hide();
        covered = true;
        return;
      }
      const k = rectKey();
      if (covered || k !== last) place();
      covered = false;
      last = k;
    }, 250);
    return () => window.clearInterval(t);
  }, [view, place, hide]);
}
