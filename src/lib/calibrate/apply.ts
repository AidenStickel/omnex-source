// Calibration framework: apply-on-stop and the summary. On Stop (or at the end) every section with new samples
// gets its `apply` hook called with { fresh, all, meta }; the hook updates the real stores (keep-only-if-better
// where it can measure) and returns its improvements. A section that fails is reported and left uncalibrated;
// the others still apply. The summary has a score per section (share of steps that went well, the game feel)
// and the before/after reveal. Pure apart from the hooks. Tests: tests/ui/calibrate.test.mjs.
import type { CalTool, Improvement, Progress, Run, SectionMeta, StepSamples, Summary } from "./types.ts";

/** Keep a change only if the measure holds: higher (or lower, for times) by at least -noise. No "before": keep. */
export function keepIfBetter(before: number | null, after: number | null, o: { higherIsBetter?: boolean; noise?: number } = {}): boolean {
  if (after === null) return false;
  if (before === null) return true;
  const noise = o.noise ?? 0;
  return o.higherIsBetter === false ? after <= before + noise : after >= before - noise;
}

/** Score 0–100 per section: of the steps measured with ok/not ok, the share whose last try went well. */
export function sectionScores(run: Run, tool: CalTool): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const sec of tool.sections) {
    let good = 0;
    let n = 0;
    for (const st of tool.steps) {
      if (st.section !== sec.id || !run.plan.includes(st.id)) continue;
      const last = [...(run.samples[st.id] ?? [])].reverse().find((s) => typeof s.ok === "boolean");
      if (!last) continue;
      n++;
      if (last.ok) good++;
    }
    out[sec.id] = n ? Math.round((good / n) * 100) : null;
  }
  return out;
}

const fmt = (v: number, unit: Improvement["unit"]) =>
  unit === "%" ? `${Math.round(v)}%` : unit === "ms" ? `${Math.round(v)} ms` : unit === "x" ? `${Math.round(v * 10) / 10}x` : `${Math.round(v * 10) / 10}`;

/** "wake hits: 70% → 95%", "new words: 4", "… (kept the old one)" when the change didn't help. */
export function formatImprovement(i: Improvement): string {
  const after = i.after === null ? "–" : fmt(i.after, i.unit);
  const body = i.before === null ? after : `${fmt(i.before, i.unit)} → ${after}`;
  return `${i.label}: ${body}${i.kept ? "" : " (kept the old one)"}${i.note ? ` · ${i.note}` : ""}`;
}

/** The before/after reveal: the average of every percentage measured both ways, or null. */
export function reveal(list: Improvement[]): { before: number; after: number } | null {
  const both = list.filter((i) => i.unit === "%" && i.before !== null && i.after !== null);
  if (!both.length) return null;
  const avg = (xs: number[]) => Math.round(xs.reduce((a, x) => a + x, 0) / xs.length);
  return { before: avg(both.map((i) => i.before as number)), after: avg(both.map((i) => i.after as number)) };
}

/** Fix 13: does the run hold samples not applied yet outside `section` (they must apply before a blind test)? */
export function hasUnapplied(run: Run, tool: CalTool, section: string): boolean {
  return tool.steps.some((st) => st.section !== section && run.plan.includes(st.id) && (run.samples[st.id]?.length ?? 0) > (run.applied[st.id] ?? 0));
}

/** Applies what the run collected (Stop: the run stays to continue later; finished: it ends). */
export async function applyRun(p: Progress, tool: CalTool, o: { now: number; finished: boolean; version?: string }): Promise<{ progress: Progress; summary: Summary }> {
  const run = p.run;
  const steps = { done: 0, skipped: 0, total: run?.plan.length ?? 0 };
  if (!run) return { progress: p, summary: { at: o.now, finished: o.finished, improvements: [], scores: {}, steps } };
  for (const s of Object.values(run.status)) steps[s === "done" ? "done" : "skipped"]++;
  const scores = sectionScores(run, tool);
  const improvements: Improvement[] = [];
  const sections: Record<string, SectionMeta> = { ...p.sections };
  const applied = { ...run.applied };
  for (const sec of tool.sections) {
    const all: StepSamples = {};
    const fresh: StepSamples = {};
    for (const st of tool.steps) {
      const list = st.section === sec.id && run.plan.includes(st.id) ? run.samples[st.id] : undefined;
      if (!list?.length) continue;
      all[st.id] = list;
      const rest = list.slice(applied[st.id] ?? 0);
      if (rest.length) fresh[st.id] = rest;
    }
    if (!Object.keys(fresh).length) continue;
    const old = p.sections[sec.id] ?? null;
    try {
      const r = sec.apply ? await sec.apply({ section: sec.id, profile: p.profile, fresh, all, meta: old }) : { improvements: [] };
      improvements.push(...r.improvements);
      sections[sec.id] = {
        lastAt: o.now,
        runs: (old?.runs ?? 0) + 1,
        score: scores[sec.id] ?? null,
        metric: r.metric !== undefined ? r.metric : (old?.metric ?? null),
        fingerprint: r.fingerprint ?? old?.fingerprint ?? "",
        version: o.version ?? old?.version ?? "",
      };
      for (const id of Object.keys(all)) applied[id] = all[id].length;
    } catch (e) {
      improvements.push({ section: sec.id, label: sec.title, before: null, after: null, unit: "", kept: false, note: `Couldn't apply: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  const summary: Summary = { at: o.now, finished: o.finished, improvements, scores, steps };
  const progress: Progress = { ...p, sections, history: [...p.history, summary].slice(-20), run: o.finished ? null : { ...run, applied } };
  return { progress, summary };
}
