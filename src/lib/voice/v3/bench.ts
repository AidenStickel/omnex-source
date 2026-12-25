// Voice extras: benchmarks with the owner's own history (only when asked, or by the autopilot the owner turned on).
// - Hearing: saved recordings (or this PC's voice saying past commands) through each installed hearing model
//   (model_slots/bench.rs voice_bench_hearing).
// - Thinking: past phrases the AI or meaning-match had to work out, fixes and practice wordings, through each
//   local AI (voice_understand), right when the steps match.
// - Voice: the same sentences through each speaking voice (the Models sheet's benchmark).
// - The winner: clearly better (10+ points) or as good and 30% faster. Switching still goes through the
//   model-slot test. Pure apart from the injected calls; tests: tests/ui/voiceBench.test.mjs.
import { buildUnderstandSystem, buildUnderstandUser, describeStep, parseAiActions, type Step } from "../commands.ts";
import { understand } from "../smart.ts";
import { sourceOf } from "./analytics.ts";
import type { Brain } from "./learning.ts";
import type { Example } from "./meaning.ts";

export type BenchKind = "hearing" | "thinking" | "voice";
export interface BenchRow { model: string; name: string; passed: number; total: number; ms: number; current: boolean; error?: string | null; skipped?: boolean }
export interface BenchModel { id: string; name: string; current: boolean; key?: string }
export interface TestResultLike { passed: number; total: number; ms: number; error?: string | null; skipped: boolean }

const describe = (steps: Step[]) => steps.map(describeStep).join(", then ");
export const MAX_HEARING = 15;
export const MAX_THINKING = 20;

/** Past commands to hear again: ones with the owner's recording first, then other phrases that worked. */
export function hearingCases(b: Brain, max = MAX_HEARING): { text: string; clip?: string }[] {
  const seen = new Set<string>();
  const ok = [...b.mistakes].reverse().filter((m) => !m.failed && m.fixed === undefined && m.heard.trim());
  const out: { text: string; clip?: string }[] = [];
  for (const m of [...ok.filter((x) => x.clip), ...ok.filter((x) => !x.clip)]) {
    const k = m.heard.trim().toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(m.clip ? { text: k, clip: m.clip } : { text: k });
  }
  return out.slice(0, max);
}

/** Hard phrases with what they should do: fixes, AI / meaning-match answers nobody corrected, practice wordings. */
export function thinkingItems(b: Brain, quiz: Example[], max = MAX_THINKING): { said: string; expect: string }[] {
  const out: { said: string; expect: string }[] = [];
  const seen = new Set<string>();
  const add = (said: string, expect: string) => {
    const k = said.trim().toLowerCase();
    if (!k || !expect || seen.has(k)) return;
    seen.add(k);
    out.push({ said: k, expect });
  };
  const recent = [...b.mistakes].reverse();
  for (const m of recent) if (m.fixed && m.fixed !== "(nothing)") add(m.heard, describe(understand(m.fixed, {}, [], 0).steps));
  for (const m of recent) if (!m.failed && m.fixed === undefined && ["homeAI", "meaning", "smallModel"].includes(sourceOf(m.via))) add(m.heard, m.ran);
  for (const q of [...quiz].reverse()) add(q.phrase, describe(q.steps));
  return out.slice(0, max);
}

/** The AI's answer runs the expected steps. */
export function scoreThinking(answer: string, expect: string): boolean {
  const p = parseAiActions(answer);
  return p.ok && p.steps.length > 0 && describe(p.steps) === expect;
}

/** The least share right (%) for a win on speed alone. */
export const SPEED_FLOOR = 60;
const pct = (r: BenchRow) => (r.total ? Math.round((r.passed / r.total) * 100) : 0);

/** A model clearly better than the current one, or null. */
export function pickWinner(rows: BenchRow[], minGain = 10): { row: BenchRow; current: BenchRow } | null {
  const cur = rows.find((r) => r.current && r.total > 0 && !r.error);
  if (!cur) return null;
  const best = rows.filter((r) => r.total > 0 && !r.error && !r.skipped).sort((a, z) => pct(z) - pct(a) || a.ms - z.ms)[0];
  if (!best || best === cur) return null;
  const gain = pct(best) - pct(cur);
  // Faster alone wins only for a model that is right most of the time (a 0% model never wins on speed).
  if (pct(best) <= 0) return null;
  return gain >= minGain || (gain >= 0 && pct(best) >= SPEED_FLOOR && best.ms <= cur.ms * 0.7) ? { row: best, current: cur } : null;
}

const VERB: Record<BenchKind, string> = { hearing: "hears your commands", thinking: "understands your commands", voice: "speaks" };
/** The note for the Inbox. */
export function winnerNote(kind: BenchKind, w: { row: BenchRow; current: BenchRow } | null): string | null {
  if (!w) return null;
  const faster = pct(w.row) === pct(w.current);
  return `Benchmark: ${w.row.name} ${VERB[kind]} ${faster ? `as well and faster (${w.row.ms} ms vs ${w.current.ms} ms)` : `better (${pct(w.row)}% vs ${pct(w.current)}%)`}. It is tested again before it is used.`;
}

export interface BenchDeps {
  brain: Brain;
  quiz: Example[];
  hearing?: (cases: { text: string; clip?: string }[]) => Promise<BenchRow[]>;
  thinkingModels?: () => Promise<BenchModel[]>;
  understand?: (modelKey: string, system: string, text: string) => Promise<string>;
  voiceModels?: () => Promise<BenchModel[]>;
  voiceBench?: (id: string) => Promise<TestResultLike>;
  /** Waits while the owner is using the PC (autopilot) and throws after Stop. */
  gate?: () => Promise<void>;
  now?: () => number;
  /** Most time one thinking answer gets. */
  answerMs?: number;
}

const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error("took too long")), ms))]);

export async function runBench(kind: BenchKind, d: BenchDeps): Promise<BenchRow[]> {
  const now = d.now ?? (() => Date.now());
  if (kind === "hearing") {
    await d.gate?.();
    return d.hearing ? d.hearing(hearingCases(d.brain)) : [];
  }
  if (kind === "voice") {
    const out: BenchRow[] = [];
    for (const m of (await d.voiceModels?.()) ?? []) {
      await d.gate?.();
      const r = await d.voiceBench!(m.id).catch((e: unknown) => ({ passed: 0, total: 0, ms: 0, error: String(e), skipped: false }));
      out.push({ model: m.id, name: m.name, passed: r.passed, total: r.total, ms: r.ms, current: m.current, error: r.error ?? null, skipped: r.skipped });
    }
    return out;
  }
  const items = thinkingItems(d.brain, d.quiz);
  const out: BenchRow[] = [];
  for (const m of (await d.thinkingModels?.()) ?? []) {
    await d.gate?.();
    let passed = 0;
    let total = 0;
    let spent = 0;
    let error: string | null = null;
    for (const it of items) {
      await d.gate?.();
      const t = now();
      try {
        const a = await within(d.understand!(m.key ?? m.id, buildUnderstandSystem(), buildUnderstandUser(it.said, { page: "", labels: [] })), d.answerMs ?? 15_000);
        if (scoreThinking(a, it.expect)) passed++;
      } catch (e) {
        if (!total) error = e instanceof Error ? e.message : String(e);
      }
      total++;
      spent += now() - t;
      if (error) break;
    }
    out.push({ model: m.id, name: m.name, passed, total, ms: total ? Math.round(spent / total) : 0, current: m.current, error, skipped: false });
  }
  return out;
}
