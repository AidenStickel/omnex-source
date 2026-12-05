// 5.12: window events between the app shell (App.tsx) and pages.

/** Ctrl+B on Chat or Code: hide or show that page's own side panel. */
export const TOGGLE_SIDE_PANEL = "omnex:toggle-side-panel";
/** Ctrl+Alt+A: a mounted account switcher toggles and sets `detail.handled`. */
export const OPEN_SWITCHER = "omnex:open-switcher";
/** A short in-app toast: detail `{ title, body }`. Shown by the notification center, not stored. */
export const LOCAL_TOAST = "omnex:toast";

export function toast(title: string, body = ""): void {
  window.dispatchEvent(new CustomEvent(LOCAL_TOAST, { detail: { title, body } }));
}
