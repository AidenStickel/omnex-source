// After an Omnex update (App.tsx, first launch of a new version): with the companion on, it offers a spoken
// What's New tour instead of opening the What's New tab (the tab still exists). The Companion page setting
// picks ask (default), start the tour by itself, or never (then the tab opens as before). In focus or game
// mode it holds the question until the mode ends. Loaded only after an update.
import { api } from "../api";
import { decodeCompanion } from "./settings";

/** True when the companion took over (the caller then skips opening the What's New tab). */
export async function companionTakesNews(): Promise<boolean> {
  const s = decodeCompanion(await api.settingsAll().catch(() => ({})));
  if (!s.on || s.whatsNew === "never") return false;
  const started = Date.now();
  const go = async (): Promise<void> => {
    const now = decodeCompanion(await api.settingsAll().catch(() => ({})));
    if (!now.on) return;
    if ((now.mode === "focus" || now.mode === "game") && Date.now() - started < 4 * 3600000) return void window.setTimeout(() => void go(), 30000);
    (await import("./tourRun")).offer(now.whatsNew === "auto").catch(() => {});
  };
  // The companion window and the voice need a few seconds after start-up.
  window.setTimeout(() => void go(), 6000);
  return true;
}
