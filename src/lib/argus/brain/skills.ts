// Argus JARVIS brain, Task 7: skills he writes himself, never shown as commands. When the same multi-step plan
// works twice (same abilities in the same order), it's kept as a skill: the steps, with the words that changed
// between the two requests as slots ("open {1} and turn the music down"). The next request that fits runs the steps
// at once, no planning. Requests he couldn't do are kept as wishes for the 24/7 worker (owner: self-learning,
// automatic). The Improve page lists both under Advanced, with remove. Pure. Tests: tests/ui/brainSkills.test.mjs.
import { coerceArgs, findAbility, riskOf, validateArgs, type Ability, type Args } from "./abilities.ts";
import type { BrainCtx, BrainEvent, StepRecord } from "./loop.ts";

export interface SkillStep {
  name: string;
  /** A value may hold slots: "{1}". */
  args: Args;
}
export interface Skill {
  id: number;
  /** The request with slots, normalized ("open {1} and turn the music down"). */
  pattern: string;
  steps: SkillStep[];
  uses: number;
  at: number;
}
export interface Done {
  said: string;
  steps: SkillStep[];
  at: number;
}
export interface Wish {
  said: string;
  at: number;
}

export const SKILLS_KEY = "device.argus.brain.skills";
export const RUNS_KEY = "device.argus.brain.runs";
export const WISHES_KEY = "device.argus.brain.wishes";
const MAX_SKILLS = 60, MAX_RUNS = 40, MAX_WISHES = 100;

export const normSaid = (t: string) => t.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const parse = <T>(raw: string | undefined, ok: (x: T) => boolean): T[] => {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter(ok) : [];
  } catch {
    return [];
  }
};
export const parseSkills = (raw?: string) => parse<Skill>(raw, (s) => !!s && typeof s.pattern === "string" && Array.isArray(s.steps));
export const parseRuns = (raw?: string) => parse<Done>(raw, (r) => !!r && typeof r.said === "string" && Array.isArray(r.steps));
export const parseWishes = (raw?: string) => parse<Wish>(raw, (w) => !!w && typeof w.said === "string");

const sig = (steps: SkillStep[]) => steps.map((s) => s.name).join(">");

/** The steps a successful run took (only when every step worked and there were at least two). */
export function doneOf(said: string, steps: StepRecord[], at: number): Done | null {
  return steps.length >= 2 && steps.every((s) => s.ok) ? { said, steps: steps.map((s) => ({ name: s.name, args: s.args })), at } : null;
}

/** A skill from two runs of the same plan, or null when the changed words can't be found in what was said. */
export function skillFrom(a: Done, b: Done, id: number, now: number): Skill | null {
  if (sig(a.steps) !== sig(b.steps)) return null;
  const sa = normSaid(a.said), sb = normSaid(b.said);
  if (sa === sb) return null;
  const slots: string[] = [];
  let bad = false;
  const steps: SkillStep[] = b.steps.map((st, i) => {
    const args: Args = {};
    for (const [k, v] of Object.entries(st.args)) {
      const old = a.steps[i].args[k];
      if (JSON.stringify(old) === JSON.stringify(v)) args[k] = v;
      else {
        const nv = normSaid(String(v)), ov = normSaid(String(old ?? ""));
        if (!nv || !ov || !` ${sb} `.includes(` ${nv} `) || !` ${sa} `.includes(` ${ov} `)) return (bad = true), { name: st.name, args };
        let n = slots.indexOf(nv) + 1;
        if (!n) n = slots.push(nv);
        args[k] = `{${n}}`;
      }
    }
    return { name: st.name, args };
  });
  if (bad || slots.length < 1) return null;
  let pattern = ` ${sb} `;
  slots.forEach((v, i) => (pattern = pattern.replace(` ${v} `, ` {${i + 1}} `)));
  pattern = pattern.trim();
  // The rest of the two requests must be the same words.
  if (!toRegex(pattern).test(sa)) return null;
  return { id, pattern, steps, uses: 0, at: now };
}

