// Advanced camera calibration, ongoing (owner's answer 15): drift detection and the daily "next chapter". Drift: a
// chapter whose live accuracy fell 10+ points since it was calibrated, or whose camera or light changed, is listed in
// the dashboard with a button to recalibrate just that chapter (always), and with "when it would help" reminders a
// notification says so (at most weekly, the framework's rule). The next chapter: with reminders on, once a day,
// the chapter never calibrated yet (or calibrated longest ago) is suggested. Games keep feeding it meanwhile.
import { refreshReasons, suggestSection } from "../../../lib/calibrate/remind";
import { loadProgress, loadSettings } from "../../../lib/calibrate/store";
import { loadCameraTool } from "./cameraToolUi";

export interface Drift {
  section: string;
  title: string;
  reasons: string[];
}

/** Chapters that drifted since they were calibrated. */
export async function cameraDrift(): Promise<Drift[]> {
  const [s, ui] = await Promise.all([loadSettings(), loadCameraTool()]);
  const p = loadProgress(s.raw, ui.tool, s.profile);
  const sig = ui.signals ? await ui.signals() : { sections: {} };
  return ui.tool.sections
    .map((sec) => ({ section: sec.id, title: sec.title, reasons: refreshReasons(p.sections[sec.id] ?? null, { ...(sig.sections[sec.id] ?? {}), version: sig.version }) }))
    .filter((d) => d.reasons.length);
}

const NUDGE_KEY = "omnex.camera.nextChapterAt";

/** Once a day with reminders on: the next chapter to do. */
export async function nextChapterNudge(now = Date.now()) {
  const s = await loadSettings();
  if (s.remind !== "help") return;
  let last = 0;
  try {
    last = Number(localStorage.getItem(NUDGE_KEY)) || 0;
  } catch {
    last = 0;
  }
  if (now - last < 86_400_000) return;
  const ui = await loadCameraTool();
  const p = loadProgress(s.raw, ui.tool, s.profile);
  // Only while some chapter was never done (after that, drift reminders take over).
  if (ui.tool.sections.every((sec) => p.sections[sec.id])) return;
  const id = suggestSection(ui.tool, p);
  const sec = ui.tool.sections.find((x) => x.id === id);
  if (!sec) return;
  try {
    localStorage.setItem(NUDGE_KEY, String(now));
  } catch {
    // private mode
  }
  const { notifications } = await import("../../../lib/notify");
  await notifications.add("info", "Next camera chapter", `“${sec.title}” takes a few minutes and makes the camera read you better. Press “Calibrate camera” and pick it (stop any time).`);
}
