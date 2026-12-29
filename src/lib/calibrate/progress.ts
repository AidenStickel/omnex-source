// Calibration framework: the run and its saved progress. Pure reducers (each returns a new Progress):
//   startRun → current / record → next | skip | back | redo → … → applyRun (apply.ts) on Stop or at the end.
// resumeInfo says "Continue (step 18 of 42)"; serializeProgress / parseProgress are the saved format (v1, JSON,
// checked field by field so a damaged file starts fresh instead of breaking). See types.ts for how to add a tool.
// Tests: tests/ui/calibrate.test.mjs.
import { LENGTH_LEVEL, type CalStep, type CalTool, type Length, type Progress, type Run, type Sample, type SectionMeta, type StepSamples, type Summary } from "./types.ts";

export const emptyProgress = (tool: string, profile: string): Progress => ({ v: 1, tool, profile, run: null, sections: {}, history: [], remindedAt: 0 });

/** The step ids for a length (steps without a level count as normal), optionally only some sections. A section run
 *  alone never opens empty (calibration limits fix 5): with no step at this length it gets the shortest length that
 *  has steps for it. */
export function planFor(tool: CalTool, length: Length, only?: string[] | null): string[] {
  const max = LENGTH_LEVEL[length];
  const pick = new Set(tool.steps.filter((s) => (s.level ?? 2) <= max && (!only?.length || only.includes(s.section))).map((s) => s.id));
  for (const sec of only ?? []) {
    const mine = tool.steps.filter((s) => s.section === sec);
    if (!mine.length || mine.some((s) => pick.has(s.id))) continue;
    const lv = Math.min(...mine.map((s) => s.level ?? 2));
    for (const s of mine) if ((s.level ?? 2) <= lv) pick.add(s.id);
  }
  return tool.steps.filter((s) => pick.has(s.id)).map((s) => s.id);
}

/** Fix 15: about how long a length takes with this tool, from its own steps (each step's seconds plus a few for
 *  CRT Bot's instruction and "Nice!"). */
export function lengthMinutes(tool: CalTool, length: Length): number {
  const ids = new Set(planFor(tool, length));
  const secs = tool.steps.filter((s) => ids.has(s.id)).reduce((n, s) => n + (s.seconds ?? 8) + 6, 0);
  return Math.max(1, Math.round(secs / 60));
}
export function lengthHint(tool: CalTool, length: Length): string {
  const m = lengthMinutes(tool, length);
  if (m < 50) return `about ${m} minute${m === 1 ? "" : "s"}`;
  const h = Math.round(m / 30) / 2;
  return h === 1 ? "about an hour" : `about ${h} hours`;
}

/** A new run (what was learned before stays: running again builds upon it). */
export function startRun(p: Progress, tool: CalTool, o: { length: Length; only?: string[] | null; now: number }): Progress {
  const only = o.only?.length ? [...o.only] : null;
  const run: Run = { plan: planFor(tool, o.length, only), at: 0, status: {}, samples: {}, applied: {}, startedAt: o.now, only, length: o.length };
  return { ...p, run };
}

export const isFinished = (p: Progress): boolean => !!p.run && p.run.at >= p.run.plan.length;

export function current(p: Progress, tool: CalTool): CalStep | null {
  const id = p.run && p.run.at < p.run.plan.length ? p.run.plan[p.run.at] : null;
  return id ? (tool.steps.find((s) => s.id === id) ?? null) : null;
}

/** 1-based number of the current step. */
export const stepNumber = (p: Progress): number => (p.run ? Math.min(p.run.at + 1, p.run.plan.length) : 0);

const withRun = (p: Progress, f: (r: Run) => Run): Progress => (p.run ? { ...p, run: f(p.run) } : p);
const here = (r: Run) => (r.at < r.plan.length ? r.plan[r.at] : null);

/** Adds a measurement to the current step. */
export const record = (p: Progress, s: Sample): Progress =>
  withRun(p, (r) => {
    const id = here(r);
    return id ? { ...r, samples: { ...r.samples, [id]: [...(r.samples[id] ?? []), s] } } : r;
  });

const move = (p: Progress, status: "done" | "skipped"): Progress =>
  withRun(p, (r) => {
    const id = here(r);
    return id ? { ...r, status: { ...r.status, [id]: status }, at: r.at + 1 } : r;
  });

export const next = (p: Progress): Progress => move(p, "done");
export const skip = (p: Progress): Progress => move(p, "skipped");
function omit<T>(rec: Record<string, T>, key: string): Record<string, T> {
  const out = { ...rec };
  delete out[key];
  return out;
}

