// Voice Studio: takes and their auto-check (tests: tests/ui/voiceStudioTakes.test.mjs).
// The backend measures each take (length, loudness, silence, clipping; src-tauri/src/voice_studio/wav.rs) and
// passes on the Orpheus voice check headers; these rules turn that into pass/fail, reasons and a score.
import type { Expect, LineSettings } from "./delivery.ts";

export interface TakeMetrics {
  seconds: number;
  meanDb: number;
  peakDb: number;
  /** Share of 20 ms windows below -45 dBFS. */
  silenceRatio: number;
  /** Share of samples at full scale. */
  clipped: number;
  /** Orpheus's own voice check (x-gate): true passed, false failed, null not run. */
  gateOk?: boolean | null;
  gateAttempts?: number;
}

export interface TakeCheck {
  ok: boolean;
  score: number;
  reasons: string[];
}

export type TakeMode = "pick" | "best";
export const DEFAULT_TAKES = { count: 3, maxTries: 4 };

const TAG = /<\w+>/g;

/** About how long a line should take: 2.7 words a second at speed 1, plus tags and pauses. */
export function expectedSeconds(text: string, s: LineSettings): number {
  const tags = (text.match(TAG) ?? []).length;
  const words = text.replace(TAG, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return words / (2.7 * s.speed) + tags * 0.6 + s.pauseBefore + s.pauseAfter + 0.3;
}

export function checkTake(m: TakeMetrics, line: { text: string; settings: LineSettings; expect: Expect }): TakeCheck {
  const reasons: string[] = [];
  let score = 100;
  const exp = Math.max(0.6, expectedSeconds(line.text, line.settings));
  const ratio = m.seconds / exp;
  const fail = (why: string, cost: number) => { reasons.push(why); score -= cost; };
  if (ratio < 0.45) fail("Too short: it may be cut off.", 40);
  else if (line.expect.pace === "slow" && ratio < 0.9) fail("Not slow enough for the direction.", 20);
  if (ratio > 2.2) fail("Too long: slow, rambling or extra words.", 30);
  else if (line.expect.pace === "fast" && ratio > 1.1) fail("Not fast enough for the direction.", 20);
  if (m.silenceRatio > 0.5) fail("Mostly silence.", 35);
  if (m.meanDb < -30 && line.expect.loudness !== "quiet") fail("Too quiet: it may be whispered or mumbled.", 30);
  if (line.expect.loudness === "quiet" && m.meanDb > -22) fail("Not quiet enough for a whisper.", 15);
  if (line.expect.loudness === "loud" && m.meanDb < -22) fail("Not loud enough for shouting.", 15);
  if (m.clipped > 0.001 || m.peakDb >= -0.1) fail("Distorted: the audio clips.", 20);
  if (m.gateOk === false) fail("Failed the voice check (the voice drifted, rushed or mumbled).", 25);
  score -= Math.abs(Math.log2(Math.max(ratio, 0.01))) * 15 + Math.min(m.silenceRatio, 1) * 30;
  return { ok: reasons.length === 0, score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}

/** Orpheus's x-gate log: one entry per attempt per sentence; each sentence's last attempt decides. */
export function parseGate(gate: string | null | undefined, attempts: string | null | undefined): { ok: boolean | null; attempts: number } {
  const n = Math.max(1, Number.parseInt(attempts ?? "", 10) || 1);
  let log: unknown;
  try { log = JSON.parse(gate ?? ""); } catch { return { ok: null, attempts: n }; }
  if (!Array.isArray(log) || !log.length) return { ok: null, attempts: n };
  const finals: unknown[] = [];
  log.forEach((e, i) => {
    const next = log[i + 1] as { attempt?: number } | undefined;
    if (!next || next.attempt === 1) finals.push((e as { ok?: unknown })?.ok);
  });
  if (finals.some((x) => typeof x !== "boolean")) return { ok: null, attempts: n };
  return { ok: finals.every((x) => x === true), attempts: n };
}

/** "pick": make `count` takes and let you choose. "best": retry until one passes (or the try limit). */
export function nextTakeStep(mode: TakeMode, checks: { ok: boolean }[], o = DEFAULT_TAKES): "generate" | "done" {
  if (mode === "pick") return checks.length < o.count ? "generate" : "done";
  if (checks.some((c) => c.ok)) return "done";
  return checks.length < o.maxTries ? "generate" : "done";
}

export function pickBest<T extends { check: { ok: boolean; score: number } }>(takes: T[]): T | null {
  if (!takes.length) return null;
  const passed = takes.filter((t) => t.check.ok);
  const pool = passed.length ? passed : takes;
  return pool.reduce((a, b) => (b.check.score > a.check.score ? b : a));
}
