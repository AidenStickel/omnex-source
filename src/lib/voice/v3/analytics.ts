// Voice extras: the Analytics sheet's numbers, from what the brain already logs (the run log `mistakes` and the
// day counts `days`). Ranges: today (by hour), 7 days and 30 days (by day), all time (by week). Understood
// first try, speed per step, top and most-failed commands, where answers came from, and goals.
// Pure functions, loaded with the sheet. Tests: tests/ui/voiceAnalytics.test.mjs.
import { dayKey, type Brain, type Mistake } from "./learning.ts";

export type Range = "today" | "7d" | "30d" | "all";
export const RANGES: { id: Range; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "all", label: "All time" },
];

export interface Bucket { start: number; end: number; label: string }
const DAY = 86_400_000;
const midnight = (at: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const addDays = (at: number, n: number) => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
};
const short = (at: number) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The first day anything was logged (for "all time"). */
export function firstDay(b: Brain, now = Date.now()): number {
  const keys = Object.keys(b.days).sort();
  const fromDays = keys.length ? new Date(`${keys[0]}T00:00:00`).getTime() : now;
  const fromLog = b.mistakes.length ? Math.min(...b.mistakes.map((m) => m.at)) : now;
  return midnight(Math.min(fromDays, fromLog, now));
}

/** The chart's bars for a range: 24 hours, 7 or 30 days, or weeks from the first day. */
export function buckets(range: Range, now = Date.now(), first = now): Bucket[] {
  const today = midnight(now);
  if (range === "today") return Array.from({ length: 24 }, (_, h) => ({ start: today + h * 3_600_000, end: today + (h + 1) * 3_600_000, label: String(h) }));
  if (range === "7d" || range === "30d") {
    const n = range === "7d" ? 7 : 30;
    return Array.from({ length: n }, (_, i) => {
      const start = addDays(today, i - n + 1);
      return { start, end: addDays(start, 1), label: short(start) };
    });
  }
  const start0 = midnight(Math.min(first, now));
  const weeks = Math.max(1, Math.floor((today - start0) / (7 * DAY)) + 1);
  return Array.from({ length: weeks }, (_, w) => {
    const start = addDays(start0, w * 7);
    return { start, end: addDays(start, 7), label: short(start) };
  });
}

const rangeStart = (b: Brain, range: Range, now: number) => (range === "all" ? firstDay(b, now) : buckets(range, now)[0].start);

/** Run-log entries in the range, oldest first. */
export const entriesIn = (b: Brain, range: Range, now = Date.now()): Mistake[] => {
  const from = rangeStart(b, range, now);
  return b.mistakes.filter((m) => m.at >= from && m.at <= now);
};

/** Right first time: ran, nobody said it was wrong afterwards, and it didn't need "Did you mean …?". */
export const firstTryOk = (m: Mistake) => !m.failed && m.fixed === undefined && m.via !== DID_YOU_MEAN;
/** The run after a "yes" to "Did you mean …?": the same utterance as the failed entry before it. */
export const DID_YOU_MEAN = "did you mean";

export interface Bar { label: string; total: number; ok: number; pct: number | null }
const pctOf = (ok: number, total: number) => (total ? Math.round((ok / total) * 100) : null);

/** Understood first try per bar: today from the run log (by hour); longer ranges from the day counts. */
export function firstTryChart(b: Brain, range: Range, now = Date.now()): Bar[] {
  const bs = buckets(range, now, firstDay(b, now));
  if (range === "today") {
    return bs.map((k) => {
      const es = b.mistakes.filter((m) => m.at >= k.start && m.at < k.end && m.via !== DID_YOU_MEAN);
      const ok = es.filter(firstTryOk).length;
      return { label: k.label, total: es.length, ok, pct: pctOf(ok, es.length) };
    });
  }
  return bs.map((k) => {
    let total = 0;
    let ok = 0;
    for (let d = k.start; d < k.end; d = addDays(d, 1)) {
      const s = b.days[dayKey(d)];
      if (s) (total += s.total), (ok += s.ok);
    }
    return { label: k.label, total, ok, pct: pctOf(ok, total) };
  });
}

/** The whole range's first-try share (null when nothing was said). */
export function firstTryPct(b: Brain, range: Range, now = Date.now()): number | null {
  const bars = firstTryChart(b, range, now);
  return pctOf(bars.reduce((s, x) => s + x.ok, 0), bars.reduce((s, x) => s + x.total, 0));
}

export interface StepStat { median: number | null; slowest: number | null; n: number }
export const STEPS = [
  { key: "hear", label: "Hearing" },
  { key: "understand", label: "Understanding" },
  { key: "act", label: "Acting" },
  { key: "speak", label: "Speaking" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, z) => a - z);
  return s[Math.floor((s.length - 1) / 2)];
};

