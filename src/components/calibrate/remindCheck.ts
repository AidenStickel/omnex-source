// Calibration reminders ("when it would help", owner's answer 2): loaded only with that setting on, a few
// minutes after start. For each tool and the active person: if a calibrated section needs a refresh (the setup
// changed, accuracy dropped, a big update) and no reminder went out this week, one notification says why.
import { notifications } from "../../lib/notify";
import { refreshReasons, shouldRemind } from "../../lib/calibrate/remind";
import { loadProgress, loadSettings, saveProgress } from "../../lib/calibrate/store";
import { TOOL_LOADERS, TOOL_TITLES } from "../../lib/calibrate/tools";

export async function checkReminders(now = Date.now()) {
  const s = await loadSettings();
  if (s.remind !== "help") return;
  for (const [id, load] of Object.entries(TOOL_LOADERS)) {
    try {
      const ui = await load();
      const p = loadProgress(s.raw, ui.tool, s.profile);
      if (!Object.keys(p.sections).length) continue;
      const sig = ui.signals ? await ui.signals() : { sections: {} };
      const reasons = [...new Set(ui.tool.sections.flatMap((sec) => refreshReasons(p.sections[sec.id] ?? null, { ...sig.sections[sec.id], version: sig.version })))];
      if (!shouldRemind(s.remind, p, reasons, now)) continue;
      await notifications.add("info", `${TOOL_TITLES[id] ?? "Calibrate"} would help`, `${reasons.join(" ")} Press “${TOOL_TITLES[id] ?? "Calibrate"}” to refresh it (a few minutes; stop any time).`);
      await saveProgress({ ...p, remindedAt: now });
    } catch {
      // a tool that can't load is skipped
    }
  }
}