const toRegex = (pattern: string) => new RegExp(`^${pattern.split(/(\{\d+\})/).map((p) => (/^\{\d+\}$/.test(p) ? "(.+?)" : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`);

/** Keeps a successful run; makes a skill when the same plan worked before. */
export function learn(runs: Done[], skills: Skill[], run: Done): { runs: Done[]; skills: Skill[]; made: Skill | null } {
  const before = runs.filter((r) => sig(r.steps) === sig(run.steps)).reverse();
  let made: Skill | null = null;
  if (!skills.some((s) => sig(s.steps) === sig(run.steps) && toRegex(s.pattern).test(normSaid(run.said))))
    for (const r of before) if ((made = skillFrom(r, run, Math.max(0, ...skills.map((s) => s.id)) + 1, run.at))) break;
  return { runs: [...runs, run].slice(-MAX_RUNS), skills: made ? [...skills, made].slice(-MAX_SKILLS) : skills, made };
}

/** "do my …", "run the …": a skill's name with a verb in front (part 2, Task 8: skills learned by watching). */
const VERB = /^(?:please )?(?:do|run|start|replay|play|go through|perform)\s+(?:my |the )?/;

/** The skill a request fits, with its steps filled in. */
export function matchSkill(said: string, skills: Skill[]): { skill: Skill; steps: SkillStep[] } | null {
  const n0 = normSaid(said);
  for (const s of skills) {
    const m = toRegex(s.pattern).exec(n0) ?? toRegex(s.pattern).exec(n0.replace(VERB, ""));
    if (!m) continue;
    const fill = (v: unknown): unknown => (typeof v === "string" ? v.replace(/\{(\d+)\}/g, (_x, i) => m[Number(i)] ?? "") : v);
    return { skill: s, steps: s.steps.map((st) => ({ name: st.name, args: Object.fromEntries(Object.entries(st.args).map(([k, v]) => [k, fill(v)])) })) };
  }
  return null;
}

export const removeSkill = (skills: Skill[], id: number) => skills.filter((s) => s.id !== id);
export const addWish = (wishes: Wish[], said: string, at: number) => [...wishes.filter((w) => normSaid(w.said) !== normSaid(said)), { said: said.slice(0, 200), at }].slice(-MAX_WISHES);

/** Runs a skill's steps with the same checks as the loop (a real ability, fitting arguments, a yes for risky ones). */
export async function* runSkill(steps: SkillStep[], ctx: BrainCtx): AsyncGenerator<BrainEvent> {
  const done: StepRecord[] = [];
  const sir = ctx.sir ?? "";
  for (const [i, st] of steps.entries()) {
    const a: Ability | undefined = findAbility(ctx.all ?? ctx.abilities, st.name);
    const args = a ? coerceArgs(a, st.args) : {};
    if (!a || validateArgs(a, args)) return yield { kind: "error", message: `The skill's step ${st.name} no longer fits.` };
    const label = a.label?.(args) ?? a.name.replace(/_/g, " ");
    if (riskOf(a, args) === "ask") {
      const q = `Shall I ${label.charAt(0).toLowerCase()}${label.slice(1)}${sir}?`;
      yield { kind: "ask", question: q };
      if (!(await ctx.confirm(q))) return yield { kind: "done", text: `Very well${sir}. Nothing done.`, spoken: false, steps: done, brain: "fast" };
    }
    yield { kind: "step", n: i + 1, name: a.name, label, state: "start" };
    const r = await a.run(args, ctx.run).catch(() => ({ ok: false, say: "It failed." }));
    done.push({ name: a.name, args, ok: r.ok, result: r.say ?? "", label });
    yield { kind: "step", n: i + 1, name: a.name, label, state: r.ok ? "done" : "failed", result: r.say };
    if (!r.ok) return yield { kind: "done", text: `${label} didn't work${sir}: ${r.say ?? ""}`.trim(), spoken: false, steps: done, brain: "fast" };
  }
  yield { kind: "done", text: `Done${sir}.`, spoken: false, steps: done, brain: "fast" };
}
