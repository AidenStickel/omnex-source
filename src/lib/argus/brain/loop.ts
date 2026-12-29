// Argus JARVIS brain, Task 2: the think → act → check loop. The local model reads the request with the picked
// abilities as tools; each tool call is checked (a real ability, arguments that fit), the owner's safety rule applied
// (anything not undoable asks for a spoken yes first), run with Omnex's own code, and its result handed back, until the
// model answers in words or 8 steps have run. The fast brain starts; the smart brain takes over when the fast one hands
// over ([[SMART]]), after 2 failed steps, or once a plan runs past 3 steps. What Argus says he did comes from the steps'
// own results, never from the model alone. Pure (the model and Omnex are passed in). Tests: tests/ui/brainLoop.test.mjs.
import { coerceArgs, findAbility, riskOf, toOllamaTools, validateArgs, type Ability, type AbilityCtx, type AbilityResult, type Args, type PanelSpec } from "./abilities.ts";
import { handoffState, HANDOFF_SAY, isHandoff } from "../../voice/v3/twoBrains.ts";

export interface ToolCall {
  function: { name: string; arguments?: unknown };
}
export interface ChatMsg {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[];
  tool_name?: string;
}
export type BrainKind = "fast" | "smart";
export interface ModelReq {
  brain: BrainKind;
  messages: ChatMsg[];
  tools: object[];
  onToken?: (t: string) => void;
}
export type ModelCall = (r: ModelReq) => Promise<{ content: string; toolCalls: ToolCall[] }>;

export interface StepRecord {
  name: string;
  args: Args;
  ok: boolean;
  result: string;
  label: string;
  /** What to say if this step ends the request, and whether the model must see the result first. */
  spoken?: string;
  more?: boolean;
}
export type BrainEvent =
  | { kind: "say"; text: string }
  | { kind: "step"; n: number; name: string; label: string; state: "start" | "done" | "failed" | "refused"; result?: string }
  | { kind: "panel"; panel: PanelSpec }
  | { kind: "ask"; question: string }
  | { kind: "done"; text: string; spoken: boolean; steps: StepRecord[]; brain: BrainKind; unmet?: boolean; asking?: boolean; undo?: (() => Promise<void>)[] }
  | { kind: "error"; message: string };

export interface BrainCtx {
  /** Offered to the model (pick.ts). */
  abilities: Ability[];
  /** The whole registry: a real ability that wasn't offered still runs. */
  all?: Ability[];
  system: string;
  /** What changes per request (time, PC, memories, likely abilities), put next to the owner's words so the system
   *  prompt and the ability list stay the same and Ollama can reuse them (persona.ts brainNote). */
  note?: string;
  /** End right after a single, successful action that already said what it did (no second model pass). */
  quickDone?: boolean;
  history?: ChatMsg[];
  run: AbilityCtx;
  /** Asks the owner yes or no out loud; true only for a clear yes. */
  confirm: (question: string) => Promise<boolean>;
  /** A smart brain is there to take over. */
  smart?: boolean;
  startSmart?: boolean;
  maxSteps?: number;
  /** The step cap once work on screen or a website starts (part 2, Task 3: the owner's "most steps" setting). */
  longSteps?: number;
  stepMs?: number;
  /** ", sir" (or ""). */
  sir?: string;
  /** False once something newer was said (stop, a new request). */
  still?: () => boolean;
  /** The text being written, piece by piece (the final answer is spoken while it's written). */
  onToken?: (t: string) => void;
}

