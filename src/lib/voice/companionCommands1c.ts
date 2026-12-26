// Companion voice commands, Part 1c (spec docs/superpowers/specs/2026-12-26-companion-voice-commands.md): AI status
// and usage ("how's my usage?", "what's Claude doing?", "when does my limit reset?", "how's the home AI?"…), job
// control (pause / resume, stop asks first, retry failed, start next) and "switch to my other Claude account"
// (asks first). The character's name may come first. Phrases that already meant something ("what's running",
// "how much have I spent today", "when do my limits reset") only count while the companion is on, so the old
// spoken answers stay when it's off. Tests: tests/ui/companionStatus.test.mjs. Installed by companionCommands.ts.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { live } from "../companion/live.ts";

type Slots = Record<string, string>;
const N = "[hey] [vio|axo|axolotl|holo|holo cube|crt bot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue> = {}): Step => ({ action, args });
const op = (o: string, arg = "") => st("companion", arg ? { op: o, arg } : { op: o });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases: phrases.map((p) => N + p), to });
const whenOn = (f: (s: Slots) => Step | null) => (s: Slots) => (live.on ? f(s) : null);
const status = (topic: string) => () => op("status", topic);
const AI = "(claude|chatgpt|chat gpt|codex)";
const GPT = "(chatgpt|chat gpt|codex)";

export const COMPANION_1C: CatalogEntry[] = [
  E("how's my usage", "hows my usage", ["(hows|how is) my (usage|plan|plan usage|claude usage|chatgpt usage)", "(check|show me|tell me) my usage", "am i (near|close to|almost at) (my|a|the) limit", "usage (check|status|report)", "how much (claude|chatgpt) (do i have|have i got) left"], status("usage")),
  E("what Claude is doing", "whats claude doing", ["(whats|what is) claude (doing|working on|up to)", "what are my ais (doing|working on|up to)"], status("doing|claude")),
  E("what ChatGPT is doing", "whats codex doing", [`(whats|what is) ${GPT} (doing|working on|up to)`], status("doing|codex")),
  E("when a limit resets", "when does my limit reset", ["when (does|will) my (limit|usage|plan) reset", "when is my next reset", `when (does|will) ${AI} reset`, "when (does|will) [the|my] (5 hour|five hour|weekly|week) (limit|window) reset"], status("resets")),
  E("when my limits reset", "when do my limits reset", ["when (do|will) my limits reset"], whenOn(status("resets"))),
  E("how my code sessions are", "how are my code sessions", ["(hows|how are|how is) my (code sessions|coding sessions|code session|coding) [going|doing]", "code session status"], status("code")),
  E("how the home AI is", "hows the home ai", ["(hows|how is) (the|my) (home ai|local ai|home model|local model) [doing]", "(hows|how is) lm studio [doing]", "home ai status", "(is|how full is) (my|the) (vram|graphics memory) [full]"], status("home")),
  E("what's running", "whats running", ["(whats|what is) running", "what (jobs|tasks) are running", "(any|show me) running jobs"], whenOn(status("running"))),
  E("what's running (jobs)", "what jobs are going", ["what (jobs|tasks) are (going|on)", "(hows|how is) my queue [doing]"], status("running")),
  E("spent today", "how much have i spent today", ["how much (have i|did i) (spent|spend) today", "(whats|what is) my spending today"], whenOn(status("spent"))),
  E("cost today", "how much did ai cost me today", ["how much did (ai|claude|chatgpt|my ais) cost [me] today", "how much money [have i used] today"], status("spent")),
  E("what Claude finished", "what did claude finish", [`what did ${AI} (finish|get done|complete)`, "what (got|has been|was) finished [today]", "what did my (code sessions|agents|jobs) finish"], status("finished")),
  E("which AI was best", "which ai was best today", ["which (ai|model) (was|did) [the] best today", "(best|top) ai today", "who did best today"], status("best")),
  E("local savings", "how much did local save me", ["how much did (local|the home ai|my local ai|my home ai|local ai) save [me]", "how much (have|did) i save with (local|the home ai)"], status("saved")),
  E("best time for a big job", "when should i start a big job", ["when should i (start|run|do) a (big|large|long|heavy) (job|task)", "(best|good) time (for|to start) a big (job|task)", "when is a good time for a big (job|task)"], status("bigjob")),
  E("today's recap", "what did my ais do today", ["what did my (ais|ai) do today", "(daily|day) recap", "recap [my|the] day", "what did the ais do today"], status("recap")),
  E("show the status card", "show my status", ["show [me] [the|my] (status|ai status|usage card|status card|ai dashboard)", "status card"], status("card")),
  // ---- job control ----
  E("pause the jobs", "pause my jobs", ["pause [the|my|all] [the] (jobs|job|tasks|task)"], () => op("jobs", "pause")),
  E("resume the jobs", "resume my jobs", ["(resume|unpause|continue) [the|my|all] [the] (jobs|job|tasks|task)"], () => op("jobs", "resume")),
  E("stop a job (asks first)", "cancel the job", ["(stop|cancel|end) (the|this|that|my) (job|task|code session)", "(stop|cancel) the running (job|task)"], () => op("jobs", "stop")),
  E("retry failed jobs", "retry the failed jobs", ["retry [the] failed (job|jobs|task|tasks)", "retry failed", "(try|run) [the] failed (job|jobs|task|tasks) again"], () => op("jobs", "retry")),
  E("start the next job", "start the next job", ["(start|run) [the] next (job|task) [in the queue]", "next job"], () => op("jobs", "next")),
  // ---- accounts ----
  E("switch Claude account (asks first)", "switch to my other claude account", ["(switch|change) to my other claude account", "(use|try) my other claude account", "switch claude accounts", "(switch|change) to my other account", "switch my account", "use my other account"], () => op("switchacct", "claude-cli")),
  E("switch ChatGPT account (asks first)", "switch to my other chatgpt account", [`(switch|change) to my other ${GPT} account`, `(use|try) my other ${GPT} account`, `switch ${GPT} accounts`], () => op("switchacct", "codex-cli")),
];