/** One step back, to do that step again: what it recorded goes (calibration limits fix 4: a bad take isn't kept). */
export const back = (p: Progress): Progress =>
  withRun(p, (r) => {
    if (r.at <= 0) return { ...r, at: 0 };
    const at = Math.min(r.at, r.plan.length) - 1;
    const id = r.plan[at];
    return { ...r, at, samples: omit(r.samples, id), status: omit(r.status, id), applied: omit(r.applied, id) };
  });

/** Clears the current step so it can be done again. */
export const redo = (p: Progress): Progress =>
  withRun(p, (r) => {
    const id = here(r);
    if (!id) return r;
    return { ...r, samples: omit(r.samples, id), status: omit(r.status, id), applied: omit(r.applied, id) };
  });

/** "Continue (step 18 of 42)", or null when there is nothing to continue. */
export function resumeInfo(p: Progress): { step: number; total: number; label: string } | null {
  const r = p.run;
  if (!r || !r.plan.length || r.at >= r.plan.length) return null;
  const step = r.at + 1;
  return { step, total: r.plan.length, label: `Continue (step ${step} of ${r.plan.length})` };
}

export const serializeProgress = (p: Progress): string => JSON.stringify(p);

// ---------- reading the saved format ----------

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function samplesOf(v: unknown): StepSamples {
  const out: StepSamples = {};
  for (const [k, list] of Object.entries(obj(v) ?? {})) {
    if (!Array.isArray(list)) continue;
    const ok = list.filter((s) => obj(s) && typeof (s as Sample).at === "number" && "value" in (s as object)).slice(-50) as Sample[];
    if (ok.length) out[k] = ok;
  }
  return out;
}

function metaOf(v: unknown): SectionMeta | null {
  const m = obj(v);
  if (!m || typeof m.lastAt !== "number") return null;
  return { lastAt: m.lastAt, runs: num(m.runs), score: numOrNull(m.score), metric: numOrNull(m.metric), fingerprint: str(m.fingerprint), version: str(m.version) };
}

function runOf(v: unknown, tool?: CalTool): Run | null {
  const r = obj(v);
  if (!r || !Array.isArray(r.plan)) return null;
  let plan = strs(r.plan);
  let at = Math.max(0, Math.min(plan.length, Math.round(num(r.at))));
  if (tool) {
    // Steps that no longer exist are dropped; the position stays on the same step (or the next one that exists).
    const known = new Set(tool.steps.map((s) => s.id));
    at = plan.slice(0, at).filter((id) => known.has(id)).length;
    plan = plan.filter((id) => known.has(id));
  }
  const status: Run["status"] = {};
  for (const [k, s] of Object.entries(obj(r.status) ?? {})) if (s === "done" || s === "skipped") status[k] = s;
  const applied: Run["applied"] = {};
  for (const [k, n] of Object.entries(obj(r.applied) ?? {})) if (typeof n === "number" && n >= 0) applied[k] = Math.round(n);
  const length = r.length === "quick" || r.length === "thorough" ? r.length : "normal";
  const only = Array.isArray(r.only) ? strs(r.only) : null;
  return { plan, at, status, samples: samplesOf(r.samples), applied, startedAt: num(r.startedAt), only: only?.length ? only : null, length };
}

function summaryOf(v: unknown): Summary | null {
  const s = obj(v);
  if (!s || typeof s.at !== "number" || !Array.isArray(s.improvements)) return null;
  const st = obj(s.steps) ?? {};
  return { at: s.at, finished: s.finished === true, improvements: s.improvements as Summary["improvements"], scores: (obj(s.scores) ?? {}) as Summary["scores"], steps: { done: num(st.done), skipped: num(st.skipped), total: num(st.total) } };
}

/** The saved progress for this tool and profile; anything else (or damaged) starts fresh. `def` drops gone steps. */
export function parseProgress(raw: string | null | undefined, tool: string, profile: string, def?: CalTool): Progress {
  const fresh = emptyProgress(tool, profile);
  let v: Record<string, unknown> | null = null;
  try {
    v = obj(JSON.parse(raw || "null"));
  } catch {
    return fresh;
  }
  if (!v || v.v !== 1 || v.tool !== tool || v.profile !== profile) return fresh;
  const sections: Record<string, SectionMeta> = {};
  for (const [k, m] of Object.entries(obj(v.sections) ?? {})) {
    const meta = metaOf(m);
    if (meta) sections[k] = meta;
  }
  const history = (Array.isArray(v.history) ? v.history : []).map(summaryOf).filter((s): s is Summary => !!s).slice(-20);
  return { ...fresh, run: runOf(v.run, def), sections, history, remindedAt: num(v.remindedAt) };
}
