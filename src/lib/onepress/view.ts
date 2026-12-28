// One-press local AI setup: plain helpers for the panel (no React, no Tauri). Tests: tests/ui/onePress.test.mjs.
import type { Action, Choices, FeatureKey, Item, Plan, Run, Specs, Step } from "./types.ts";

export const FEATURE_ORDER: FeatureKey[] = ["quick", "smart", "coding", "hearing", "voice", "vision", "embed", "image", "knowledge"];

/** 3.4 GB, 612 MB (binary units, like the Rust side). */
export function gb(mb: number): string {
  if (!Number.isFinite(mb) || mb <= 0) return "0 MB";
  if (mb >= 10_240) return `${Math.round(mb / 1024)} GB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

/** The "what this PC has" lines. */
export function specLines(s: Specs): { label: string; value: string }[] {
  const card = s.unified
    ? `${s.gpu || "Apple silicon"} · shares ${gb(s.ramMb)} · ${s.backend}`
    : s.vramMb > 0
      ? `${s.gpu} · ${gb(s.vramMb)} · ${s.backend}${s.vramOthersMb > 0 ? ` · ${gb(s.vramOthersMb)} used by other programs now` : ""}`
      : "None found: models run on the processor";
  const drives = s.drives.filter((d) => !d.removable || s.drives.length === 1).map((d) => `${d.mount} ${gb(d.freeMb)} free`).join(" · ");
  return [
    { label: "Processor", value: `${s.cpu || "Unknown"}${s.cores ? ` (${s.cores} threads)` : ""}` },
    { label: "Memory", value: gb(s.ramMb) },
    { label: "Graphics", value: card },
    { label: "Drives", value: drives || "Unknown" },
    { label: "System", value: s.os || "Unknown" },
    { label: "Ollama models", value: s.ollamaDir ? `${s.ollamaDir}${s.ollamaUp ? "" : " (Ollama isn't running)"}` : "Ollama not found" },
  ];
}

const ACTION_LABEL: Record<Action, string> = { keep: "Keep", install: "Download", switch: "Switch", reuse: "Reuse", guide: "Manual step", skip: "Skip" };
export const actionLabel = (a: Action) => ACTION_LABEL[a] ?? a;

/** A short line for a checklist row: "Download 19 GB · replaces Qwen3 8B". */
export function rowLine(i: Item): string {
  const parts: string[] = [actionLabel(i.action)];
  if (i.downloadMb > 0) parts[0] += ` ${gb(i.downloadMb)}`;
  if (i.current && i.pick && i.current !== i.pick.id && i.action !== "keep") parts.push(`replaces ${i.currentName ?? i.current}`);
  return parts.join(" · ");
}

/** Untick or tick a feature (the owner's checklist). */
export function toggle(off: FeatureKey[], f: FeatureKey): FeatureKey[] {
  return off.includes(f) ? off.filter((x) => x !== f) : [...off, f].sort((a, b) => FEATURE_ORDER.indexOf(a) - FEATURE_ORDER.indexOf(b));
}

/** "7 of 9 features · 115 GB to download · budget 240 GB". */
export function summary(p: Plan): string {
  const on = p.items.filter((i) => i.enabled).length;
  const changes = p.items.filter((i) => i.enabled && i.pick && i.action !== "keep" && i.action !== "skip").length;
  return `${on} of ${p.items.length} features · ${changes ? `${changes} to change` : "nothing to change"} · ${p.totalMb > 0 ? `${gb(p.totalMb)} to download` : "nothing to download"} · budget ${gb(p.budgetMb)}`;
}

export const overBudget = (p: Plan) => p.totalMb > p.budgetMb || p.dests.some((d) => !d.ok);

/** Whether pressing "Install and set up" would do anything. */
export function hasWork(p: Plan): boolean {
  return p.items.some((i) => i.enabled && i.pick && (i.action !== "keep" || i.writes.length > 0));
}

/** The choices to send: drop deletions the plan no longer offers. */
export function choicesFor(off: FeatureKey[], budgetGb: number | null, drive: string | null, del: string[], p: Plan | null): Choices {
  const offered = new Set((p?.deletable ?? []).map((d) => d.tag));
  return { off, budgetGb, drive, delete: del.filter((t) => offered.has(t)) };
}

const STEP_MARK: Record<Step["status"], string> = { waiting: "·", working: "…", done: "✓", swapped: "⇄", skipped: "–", failed: "✗" };
export const stepMark = (s: Step["status"]) => STEP_MARK[s] ?? "·";

/** The run's progress as a text bar with an ETA (owner's rule: every task shows one). */
export function progress(r: Run, now: number): { done: number; total: number; pct: number; bar: string; eta: string } {
  const steps = r.steps.filter((s) => s.feature);
  const total = steps.length;
  const done = steps.filter((s) => ["done", "swapped", "skipped", "failed"].includes(s.status)).length;
  const pct = total ? Math.round((done / total) * 100) : r.status === "running" ? 0 : 100;
  const width = 20;
  const fill = Math.round((pct / 100) * width);
  const bar = `[${"#".repeat(fill)}${"-".repeat(width - fill)}] ${pct}%`;
  let eta = "";
  if (r.status === "running" && done > 0 && done < total) {
    const per = (now - r.at) / done;
    eta = `about ${duration(per * (total - done))} left`;
  } else if (r.status === "running") eta = "working out the time left";
  return { done, total, pct, bar, eta };
}

export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

/** "Done: 7 set up, 1 swapped after the real test, 1 needs a look." */
export function runSummary(r: Run): string {
  const steps = r.steps.filter((s) => s.feature);
  const ok = steps.filter((s) => s.status === "done").length;
  const sw = steps.filter((s) => s.status === "swapped").length;
  const bad = steps.filter((s) => s.status === "failed").length;
  if (r.status === "running") return "Setting up…";
  const parts = [`${ok} set up`];
  if (sw) parts.push(`${sw} swapped after the real test`);
  if (bad) parts.push(`${bad} need${bad === 1 ? "s" : ""} a look`);
  return `${r.status === "done" ? "Done" : r.status === "partly" ? "Partly done" : "Didn't finish"}: ${parts.join(", ")}.`;
}

/** Speed class in words. */
export const SPEED_WORDS: Record<string, string> = { instant: "Instant", fast: "Fast", ok: "Usable", slow: "Slow" };
export const speedWord = (c: string) => SPEED_WORDS[c] ?? c;

/** Budget choices for the picker (GB): a few round numbers up to the drive's free space. */
export function budgetChoices(freeMb: number): number[] {
  const freeGb = Math.floor(freeMb / 1024);
  return [10, 25, 50, 100, 200, 400, 800, 1600].filter((g) => g < freeGb).concat(freeGb > 0 ? [freeGb] : []);
}
