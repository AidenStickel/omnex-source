// Fast Brain step 1, Task 1: the speed meter. Time to first word = from the end of what the owner said to the first
// sound of Argus's reply (a filler like "Let me check." counts: it is what the owner hears). Commands keep it in the
// run log (`firstWordMs`, turnLog.ts); spoken answers from the conversation brain, which have no run-log line, keep
// it in a short list on this computer. Shown on the Analytics sheet; "Argus, speed check" reads it out.
// Pure apart from the list's storage. Tests: tests/ui/voiceSpeed.test.mjs.

/** Answers that aren't commands (this computer only, the last 200). */
export const FIRST_WORDS_KEY = "omnex.voice.firstWords";
/** Longer than this is not a reply to what was just said (a later notice). */
export const MAX_FIRST_WORD_MS = 15000;

export interface SpeedRun { ms?: (number | null)[]; firstWordMs?: number | null; via?: string }
export interface SpeedSummary { p50: number | null; p90: number | null; n: number; byVia: Record<string, { p50: number | null; n: number }> }

/** Speech end → first audio, or null when there was no sound or it is too late to be the reply. */
export function firstWordMs(t: { speechEndAt: number; firstAudioAt: number | null }): number | null {
  if (t.firstAudioAt === null || !t.speechEndAt || t.firstAudioAt < t.speechEndAt) return null;
  const ms = Math.round(t.firstAudioAt - t.speechEndAt);
  return ms <= MAX_FIRST_WORD_MS ? ms : null;
}

/** The p-th percentile (0–1) with linear steps between values, or null for none. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const r = (s.length - 1) * p;
  const lo = Math.floor(r);
  return Math.round(s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (r - lo));
}

/** "built-in, several" counts as built-in; no source means an answer. */
const viaOf = (v: string | undefined) => (!v ? "answer" : /^built-in/.test(v) ? "built-in" : v);

export function speedSummary(runs: SpeedRun[]): SpeedSummary {
  const got = runs.filter((r): r is SpeedRun & { firstWordMs: number } => typeof r.firstWordMs === "number" && Number.isFinite(r.firstWordMs));
  const vals = got.map((r) => r.firstWordMs);
  const groups: Record<string, number[]> = {};
  for (const r of got) (groups[viaOf(r.via)] ??= []).push(r.firstWordMs);
  const byVia = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, { p50: percentile(v, 0.5), n: v.length }]));
  return { p50: percentile(vals, 0.5), p90: percentile(vals, 0.9), n: vals.length, byVia };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`;

/** What "speed check" says. */
export function speedLine(s: SpeedSummary): string {
  if (!s.n || s.p50 === null || s.p90 === null) return "I haven't timed any replies yet. Ask me something and try again.";
  return `My first word comes ${secs(s.p50)} after you stop talking, and within ${secs(s.p90)} nine times out of ten, over ${s.n} ${s.n === 1 ? "reply" : "replies"}.`;
}

/** Answers kept on this computer (newest last). */
export function answerSamples(): SpeedRun[] {
  try {
    const v = JSON.parse(localStorage.getItem(FIRST_WORDS_KEY) || "[]") as unknown;
    return Array.isArray(v) ? (v as SpeedRun[]).filter((r) => r && typeof r.firstWordMs === "number") : [];
  } catch {
    return [];
  }
}