/** Median and slowest time of each step (only entries that have that step's time). */
export function stepSpeed(entries: Mistake[]): Record<StepKey, StepStat> {
  const out = {} as Record<StepKey, StepStat>;
  STEPS.forEach((st, i) => {
    const xs = entries.map((m) => m.ms?.[i]).filter((x): x is number => typeof x === "number" && Number.isFinite(x));
    out[st.key] = { median: median(xs), slowest: xs.length ? Math.max(...xs) : null, n: xs.length };
  });
  return out;
}

const count = (xs: string[], n: number) => {
  const m = new Map<string, number>();
  for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].map(([text, k]) => ({ text, n: k })).sort((a, z) => z.n - a.n || a.text.localeCompare(z.text)).slice(0, n);
};

/** The commands that ran most (by what they did). */
export const topCommands = (entries: Mistake[], n = 5) => count(entries.filter((m) => !m.failed).map((m) => m.ran), n);
/** What was said that failed or was marked wrong most. */
export const mostFailed = (entries: Mistake[], n = 5) => count(entries.filter((m) => m.failed || m.fixed !== undefined).map((m) => m.heard.toLowerCase()), n);

export type Source = "builtin" | "synonym" | "learned" | "context" | "meaning" | "smallModel" | "homeAI" | "asked" | "unknown";
export const SOURCE_LABEL: Record<Source, string> = {
  builtin: "Built-in", synonym: "Synonym", learned: "Learned", context: "Context", meaning: "Meaning match", smallModel: "Small model", homeAI: "Home AI", asked: "Asked you", unknown: "Not recorded",
};

/** The ladder step (the run log's `via`) as one of the eight places an answer comes from. */
export function sourceOf(via: string | undefined): Source {
  const v = (via ?? "").trim();
  // Older entries (before voice extras) have no step recorded.
  if (!v) return "unknown";
  if (v === "asked" || v === DID_YOU_MEAN) return "asked";
  if (v === "synonym") return "synonym";
  if (v === "context") return "context";
  if (v === "meaning match") return "meaning";
  if (v === "small model") return "smallModel";
  if (/ AI$/.test(v)) return "homeAI";
  if (/^your (correction|phrasing)$/.test(v) || v === "made for this computer") return "learned";
  return "builtin";
}

/** How many commands that ran got their answer from each place. */
export function sources(entries: Mistake[]): Record<Source, number> {
  const out = Object.fromEntries(Object.keys(SOURCE_LABEL).map((k) => [k, 0])) as Record<Source, number>;
  for (const m of entries) if (!m.failed) out[sourceOf(m.via)]++;
  return out;
}

// ---------- goals ----------

export interface Goals { firstTry: number; builtinMs: number; homeAiMs: number }
export const GOALS_KEY = "device.voice.goals";
export const DEFAULT_GOALS: Goals = { firstTry: 95, builtinMs: 400, homeAiMs: 2000 };
const LIMIT: Record<keyof Goals, [number, number]> = { firstTry: [1, 100], builtinMs: [50, 10_000], homeAiMs: [100, 60_000] };

export function parseGoals(raw: string | undefined | null): Goals {
  let v: Record<string, unknown> = {};
  try {
    v = JSON.parse(raw || "{}") ?? {};
  } catch {
    v = {};
  }
  const out = { ...DEFAULT_GOALS };
  for (const k of Object.keys(LIMIT) as (keyof Goals)[]) {
    const x = Number(v[k]);
    if (v[k] !== undefined && Number.isFinite(x) && x >= LIMIT[k][0] && x <= LIMIT[k][1]) out[k] = Math.round(x);
  }
  return out;
}

export interface GoalRow { key: keyof Goals; label: string; goal: string; now: string; pct: number; met: boolean }
const total = (m: Mistake) => (m.ms && [0, 1, 2].every((i) => typeof m.ms![i] === "number") ? (m.ms[0] as number) + (m.ms[1] as number) + (m.ms[2] as number) : null);
const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)} s`;

/** Each goal with how close it is (0–100) for the range. */
export function goalProgress(b: Brain, g: Goals, range: Range, now = Date.now()): GoalRow[] {
  const es = entriesIn(b, range, now).filter((m) => !m.failed);
  const ft = firstTryPct(b, range, now);
  const speed = (src: Source) => median(es.filter((m) => sourceOf(m.via) === src).map(total).filter((x): x is number => x !== null));
  const under = (key: "builtinMs" | "homeAiMs", label: string, cur: number | null): GoalRow => ({
    key, label, goal: `under ${secs(g[key])}`, now: cur === null ? "no data yet" : secs(cur),
    pct: cur === null ? 0 : cur <= g[key] ? 100 : Math.round((g[key] / cur) * 100), met: cur !== null && cur <= g[key],
  });
  return [
    { key: "firstTry", label: "Understood first try", goal: `${g.firstTry}%`, now: ft === null ? "no data yet" : `${ft}%`, pct: ft === null ? 0 : Math.min(100, Math.round((ft / g.firstTry) * 100)), met: ft !== null && ft >= g.firstTry },
    under("builtinMs", "Built-in commands", speed("builtin")),
    under("homeAiMs", "Home AI answers", speed("homeAI")),
  ];
}