/** Rung 2 of the meaning ladder: everyday wordings → a phrase above. */
export const COMPANION_1C_SYNONYMS: [RegExp, string][] = [
  [/^(?:am i|are we) (?:running|almost) out of (?:claude|usage|tokens|my plan)$/, "hows my usage"],
  [/^how much (?:usage|plan) (?:do i have )?left$/, "hows my usage"],
  [/^(?:whats|what is) (?:the )?(?:home|local) ai (?:up to|doing)$/, "hows the home ai"],
  [/^how much (?:vram|video memory|graphics memory) (?:is )?(?:used|free|left)$/, "hows the home ai"],
  [/^(?:did|has) (?:claude|my job|the job) finish(?:ed)?(?: yet)?$/, "what did claude finish"],
  [/^(?:give me|show me|tell me) (?:a|the) (?:recap|summary) of (?:today|the day)$/, "what did my ais do today"],
  [/^(?:how are|hows) (?:my )?(?:limits|plans)$/, "hows my usage"],
];

const YES = /^(yes|yeah|yep|sure|ok|okay|go ahead|please|yes please|do it|details|more|tell me more|full|sure thing)$/;
const NO = /^(no|nope|not now|later|no thanks|never mind|nah|thats fine|skip it)$/;

/** Answers a status question waits for: yes / no, or switch / pause / keep going at 98%. */
export function askRule(strip: (n: string) => string) {
  return (raw: string): Step | null => {
    const a = live.ask;
    if (!a || a.until < Date.now()) return null;
    const n = strip(raw);
    if (a.kind === "limit98") {
      if (/^(switch|switch accounts?|switch it|change accounts?|other account)$/.test(n)) return op("limitpick", "switch");
      if (/^(pause|pause it|pause the (job|task)|hold on|wait)$/.test(n)) return op("limitpick", "pause");
      if (/^(keep going|keep it going|continue|go on|carry on|keep|ignore it|leave it)$/.test(n)) return op("limitpick", "keep");
      return null;
    }
    if (YES.test(n)) return op("statusask", "yes");
    if (NO.test(n)) return op("statusask", "no");
    return null;
  };
}
