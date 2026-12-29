// Argus Hands: the plan → act loop (answer 6). Look at the window in front (UI Automation), pick the next step
// (quickPlan without AI, else the local model), find its target (by name in the controls list, else in a picture
// with the local vision model), check it (safety.ts), then act with SendInput (Rust). Modes:
//   auto (owner's default): runs every step itself; ask: pauses before risky steps; explain: never acts.
// The hard limits pause in every mode and hand that part to the owner. A paused run waits for "go ahead" /
// "carry on" (resume) or "stop". Stops come from the owner's voice, Esc or the corner fling (Rust sets the flag;
// every step checks it). The work is behind `HandsDeps` so the tests run it with fakes.
import { buildPrompt, center, describe, EXPLAIN_SYSTEM, matchElement, parseAction, PLAN_SYSTEM, quickPlan, settingsPage, type Action, type El, type Obs } from "./plan.ts";
import { checkStep, taskLimits, type StepView } from "./safety.ts";
import type { HandsMode } from "./settings.ts";

export interface ActReq {
  op: "click" | "type" | "set" | "keys" | "scroll" | "settings" | "wait";
  x?: number;
  y?: number;
  right?: boolean;
  double?: boolean;
  el?: El;
  text?: string;
  keys?: string;
  lines?: number;
  page?: string;
  ms?: number;
}

export interface HandsDeps {
  begin: (label: string) => Promise<void>;
  end: () => Promise<void>;
  stopped: () => Promise<boolean>;
  observe: () => Promise<Obs>;
  act: (a: ActReq) => Promise<string>;
  /** A point on screen for a named thing, from a picture (local vision model). */
  find: (target: string) => Promise<{ found: boolean; x: number; y: number }>;
  /** The local model: system + user → raw answer. */
  think: (system: string, user: string) => Promise<string>;
  say: (text: string) => void;
  sleep: (ms: number) => Promise<void>;
}

export interface RunOpts {
  mode: HandsMode;
  vision: boolean;
  maxSteps: number;
}

export type Status = "done" | "stopped" | "paused" | "stuck" | "explained";
export interface Outcome {
  status: Status;
  say: string;
}

interface Pending {
  action: Action;
  el: El | null;
  point: [number, number] | null;
  /** "ask" = waits for the owner's OK; "yours" = the owner does it, then says carry on. */
  kind: "ask" | "yours";
}

/** One task's progress (kept while paused). */
export interface Run {
  task: string;
  opts: RunOpts;
  history: string[];
  queue: Action[];
  steps: number;
  misses: number;
  pending: Pending | null;
}

let current: Run | null = null;
export const currentRun = () => current;
export const clearRun = () => void (current = null);

const isStop = (e: unknown) => /stopped/i.test(String((e as Error)?.message ?? e));

async function resolve(a: Action, obs: Obs, deps: HandsDeps, opts: RunOpts): Promise<{ el: El | null; point: [number, number] | null }> {
  const el = (a.id ? obs.elements.find((e) => e.id === a.id) : null) ?? (a.target ? matchElement(obs.elements, a.target) : null);
  if (el) return { el, point: center(el) };
  if ((a.do === "click" || a.do === "type") && a.target && opts.vision) {
    const f = await deps.find(a.target);
    if (f.found) return { el: { id: 0, name: a.target, kind: "seen", x: f.x - 1, y: f.y - 1, w: 2, h: 2, enabled: true, password: false, aid: "" }, point: [f.x, f.y] };
  }
  return { el: null, point: null };
}

function view(a: Action, el: El | null): StepView {
  const op = a.do === "click" || a.do === "type" || a.do === "keys" || a.do === "scroll" || a.do === "wait" ? a.do : "open";
  return { op, name: el?.name ?? a.target, kind: el?.kind, password: el?.password, text: a.text, keys: a.keys };
}

async function perform(p: Pending, deps: HandsDeps): Promise<string> {
  const { action: a, el, point } = p;
  switch (a.do) {
    case "click":
      return deps.act({ op: "click", x: point![0], y: point![1], double: a.double, right: a.right, el: el ?? undefined });
    case "type": {
      // A real text box: fill it through UI Automation; else click it and type.
      if (el && el.kind === "edit" && el.id > 0) {
        try {
          return await deps.act({ op: "set", el, text: a.text });
        } catch (e) {
          if (isStop(e)) throw e;
        }
      }
      if (point) await deps.act({ op: "click", x: point[0], y: point[1], el: el ?? undefined });
      return deps.act({ op: "type", text: a.text, el: el ?? undefined });
    }
    case "keys":
      return deps.act({ op: "keys", keys: a.keys });
    case "scroll":
      return deps.act({ op: "scroll", lines: a.lines ?? -5 });
    case "open":
      return deps.act({ op: "settings", page: a.page });
    default:
      return deps.act({ op: "wait", ms: 800 });
  }
}

async function next(run: Run, obs: Obs, deps: HandsDeps): Promise<Action | null> {
  if (run.queue.length) return run.queue.shift()!;
  for (let tries = 0; tries < 2; tries++) {
    const a = parseAction(await deps.think(PLAN_SYSTEM, buildPrompt(run.task, obs, run.history)));
    if (a) return a;
  }
  return null;
}

