// Loading and saving learned voice commands and the scan's saved review (Rust: src-tauri/src/voice_scan/
// commands.rs). The list lives in its own table, so there is no count limit.
import { invoke } from "@tauri-apps/api/core";
import { mergeImported, parseLearned, type Candidate, type LearnedStore, type ReviewItem, type ScanJob, type ScanReport } from "./learned.ts";

/** Every learned command, checked (moved in from the old setting the first time). */
export async function loadLearned(): Promise<LearnedStore> {
  return parseLearned(await invoke<string>("voice_learned_get"));
}

/** Replaces the whole list. */
export const saveLearned = (store: LearnedStore) => invoke<number>("voice_learned_save", { store: JSON.stringify(store) });
export const setLearnedOnMany = (phrases: string[], on: boolean) => invoke<number>("voice_learned_set_on", { phrases, on });
export const removeLearnedMany = (phrases: string[]) => invoke<number>("voice_learned_remove", { phrases });
/** Saves the list to a JSON file the owner picks; the path, or null when cancelled. */
export const exportLearned = () => invoke<string | null>("voice_learned_export");

/** Adds commands from a JSON file the owner picks (all switched off). Null when cancelled. */
export async function importLearned(store: LearnedStore): Promise<{ store: LearnedStore; added: number } | null> {
  const text = await invoke<string | null>("voice_learned_import_pick");
  if (text === null) return null;
  const imported = parseLearned(text);
  if (!imported.commands.length) throw new Error("That file has no voice commands Omnex can use.");
  const merged = mergeImported(store, imported);
  if (merged.added) await saveLearned(merged.store);
  return merged;
}

// ---------- the review kept between windows ----------

export interface PendingReview {
  v: 1;
  report: ScanReport;
  items: ReviewItem[];
  /** When the scan ran. */
  at: number;
}

export function parsePending(raw: string | null | undefined): PendingReview | null {
  try {
    const v = JSON.parse(raw || "null");
    if (!v || v.v !== 1 || !v.report || !Array.isArray(v.report.targets) || !Array.isArray(v.items)) return null;
    return { v: 1, report: v.report, items: v.items, at: typeof v.at === "number" ? v.at : 0 };
  } catch {
    return null;
  }
}

export const getPending = async () => parsePending(await invoke<string | null>("voice_scan_pending_get"));
export const putPending = (p: PendingReview) => invoke<void>("voice_scan_pending_put", { review: JSON.stringify(p) });
/** Forgets the saved review; with `job`, also the AI job and its suggestions. */
export const discardPending = (job: boolean) => invoke<void>("voice_scan_discard", { job });

// ---------- the AI job ----------

export const scanNow = (known: string[], more: boolean, useAi = true) => invoke<ScanReport>("voice_commands_scan", { known, useAi, more });
export const jobStatus = () => invoke<ScanJob | null>("voice_scan_job_status");
export const jobControl = (action: "pause" | "resume" | "stop") => invoke<ScanJob | null>("voice_scan_job_control", { action });
export const jobResults = () => invoke<Candidate[]>("voice_scan_job_results");

/** Whether the job may still add suggestions. */
export const jobActive = (j: ScanJob | null | undefined) => !!j && (j.status === "running" || j.status === "paused");

/** A text progress bar: █ for done, ░ for left. */
export function bar(done: number, total: number, width = 20): string {
  const n = total > 0 ? Math.max(0, Math.min(width, Math.round((done / total) * width))) : 0;
  return `${"█".repeat(n)}${"░".repeat(width - n)}`;
}

/** "about 3 min left", "about 40 s left" ("" when unknown). */
export function etaText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || ms <= 0) return "";
  const s = Math.round(ms / 1000);
  if (s < 90) return `about ${Math.max(1, s)} s left`;
  const m = Math.round(s / 60);
  return m < 90 ? `about ${m} min left` : `about ${Math.round((m / 60) * 10) / 10} h left`;
}