export const MAX_STEPS = 8;
/** Work on screen takes more, smaller steps (read, click, read again). */
export const LONG_STEPS = 16;
export const STEP_MS = 15_000;
const RESULT_MAX = 1200;

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const cleanText = (t: string) => t.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "").replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/gi, "").trim();
const toolMsg = (name: string, content: string): ChatMsg => ({ role: "tool", content: content.slice(0, RESULT_MAX), tool_name: name });
const resultText = (r: AbilityResult) => `${r.ok ? "OK" : "Failed"}: ${(r.say ?? "").trim() || (r.ok ? "Done." : "It didn't work.")}${r.data !== undefined ? ` ${JSON.stringify(r.data).slice(0, 600)}` : ""}`;
const inTime = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/** Tool calls a model wrote as text (`<tool_call>{…}</tool_call>`, or the whole answer as one JSON call). */
export function textCalls(content: string): ToolCall[] {
  const out: ToolCall[] = [];
  const take = (j: string) => {
    try {
      const v = JSON.parse(j) as { name?: unknown; arguments?: unknown; parameters?: unknown };
      if (typeof v.name === "string") out.push({ function: { name: v.name, arguments: v.arguments ?? v.parameters ?? {} } });
    } catch {
      // not a call
    }
  };
  for (const m of content.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)) take(m[1]);
  if (!out.length && /^\s*\{[\s\S]*"name"[\s\S]*\}\s*$/.test(content)) take(content.trim());
  return out;
}

/** Several things asked at once ("open X and Y", "A, then B"): the model must see the results before it stops. */
export const manyAsks = (said: string) => /\b(?:and|then|also|after that|plus)\b|,|;/i.test(said);

