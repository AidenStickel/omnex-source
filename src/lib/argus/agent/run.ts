// Argus uses tools, the running part (Argus Brain 2, steps 2.2 to 2.5). Loaded lazily by the conversation layer for a
// sentence the tools can help with.
// - Questions: lookups run quietly, then the chat model words the answer from them.
// - Things to do: the command is a piece of the owner's own sentence (clauses.ts), run through the same matcher and
//   rules as saying it alone. An "if" is judged from what was found; only a clear answer counts, and one judged from
//   an email, a file or a web page asks first. What happened is said in fixed words, never by the model, so Argus
//   can't claim something he didn't do.
import { invoke } from "@tauri-apps/api/core";
import { describeStep, isForbidden, needsConfirm, type Step } from "../../voice/commands";
import { CATALOG } from "../../voice/catalog";
import { runStep, type RunCtx } from "../../voice/registry";
import { pickPlainer } from "../../voice/intent/plainer";
import { howTo } from "../../convo/selfhelp";
import { wikiFacts, within } from "../../convo/offlineWiki";
import type { ConvoHost } from "../../convo/live";
import { readAsk, type Asked } from "./clauses";
import { factsOf, judge, lookUp, type LoopDeps, type StepLog } from "./loop";
import { readOnly, TOOLS } from "./tools";

type Host = ConvoHost & { ctx?: (confirmed: boolean) => RunCtx };
type Out = Pick<StepLog, "result" | "ok">;

/** Run without another question when the owner asked for them: easy to see and to undo. Everything else asks. */
const FREE = new Set(["timer", "reminder", "new_note", "open_app", "switch_app", "open_page", "open_folder", "media", "play_media", "volume", "show_desktop"]);
const LIGHTS = /^(?:rgb_\w+|proto_run)$/;
const free = (s: Step) => !isForbidden(s) && !needsConfirm(s) && (FREE.has(s.action) || (s.action === "argus_control" && LIGHTS.test(String(s.args.op ?? ""))) || (s.action === "companion" && s.args.op === "remindat"));

const found = (say: string): Out => ({ result: say, ok: true });
const failed = (say: string): Out => ({ result: say, ok: false });

async function search(kinds: string[], q: string): Promise<Out> {
  const r = await within(invoke<{ hits: { title: string; snippet: string }[] }>("search_everything", { query: q, kinds, limit: 4 }), 3000);
  const hits = r?.hits ?? [];
  return found(hits.length ? hits.map((h) => `“${h.title}”: ${h.snippet.replace(/<[^>]+>/g, "").slice(0, 160)}`).join(" | ") : `Nothing about “${q}”.`);
}

/** Runs a lookup phrase without speaking. Only a command that reads. */
async function quietly(h: Host, phrase: string): Promise<Out> {
  const d = h.decide(phrase);
  if (d.kind !== "run" || d.steps.length !== 1 || !readOnly(d.steps[0]) || !h.ctx) return failed("That isn't available right now.");
  const r = await within(runStep(d.steps[0], h.ctx(false)), 8000);
  return !r?.say ? failed("It didn't answer.") : /^That didn't work/.test(r.say) ? failed(r.say) : found(r.say);
}

/** One lookup. */
export const lookupRunner = (h: Host) => async (tool: string, input: string): Promise<Out> => {
  switch (tool) {
    case "calendar": {
      // With end times and what is going on now, which the spoken agenda leaves out.
      const t = TOOLS.find((x) => x.name === tool)!;
      const d = h.decide(t.phrase!(input));
      if (d.kind !== "run" || !d.steps.every(readOnly)) return failed("The calendar isn't set up.");
      const [{ calendarRange }, { busyLine, dayRange }] = await Promise.all([import("../mind/inboxOps"), import("../mind/calendar")]);
      const r = dayRange(input, Date.now(), true);
      return found(busyLine((await calendarRange(r.from, r.to)).filter((e) => e.end > Date.now()), r.label));
    }
    case "notes":
      return search(["note"], input);
    case "files":
      return search(["file", "document", "chat", "doc", "learned"], input);
    case "memory":
      return found((await (await import("../mind/ops")).recall(`about ${input}`)).say);
    case "wikipedia":
      return found((await wikiFacts(input)) || `Nothing about “${input}” in the offline Wikipedia.`);
    case "help":
      return found(howTo(input, CATALOG.map((e) => ({ group: e.group, describe: e.describe, example: e.example })), (p) => h.decide(p).kind === "run") ?? "No command for that.");
    default: {
      const t = TOOLS.find((x) => x.name === tool);
      return t?.phrase ? quietly(h, t.phrase(input)) : failed("No such tool.");
    }
  }
};

