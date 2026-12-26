// Companion Part 1c, how status looks on the character (pure): the progress sign it holds while a job runs, the
// working animation while a code session or agent runs, and the reactions to usage. One table maps each character
// to its working animation: every one uses an existing state now; when CRT Bot gets its own "typing" animation it
// changes here only. Tests: tests/ui/companionStatus.test.mjs.
import type { CharacterId, StateId } from "./types.ts";
import { running, took, type Snap } from "./statusFmt.ts";

/** The animation it plays while a code session or agent works (an existing state for now). */
export const WORK_STATE: Record<CharacterId, StateId> = { vio: "thinking", axolotl: "thinking", cube: "thinking", crt: "thinking" };

/** Reactions to usage: sweating near a limit, worried at the first threshold, a cheer at a reset. */
export const USAGE_REACT: Record<string, StateId | null> = { relaxed: null, worried: "worried", sweating: "worried", cheer: "excited" };

/** The sign while a job runs: its label and % (or how long it has run when there's no %). */
export function progressSign(s: Snap): { label: string; pct: number | null; text: string } | null {
  const j = s.jobs.filter(running).sort((a, b) => (a.pct === null ? 1 : 0) - (b.pct === null ? 1 : 0))[0];
  if (!j) return null;
  const label = j.kind === "improve" ? "Improve" : j.kind === "build" ? "Build itself" : j.title.slice(0, 18);
  const pct = j.pct === null ? null : Math.max(0, Math.min(100, Math.round(j.pct)));
  // Rounded to 5 minutes, so the sign isn't redrawn every check.
  const text = pct !== null ? `${pct}%` : j.since ? took(Math.floor((s.at - j.since) / 300000) * 300000 || 60000) : "…";
  return { label, pct, text };
}

/** A code session, an outside Claude Code / Codex session or Build itself is working. */
export const workingNow = (s: Snap) => s.jobs.some((j) => running(j) && (j.kind === "code" || j.kind === "agent" || j.kind === "build"));