/** Runs (or continues) a task until it's done, stuck, stopped or paused. */
async function drive(run: Run, deps: HandsDeps): Promise<Outcome> {
  current = run;
  try {
    while (true) {
      if (await deps.stopped()) return finish(run, deps, { status: "stopped", say: "Stopped." });
      if (run.steps >= run.opts.maxSteps) return finish(run, deps, { status: "stuck", say: `I've taken ${run.steps} steps and stopped here: ${run.history.slice(-1)[0] ?? "nothing done"}.` });
      const obs = await deps.observe();
      if (obs.uac) {
        run.pending = { action: { do: "wait" }, el: null, point: null, kind: "yours" };
        return { status: "paused", say: "A Windows permission prompt is up. Only you can answer it. Say carry on when you're done, or stop." };
      }
      const a = await next(run, obs, deps);
      if (!a) return finish(run, deps, { status: "stuck", say: "I couldn't work out the next step. I've stopped." });
      if (a.do === "done") return finish(run, deps, { status: "done", say: a.say || "Done." });
      if (a.do === "stuck") return finish(run, deps, { status: "stuck", say: a.say || "I'm stuck, so I've stopped." });
      const { el, point } = await resolve(a, obs, deps, run.opts);
      if ((a.do === "click" || (a.do === "type" && a.target)) && !point) {
        run.history.push(`Couldn't find "${a.target ?? `control ${a.id}`}"`);
        run.steps++;
        if (++run.misses >= 3) return finish(run, deps, { status: "stuck", say: `I can't find ${a.target ?? "what I need"} on screen. I've stopped.` });
        continue;
      }
      const verdict = checkStep(view(a, el), obs);
      const pending: Pending = { action: a, el, point, kind: "ask" };
      if (verdict.level === "never") {
        run.pending = { ...pending, kind: "yours" };
        return { status: "paused", say: `${verdict.why} Say carry on when you've done it, or stop.` };
      }
      if (verdict.level === "risky" && run.opts.mode === "ask") {
        run.pending = pending;
        return { status: "paused", say: `Next I'll ${describe(a, el).toLowerCase()}. Okay?` };
      }
      await step(run, pending, deps);
    }
  } catch (e) {
    if (isStop(e)) return finish(run, deps, { status: "stopped", say: "Stopped." });
    return finish(run, deps, { status: "stuck", say: `That didn't work: ${String((e as Error)?.message ?? e)}` });
  }
}

async function step(run: Run, p: Pending, deps: HandsDeps) {
  await perform(p, deps);
  run.history.push(describe(p.action, p.el));
  run.steps++;
  run.misses = 0;
  await deps.sleep(p.action.do === "open" ? 1500 : 450);
}

async function finish(run: Run, deps: HandsDeps, out: Outcome): Promise<Outcome> {
  run.pending = null;
  if (current === run) current = null;
  await deps.end().catch(() => {});
  return out;
}

/** Starts a task in the chosen mode. */
export async function runTask(task: string, opts: RunOpts, deps: HandsDeps): Promise<Outcome> {
  const t = task.trim();
  if (!t) return { status: "stuck", say: "What should I do?" };
  if (opts.mode === "explain") return explainTask(t, deps);
  const limits = taskLimits(t);
  if (limits) deps.say(limits);
  await deps.begin(t);
  return drive({ task: t, opts, history: [], queue: quickPlan(t) ?? [], steps: 0, misses: 0, pending: null }, deps);
}

/** The owner answered a paused run: "go ahead" / "carry on" (true) or "no, skip that" (false). */
export async function resumeRun(approve: boolean, deps: HandsDeps): Promise<Outcome> {
  const run = current;
  if (!run?.pending) return { status: "stuck", say: "There's nothing waiting." };
  const p = run.pending;
  run.pending = null;
  await deps.begin(run.task);
  if (p.kind === "yours") run.history.push(approve ? `The owner did: ${describe(p.action, p.el)}` : `Skipped: ${describe(p.action, p.el)}`);
  else if (approve) {
    try {
      await step(run, p, deps);
    } catch (e) {
      return finish(run, deps, isStop(e) ? { status: "stopped", say: "Stopped." } : { status: "stuck", say: `That didn't work: ${String((e as Error)?.message ?? e)}` });
    }
  } else run.history.push(`The owner said no to: ${describe(p.action, p.el)}`);
  return drive(run, deps);
}

/** Explain mode: the steps in words; nothing on screen is touched. */
export async function explainTask(task: string, deps: HandsDeps): Promise<Outcome> {
  const sp = settingsPage(task);
  if (sp) return { status: "explained", say: sp.page === "home" ? "Press Windows and I to open Settings." : `Press Windows and I to open Settings, then search for ${sp.label}.` };
  let where = "";
  try {
    const obs = await deps.observe();
    where = `\nThe window in front is "${obs.title}".`;
  } catch {
    /* not on Windows: no window context */
  }
  const raw = await deps.think(EXPLAIN_SYSTEM, `How do I ${task.replace(/^how (do|can) i /i, "")}?${where}`);
  const text = (raw.split("</think>").pop() ?? raw).trim();
  return { status: "explained", say: text || "I'm not sure how to do that one." };
}