export interface AgentResult {
  /** Facts for the chat model to answer from ("" = `say` is the whole answer). */
  facts: string;
  /** What to say as it is. */
  say: string;
  /** Commands that need a yes, and the question for them. */
  later: Step[];
  question: string;
}

const outside = (log: StepLog[]) => log.some((s) => TOOLS.find((t) => t.name === s.tool)?.outside);
const short = (s: string) => (s.length > 260 ? `${s.slice(0, s.lastIndexOf(" ", 257))}…` : s);

/** Does what was asked (its condition allowing) and says what happened. */
export async function doAsked(a: Asked, log: StepLog[], o: { sir: string; judge: () => Promise<"yes" | "no" | "unclear">; run: (s: Step) => Promise<string>; still: () => boolean }): Promise<AgentResult> {
  const told = log.filter((s) => s.ok).map((s) => short(s.result));
  const out = (say: string[], later: Step[] = [], question = ""): AgentResult => ({ facts: "", say: [...told, ...say, ...a.cannot.map((c) => `I can't do “${c}”${o.sir}.`)].join(" "), later, question });
  if (a.tangled) return out([`That has more ifs than I can keep straight${o.sir}, so I haven't done anything. One step at a time?`]);
  if (!a.dos.length) return out([]);
  if (a.waits) return out([`I can only check that right now, not wait for it${o.sir}, so I haven't done anything.`]);
  if (a.condition) {
    const v = await o.judge();
    if (v === "unclear") return out([`I couldn't tell whether that's the case${o.sir}, so I haven't done anything.`]);
    if ((v === "yes") === a.negate) return out([a.negate ? `So I've left it${o.sir}.` : `That isn't the case${o.sir}, so I haven't done anything.`]);
  }
  const say: string[] = [];
  const later: Step[] = [];
  const ask = !!a.condition && outside(log);
  for (const d of a.dos) {
    // "Stop" or something new was said meanwhile: nothing more happens.
    if (!o.still()) break;
    if (ask || later.length || !d.steps.every(free)) later.push(...d.steps);
    else for (const s of d.steps) say.push((await o.run(s)) || "Done.");
  }
  return out(say, later, later.length ? `Shall I ${later.map((s) => describeStep(s).replace(/^./, (c) => c.toLowerCase())).join(", then ")}?` : "");
}

/** Looks things up and does what was asked. Null: no tool helped, the chat answers as before. */
export async function useTools(said: string, h: Host, o: { model: string; protocols: string[]; history: string; sir: string }): Promise<AgentResult | null> {
  const heard = h.ui?.heard;
  const still = () => h.ui?.heard === heard;
  const resolve = (clause: string): Step[] | null => {
    const d0 = h.decide(clause);
    const d = d0.kind === "run" ? (pickPlainer(clause, d0, (t) => h.decide(t), o.protocols, h.apps ?? [])?.d ?? d0) : pickPlainer(clause, d0, (t) => h.decide(t), o.protocols, h.apps ?? [])?.d;
    return d?.kind === "run" && !d.steps.some((s) => s.missing) ? d.steps : null;
  };
  const deps: LoopDeps = {
    ask: async (system, text, format) => (await invoke<{ content: string }>("argus_intent", { model: o.model, system, text, format, tools: null, maxTokens: 90 }))?.content ?? null,
    run: lookupRunner(h),
    now: () => Date.now(),
    clock: new Date().toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }),
    history: o.history,
  };
  const a = readAsk(said, resolve);
  const doing = a.dos.length > 0 || a.cannot.length > 0 || a.tangled;
  const look = doing ? [a.condition, a.question].filter(Boolean).join(" and ") : said;
  const log = look && still() && !(doing && (a.waits || a.tangled)) ? await lookUp(look, deps) : [];
  if (doing) return doAsked(a, log, { sir: o.sir, judge: () => judge(a.condition, log, deps), run: async (s) => (await runStep(s, h.ctx!(false))).say, still });
  return log.length ? { facts: factsOf(log), say: "", later: [], question: "" } : null;
}