/** "I can't do that yet": an honest no with nothing done (logged as a wish, Task 7). */
const CANT = /\b(?:i can(?:no|')t|i(?:'m| am) (?:not able|unable)|i don'?t have (?:a way|access|the ability)|not something i can|beyond (?:what i can|my)|i have no way)\b/i;

/** Runs one request: think, act, check, until a spoken answer (events in order; the last is "done" or "error"). */
export async function* runBrain(said: string, ctx: BrainCtx, model: ModelCall): AsyncGenerator<BrainEvent> {
  const sir = ctx.sir ?? "";
  let max = ctx.maxSteps ?? MAX_STEPS;
  let brain: BrainKind = ctx.startSmart && ctx.smart ? "smart" : "fast";
  const msgs: ChatMsg[] = [{ role: "system", content: ctx.system }, ...(ctx.history ?? []), { role: "user", content: ctx.note ? `${ctx.note}\n\nThe owner said: ${said}` : said }];
  const tools = toOllamaTools(ctx.abilities);
  const steps: StepRecord[] = [];
  const undo: (() => Promise<void>)[] = [];
  const seen = new Map<string, string>();
  let invalid = 0, failed = 0, turns = 0, modelErrors = 0;
  const done = (text: string, extra: Partial<Extract<BrainEvent, { kind: "done" }>> = {}): BrainEvent => ({ kind: "done", text, spoken: false, steps, brain, undo, ...extra });

  while (turns++ < max + 4) {
    if (ctx.still && !ctx.still()) return yield done("");
    // Text streams out only once it's clearly an answer: not the handover, not a tool call written as text.
    let sofar = "", streamed = false, gate: "wait" | "no" | "hold" = "wait";
    const fastGate = brain === "fast" && !!ctx.smart;
    const onToken = ctx.onToken
      ? (t: string) => {
          if (gate === "no") return void ((streamed = true), ctx.onToken!(t));
          sofar += t;
          if (gate === "hold") return;
          const s = sofar.trimStart();
          if (/^(?:<tool_call|<think|\{)/.test(s)) gate = "hold";
          else if (s) {
            const h = fastGate ? handoffState(s) : "no";
            if (h === "yes") gate = "hold";
            else if (h === "no") (gate = "no"), (streamed = true), ctx.onToken!(sofar);
          }
        }
      : undefined;
    let r: { content: string; toolCalls: ToolCall[] };
    try {
      r = await model({ brain, messages: msgs, tools, onToken });
    } catch (e) {
      // The fast brain failed (unloaded, restarted): the smart brain tries once before giving up.
      if (brain === "fast" && ctx.smart && ++modelErrors < 2) {
        brain = "smart";
        continue;
      }
      return yield { kind: "error", message: e instanceof Error ? e.message : String(e) };
    }
    const calls = r.toolCalls?.length ? r.toolCalls : textCalls(r.content ?? "");
    const content = cleanText(r.content ?? "");
    if (!calls.length) {
      if (brain === "fast" && ctx.smart && isHandoff(content)) {
        brain = "smart";
        yield { kind: "say", text: HANDOFF_SAY };
        continue;
      }
      const ok = steps.filter((s) => s.ok);
      const text = content || (steps.length ? (ok.length === steps.length ? `Done${sir}.` : steps[steps.length - 1].result) : `I'm not sure what to say to that${sir}.`);
      return yield done(text, { spoken: streamed && !!content && (gate as string) === "no", unmet: !steps.length && CANT.test(content) });
    }
    msgs.push({ role: "assistant", content: r.content ?? "", tool_calls: calls });
    const before = steps.length, badBefore = invalid;
    for (const call of calls) {
      if (ctx.still && !ctx.still()) return yield done("");
      const name = String(call.function?.name ?? "");
      const a = findAbility(ctx.abilities, name) ?? (ctx.all ? findAbility(ctx.all, name) : undefined);
      if (!a) {
        invalid++;
        msgs.push(toolMsg(name || "unknown", `Error: there is no ability called "${name}". Use one from the list, or answer in words.`));
        continue;
      }
      // Part 2, Task 3: on-screen and website work reads, acts and reads again, so it gets more steps.
      if (a.long) max = Math.max(max, ctx.longSteps ?? LONG_STEPS);
      const args = coerceArgs(a, call.function.arguments);
      const bad = validateArgs(a, args);
      if (bad) {
        invalid++;
        msgs.push(toolMsg(a.name, `Error: ${bad} Fix the arguments and call ${a.name} again, or ask the owner.`));
        continue;
      }
      const key = `${a.name}:${JSON.stringify(args)}`;
      if (seen.has(key)) {
        msgs.push(toolMsg(a.name, `Already done: ${seen.get(key)} Don't repeat it; answer now.`));
        continue;
      }
      const label = a.label?.(args) ?? `${a.name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}`;
      const n = steps.length + 1;
      if (riskOf(a, args) === "ask") {
        const q = `Shall I ${lower(label)}${sir}?`;
        yield { kind: "ask", question: q };
        if (!(await ctx.confirm(q))) {
          steps.push({ name: a.name, args, ok: false, result: "The owner said no.", label });
          yield { kind: "step", n, name: a.name, label, state: "refused" };
          return yield done(`Very well${sir}. Nothing done.`);
        }
      }
      yield { kind: "step", n, name: a.name, label, state: "start" };
      const res = (await inTime(a.run(args, ctx.run).catch((e): AbilityResult => ({ ok: false, say: `It failed: ${e instanceof Error ? e.message : String(e)}` })), ctx.stepMs ?? STEP_MS)) ?? { ok: false, say: "It took too long." };
      const said2 = (res.say ?? "").replace(/\s+/g, " ").trim();
      steps.push({ name: a.name, args, ok: res.ok, result: said2 || (res.ok ? "Done." : "It didn't work."), label, spoken: res.spoken, more: res.more });
      if (res.undo) undo.push(res.undo);
      seen.set(key, resultText(res));
      yield { kind: "step", n, name: a.name, label, state: res.ok ? "done" : "failed", result: said2 };
      if (res.panel) yield { kind: "panel", panel: res.panel };
      msgs.push(toolMsg(a.name, resultText(res)));
      if (!res.ok) failed++;
      if (steps.length >= max) return yield done(`I've stopped after ${max} steps${sir}. ${steps[steps.length - 1].result}`);
    }
    // One clear request, done and reported by the ability itself: say that, without a second pass through the model
    // (each pass costs seconds on a small card).
    const mine = steps.slice(before);
    if (ctx.quickDone && invalid === badBefore && mine.length && mine.every((s) => s.ok && s.result && s.result !== "Done." && !s.more) && !manyAsks(said)) return yield done(mine.map((s) => s.spoken ?? s.result).join(" "));
    // A made-up ability or bad arguments twice: ask rather than guess.
    if (invalid >= 2 && !steps.some((s) => s.ok)) return yield done(`I'm not quite sure how to do that${sir}. Could you put it another way?`, { asking: true });
    if (brain === "fast" && ctx.smart && (failed >= 2 || steps.length > 3)) brain = "smart";
  }
  return yield done(steps.length ? `That's as far as I got${sir}. ${steps[steps.length - 1].result}` : `I couldn't work that out${sir}.`);
}
