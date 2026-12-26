// Calibration framework: "needs a refresh" per section and the reminders setting (owner's answer 2): "when it
// would help" (the setup changed, accuracy dropped, a big Omnex update; at most once a week) or "never" (the
// default: only when the button is pressed). Also the "one section a day" pick. Pure.
// Tests: tests/ui/calibrate.test.mjs.
import type { CalTool, Progress, SectionMeta } from "./types.ts";

export type RemindPick = "never" | "help";
export const WEEK_MS = 7 * 86_400_000;
/** Points of accuracy that count as a drop. */
export const DROP_POINTS = 10;

export const parseRemind = (v: string | undefined): RemindPick => (v === "help" ? "help" : "never");

const minor = (v: string) => v.split(".").slice(0, 2).join(".");

/** Why a section should be calibrated again (empty when it's fine or was never calibrated). */
export function refreshReasons(meta: SectionMeta | null, now: { fingerprint?: string; metric?: number | null; version?: string }): string[] {
  if (!meta) return [];
  const out: string[] = [];
  if (now.fingerprint !== undefined && meta.fingerprint && now.fingerprint !== meta.fingerprint) out.push("The setup changed since the last calibration.");
  if (typeof now.metric === "number" && meta.metric !== null && meta.metric - now.metric >= DROP_POINTS) out.push(`Accuracy dropped: ${Math.round(meta.metric)}% → ${Math.round(now.metric)}%.`);
  if (now.version && meta.version && minor(now.version) !== minor(meta.version)) out.push("Omnex had a big update since the last calibration.");
  return out;
}

/** Ask by itself only with "when it would help", only for a reason, and at most once a week. */
export const shouldRemind = (pick: RemindPick, p: Progress, reasons: string[], now: number): boolean => pick === "help" && reasons.length > 0 && now - p.remindedAt >= WEEK_MS;

/** Today's pick: a section never calibrated, else the one calibrated longest ago. */
export function suggestSection(tool: CalTool, p: Progress): string | null {
  const never = tool.sections.find((s) => !p.sections[s.id]);
  if (never) return never.id;
  let best: string | null = null;
  let at = Infinity;
  for (const s of tool.sections) if (p.sections[s.id].lastAt < at) (at = p.sections[s.id].lastAt), (best = s.id);
  return best;
}

/** "3 days ago" for "last calibrated". */
export function ago(at: number, now: number): string {
  if (!at) return "never";
  const m = Math.round((now - at) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "an hour ago" : `${h} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
