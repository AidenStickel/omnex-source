// Redesign 2026-12: drag the M2 sidebar's right edge to make it narrower or wider. Below SNAP it snaps to the
// icon rail; it never grows past MAX. The width is remembered on this device; double-click the edge resets it;
// the edge is a focusable separator, so the arrow keys resize it too (Shift for bigger steps).
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export const SIDE_DEFAULT = 244;
export const SIDE_MIN = 184;
export const SIDE_MAX = 420;
export const SIDE_SNAP = 150;
export const RAIL_W = 56;
const KEY = "omnex.device.sideWidth";

export function clampWidth(w: number): number {
  return Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)));
}

function saved(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isFinite(n) && n > 0 ? clampWidth(n) : SIDE_DEFAULT;
  } catch {
    return SIDE_DEFAULT;
  }
}

/**
 * `rail` and `setRail` are the app's collapse state (Ctrl+B, omnex.menuCollapsed), so the keyboard, the
 * collapse button and the drag all agree.
 */
export function useSideWidth(rail: boolean, setRail: (on: boolean) => void) {
  const [width, setWidth] = useState(saved);
  const [dragging, setDragging] = useState(false);
  const live = useRef({ rail, width });
  live.current = { rail, width };
  useEffect(() => {
    try {
      localStorage.setItem(KEY, String(width));
    } catch {
      /* storage unavailable */
    }
  }, [width]);

  const apply = useCallback(
    (w: number) => {
      if (w < SIDE_SNAP) {
        if (!live.current.rail) setRail(true);
        return;
      }
      if (live.current.rail) setRail(false);
      setWidth(clampWidth(w));
    },
    [setRail],
  );

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const left = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().left;
    setDragging(true);
    document.documentElement.classList.add("shell-resizing");
    const move = (ev: globalThis.PointerEvent) => apply(ev.clientX - left);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.documentElement.classList.remove("shell-resizing");
      setDragging(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16;
    const now = live.current.rail ? RAIL_W : live.current.width;
    if (e.key === "ArrowLeft") apply(now - step);
    else if (e.key === "ArrowRight") apply(live.current.rail ? SIDE_MIN : now + step);
    else if (e.key === "Home") apply(SIDE_MIN);
    else if (e.key === "End") apply(SIDE_MAX);
    else if (e.key === "Enter") reset();
    else return;
    e.preventDefault();
  };

  const reset = () => {
    if (live.current.rail) setRail(false);
    setWidth(SIDE_DEFAULT);
  };

  const shown = rail ? RAIL_W : width;
  const handle = {
    role: "separator",
    "aria-orientation": "vertical" as const,
    "aria-label": "Resize the menu",
    "aria-valuenow": shown,
    "aria-valuemin": RAIL_W,
    "aria-valuemax": SIDE_MAX,
    "aria-valuetext": rail ? "Icons only" : `${shown} pixels wide`,
    tabIndex: 0,
    title: "Drag to resize · double-click to reset · narrow it to show icons only",
    onPointerDown,
    onKeyDown,
    onDoubleClick: reset,
  };
  return { width: shown, dragging, handle };
}
