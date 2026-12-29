// Shared by the What's New tour (tourRun.ts) and guided lessons (lessons/run.ts), main window: open an Omnex page
// (and a Camera tab), find the element to show (a CSS selector, optionally the text it must contain), and send
// CRT Bot over to point at it on the screen.
import { invoke } from "@tauri-apps/api/core";
import { NAVIGATE } from "../api";
import { tell } from "./cmdKit";

/** Opens a page in the main window (bringing Omnex to the front) and, for the Camera page, a tab. */
export async function openPage(page?: string, tab?: string) {
  if (!page) return;
  await invoke("app_show_main", { page }).catch(() => {});
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));
  if (tab) {
    const { CAMERA_TAB } = await import("../camera/events");
    window.setTimeout(() => window.dispatchEvent(new CustomEvent(CAMERA_TAB, { detail: tab })), 120);
  }
}

/** The first visible element for the selector (and containing `text`, when given), or null. */
export function findEl(sel: string, text?: string): HTMLElement | null {
  let list: HTMLElement[];
  try {
    list = [...document.querySelectorAll<HTMLElement>(sel)];
  } catch {
    return null;
  }
  const t = text?.toLowerCase();
  return list.find((e) => e.offsetParent !== null && (!t || (e.textContent ?? "").toLowerCase().includes(t) || (e.getAttribute("aria-label") ?? "").toLowerCase().includes(t))) ?? null;
}

/** Waits up to ~1 s (12 tries) for the element to appear. `still` stops early when the caller moved on. */
export async function waitEl(sel: string, text?: string, still: () => boolean = () => true, tries = 12): Promise<HTMLElement | null> {
  for (let n = 0; n < tries; n++) {
    await new Promise((r) => window.setTimeout(r, 90));
    if (!still()) return null;
    const e = findEl(sel, text);
    if (e) return e;
  }
  return null;
}

/** Sends the companion over to point at an element's middle (screen coordinates). */
export async function pointAt(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    const pos = await w.innerPosition();
    const sf = await w.scaleFactor();
    tell("point", `${Math.round(pos.x + (r.left + r.width / 2) * sf)},${Math.round(pos.y + (r.top + r.height / 2) * sf)}`);
  } catch {
    tell("play", "pointing");
  }
}

/** Puts a box (the tour's spotlight, a lesson's ring) around an element, 6 px out. */
export function frame(box: HTMLElement, el: HTMLElement) {
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  const r = el.getBoundingClientRect();
  Object.assign(box.style, { display: "block", top: `${r.top - 6}px`, left: `${r.left - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
}
