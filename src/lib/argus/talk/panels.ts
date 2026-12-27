// HUD panels beside Argus (owner's answer 8): the API every part of Omnex uses from the main window.
//   showPanel({ id, title, lines, ttlMs })  shows or updates a panel (same id = updated in place)
//   hidePanel(id)                           takes it away
// The companion window draws them (src/companion/HudPanels.tsx) only while Argus is the companion and the
// "HUD panels" setting is on; otherwise nothing shows and nothing breaks.
import { emit } from "@tauri-apps/api/event";
import { cleanPanel, HUD_EVENT, type Panel } from "./hud";
import { talk } from "./state";

export type { Panel } from "./hud";

export function showPanel(p: Partial<Panel> & { id: string }): void {
  const c = cleanPanel(p);
  if (c) void emit(HUD_EVENT, { panel: c }).catch(() => {});
}

export function hidePanel(id: string): void {
  void emit(HUD_EVENT, { hide: id }).catch(() => {});
}

/** A lesson step as a panel while Argus is out (lessons/card.ts lessonSay). */
export function lessonPanel(text: string): void {
  if (talk.argus && talk.s.panels) showPanel({ id: "lesson", title: "Lesson", lines: [text], ttlMs: 60000 });
}
