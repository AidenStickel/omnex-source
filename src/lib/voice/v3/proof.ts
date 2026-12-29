// Voice meaning ladder: showing that it gets smarter, and what it learned (spec section F).
// - Every learned meaning with where it came from (your correction, an AI answer, watching you, practice).
// - The smartness trend, week by week from the first use: % understood first try, mistakes, learned wordings.
// - The weekly recap: "This week: 23 new wordings, 94% understood first try (was 81%)." once a week.
// Pure functions on the brain. Tests: tests/ui/voiceTrain.test.mjs.
import { describeStep, type Step } from "../commands.ts";
import type { Brain } from "./learning.ts";
import type { Example } from "./meaning.ts";

export type MeaningSource = "your correction" | "AI answer" | "watching you" | "practice";
export interface MeaningRow { kind: "correction" | "phrasing" | "quiz"; said: string; means: string; source: MeaningSource }

const describe = (steps: Step[]) => steps.map(describeStep).join(", then ");

/** Every meaning it learned, newest first (blocked or not-yet-ready phrasings left out). */
export function learnedMeanings(b: Brain, quiz: Example[]): MeaningRow[] {
  const rows: MeaningRow[] = [];
  for (const c of [...b.corrections].reverse()) rows.push({ kind: "correction", said: c.heard, means: `“${c.meant}”`, source: "your correction" });
  for (const p of [...b.phrasings].reverse()) if (!p.blocked && p.n >= 2 && p.steps.length) rows.push({ kind: "phrasing", said: p.said, means: describe(p.steps), source: p.source === "watch" ? "watching you" : "AI answer" });
  for (const q of [...quiz].reverse()) rows.push({ kind: "quiz", said: q.phrase, means: describe(q.steps), source: "practice" });
  return rows;
}

const DAY = 86_400_000;
const dayStart = (key: string) => new Date(`${key}T00:00:00`).getTime();

export interface WeekStat { start: number; label: string; total: number; firstTry: number | null; mistakes: number; learned: number }

/** Week by week from the first day with commands (up to `max` weeks, oldest first). */
export function weekStats(b: Brain, now = Date.now(), max = 8): WeekStat[] {
  const keys = Object.keys(b.days).sort();
  if (!keys.length) return [];
  const first = dayStart(keys[0]);
  const weeks = Math.floor((now - first) / (7 * DAY)) + 1;
  const out: WeekStat[] = [];
  for (let w = Math.max(0, weeks - max); w < weeks; w++) {
    const start = first + w * 7 * DAY;
    const end = start + 7 * DAY;
    let total = 0;
    let ok = 0;
    let mistakes = 0;
    for (const k of keys) {
      const t = dayStart(k);
      if (t < start || t >= end) continue;
      const d = b.days[k];
      total += d.total;
      ok += d.ok;
      mistakes += (d.wrong ?? 0) + d.notFound + d.unsure;
    }
    const learned = (b.teach?.learned ?? []).filter((n) => n.at >= start && n.at < end).reduce((s, n) => s + (n.n ?? 1), 0);
    const label = new Date(start).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    out.push({ start, label, total, firstTry: total ? Math.round((ok / total) * 100) : null, mistakes, learned });
  }
  return out;
}

/** "This week: 23 new wordings, 94% understood first try (was 81%)." — null when there's nothing to say. */
export function weeklyRecap(b: Brain, now = Date.now(), label = "This week"): string | null {
  const w = weekStats(b, now, 2);
  const cur = w[w.length - 1];
  if (!cur || (!cur.total && !cur.learned)) return null;
  const prev = w.length > 1 ? w[w.length - 2] : null;
  const parts = [`${cur.learned} new ${cur.learned === 1 ? "wording" : "wordings"}`];
  if (cur.firstTry !== null) parts.push(`${cur.firstTry}% understood first try${prev?.firstTry != null ? ` (was ${prev.firstTry}%)` : ""}`);
  // What the self-improve autopilot did that week (its log lines), with how to undo in the lines themselves.
  const auto = (b.teach?.log ?? []).filter((l) => l.at >= cur.start && l.at < cur.start + 7 * DAY && l.what.startsWith("Autopilot: ")).map((l) => l.what.slice(11).replace(/\.+$/, ""));
  return `${label}: ${parts.join(", ")}.${auto.length ? ` Autopilot: ${auto.join("; ")}.` : ""}`;
}

/** The recap is due once a week, counted from the first use; returns it and when the next one is due. */
export function dueRecap(b: Brain, now = Date.now()): { text: string; next: number } | null {
  const keys = Object.keys(b.days).sort();
  if (!keys.length) return null;
  const due = b.teach?.recapAt ?? dayStart(keys[0]) + 7 * DAY;
  if (now < due) return null;
  // The week that just ended (the newest full week before now), against the one before it.
  const first = dayStart(keys[0]);
  const boundary = first + Math.floor((now - first) / (7 * DAY)) * 7 * DAY;
  const text = boundary > first ? weeklyRecap(b, boundary - 1, "Last week") : null;
  const next = due + Math.ceil((now - due + 1) / (7 * DAY)) * 7 * DAY;
  return text ? { text, next } : null;
}
