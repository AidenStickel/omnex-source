// Reply speed for Argus's spoken answers (measured on the owner's PC, 2026-12-27): quick questions go to Ollama's
// qwen3:4b (66.7 tokens/s next to the voice server, 10/10 logic; QUICK_LADDER falls back to qwen3:1.7b), harder ones to qwen4:35b-a3b (14.2 tokens/s, 10/10 on the logic set),
// both with thinking off. LM Studio's qwen3.5-4b is never used for voice (it always thinks first, ~10 s for a short
// answer). The Atlas voice makes speech at only 0.6× real time, so the first sentence is spoken as soon as it's
// written and the next is made while it plays (sentences() below, talkAnswer.ts). Pure: tests/ui/argusTalk.test.mjs.

export type Route = "quick" | "hard";

const QUESTION = /^(what|whats|what's|who|whos|who's|when|where|wheres|why|how|hows|how's|which|is|are|am|was|were|do|does|did|can|could|would|should|will|tell me|explain|describe|define|give me|name|list|compare|calculate|whats the|any idea|got any|i wonder|remind me what)\b/;
const TASK = /^(open|close|start|launch|run|play|pause|stop|turn|set|switch|send|write|draft|email|message|text|create|make|build|fix|install|download|delete|remove|move|search|find|go|show|book|buy|order|schedule|remind me (at|in|to))\b/;
const HARD = /\b(why|explain|compare|difference|differences|versus|vs|pros and cons|step by step|calculate|solve|prove|plan|strategy|how many|how much would|what if|reason|analy[sz]e|summari[sz]e|debug|code|algorithm|math|equation|logic|riddle|puzzle|history of|recommend|should i)\b/;

/** A question Argus can answer itself (not a task for the full agent, not an @mention, not about code work). */
export function isPlainQuestion(text: string): boolean {
  const n = text.trim().toLowerCase().replace(/^(hey |ok |okay )?argus[, ]+/, "");
  if (!n || /(^|\s)@[a-z]/.test(n) || n.length > 400) return false;
  if (TASK.test(n)) return false;
  return QUESTION.test(n) || /\?\s*$/.test(n);
}

/** Quick (small fast model) or hard (strong model): long or reasoning-heavy questions are hard. */
export function pickRoute(text: string): Route {
  const n = text.trim().toLowerCase();
  const words = n.split(/\s+/).filter(Boolean).length;
  return words > 16 || HARD.test(n) ? "hard" : "quick";
}

/** Never for voice: models that always think first. */
export const NO_VOICE = [/qwen3\.5-4b/i, /lmstudio::/i];
export const voiceOk = (model: string) => !!model.trim() && !NO_VOICE.some((r) => r.test(model));

/** Quick models measured on the owner's PC with the voice server on the card (2026-12-27, thinking off), best first:
 *  qwen3:4b 10/10 logic at 66.7 tok/s (first word 0.10 s), qwen3.5:4b 10/10 at 60.5 tok/s (0.18 s, a 3.3 GB pull with
 *  its vision part), qwen3:1.7b 8/10 at 129 tok/s. A quick pick Ollama doesn't have yet falls back down this list
 *  before the slow hard model answers. */
export const QUICK_LADDER = ["qwen3:4b", "qwen3.5:4b", "qwen3:1.7b"];

/** The model to ask: the route's pick when Ollama has it, else the quick ladder (quick) or the other pick, else null
 *  (the full agent answers). */
export function modelFor(route: Route, have: string[], quick: string, hard: string): string | null {
  const has = (m: string) => voiceOk(m) && have.some((h) => h === m || h === `${m}:latest` || h.replace(/:latest$/, "") === m);
  const quicks = [quick, ...QUICK_LADDER.filter((m) => m !== quick)];
  const order = route === "hard" ? [hard, ...quicks] : [...quicks, hard];
  return order.find(has) ?? null;
}

/** Leaves out any <think>…</think> a model sends anyway (also an unfinished one at the end). */
export function stripThink(t: string): string {
  return t.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
}

/** Cuts streamed text into sentences as they finish. The first one may end early at a comma once it is long, so
 *  the voice starts sooner. `push` returns finished sentences; `end` the rest. */
export class Sentences {
  private buf = "";
  private raw = "";
  private first = true;
  private sent = 0;
  push(delta: string): string[] {
    this.raw += delta;
    const clean = stripThink(this.raw);
    // Only the new, think-free part goes on (a think block may still be open).
    const out: string[] = [];
    this.buf = clean.slice(this.sent);
    for (;;) {
      const m = /[.!?…](?=\s)|\n/.exec(this.buf);
      let cut = m ? m.index + 1 : -1;
      if (cut < 0 && this.first && this.buf.length > 90) {
        const c = this.buf.lastIndexOf(", ", 120);
        if (c > 40) cut = c + 1;
      }
      if (cut < 0) break;
      const s = this.buf.slice(0, cut).trim();
      this.sent += cut;
      this.buf = this.buf.slice(cut);
      if (s) (out.push(s), (this.first = false));
    }
    return out;
  }
  end(): string[] {
    const rest = stripThink(this.raw).slice(this.sent).trim();
    this.sent = stripThink(this.raw).length;
    return rest ? [rest] : [];
  }
}
