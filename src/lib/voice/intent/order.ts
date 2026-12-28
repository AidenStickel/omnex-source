// "Understand any wording": where the model step sits in the order of things (spec 2026-12-27-understanding.md).
//   1. fixed phrases, the owner's corrections and learned phrasings (resolve.ts) — a run never reaches the model;
//      Then the plain-code steps: exact answers (convo/exact.ts) and plainer wordings (plainer.ts), no model;
//   2. the conversation layer's instant routes (small talk, "call me …", ratings, self-help) — never the model;
//   3. THE MODEL STEP, for a sentence nothing ran: a near miss ("Did you mean …?"), a part nobody knew, "unclear",
//      and a sentence headed for chat that might be a request ("I can't see anything");
//   4. today's fallbacks: the meaning ladder, "Did you mean …?", "I don't have that command", or the chat brain.
// Pure: runtime.ts uses `intentGate`, and the scorer (scripts/understanding-score.mjs) runs `simulate` with the real
// resolve.ts and classify.ts. Tests: tests/ui/intentOrder.test.mjs.
import type { Step } from "../commands.ts";
import type { Decision } from "../v3/resolve.ts";
import { isGarbled } from "../v3/hearGuard.ts";
import { cleanTranscript } from "../text.ts";
import type { ConvoRoute } from "../../convo/classify.ts";

/** What finally happens to a sentence. */
export type Outcome =
  | { kind: "action"; steps: Step[]; via: string }
  | { kind: "ask"; candidate: string; steps: Step[] }
  | { kind: "small"; intent: string }
  | { kind: "chat" }
  | { kind: "help" }
  /** Worked out in plain code (convo/exact.ts): a sum, a date, a unit. */
  | { kind: "exact" }
  | { kind: "none" };

/** The model step's answer: a checked action, "this is conversation", "not a command", or no answer (offline,
 *  too slow, unsure): then everything goes on as before. */
export type IntentAnswer = { kind: "run"; steps: Step[]; phrase: string; via: string } | { kind: "chat" } | { kind: "none" } | null;

/** Should the model step look at this sentence? `request` = it shares words with the command lists. */
export function intentGate(route: ConvoRoute, d: Decision, request: boolean): boolean {
  if (d.kind === "run" || d.kind === "correction") return false;
  if (d.kind === "none" && d.reply) return false;
  switch (route.kind) {
    case "command":
    case "unclear":
      return true;
    case "chat":
      // "tell me more" and "ask what …" are plainly chat; other sentences only when they sound like a request.
      return !route.more && !route.text && request;
    default:
      return false;
  }
}

export interface SimDeps {
  decide: (text: string) => Decision;
  route: (text: string, d: Decision) => ConvoRoute;
  /** "Argus, open notepad" → "open notepad" (classify.ts stripLeadName). */
  bare: (text: string) => string;
  /** Shares words with the command lists (gate for chat-bound sentences). */
  request: (text: string) => boolean;
  /** Worth a chat reply (hearGuard.ts chattable). */
  chattable: (text: string) => boolean;
  /** The model step (null = rules only). */
  intent: ((text: string, d: Decision, chatty: boolean) => Promise<IntentAnswer>) | null;
  /** Chat is on and a brain answers. */
  brain: boolean;
  /** convo/exact.ts answers it (no model). */
  exact?: (text: string, d: Decision) => boolean;
  /** intent/plainer.ts pickPlainer: the plainer wording that runs. */
  plainer?: (text: string, d: Decision) => (Decision & { kind: "run" }) | null;
  /** A small-talk phrase (smalltalk.ts smallTalkOf). */
  smallTalk: (text: string) => boolean;
}

/** The rest after a greeting is treated like a chat-bound sentence: the model looks when it sounds like a request. */
export const LEAD_REST: ConvoRoute = { kind: "chat", more: false };

/** What voice control does with a sentence, end to end, without running anything (no meaning-match vectors: they
 *  need a running embedding server, so the scorer leaves that rung out). Mirrors runtime.ts take() and the
 *  controller's command step. */
export async function simulate(text: string, deps: SimDeps): Promise<Outcome> {
  const d = deps.decide(text);
  const bare = deps.bare(text);
  if (bare && bare !== text.trim() && d.kind !== "run" && d.kind !== "correction") {
    const b = deps.decide(bare);
    if (b.kind === "run") return { kind: "action", steps: b.steps, via: b.via };
  }
  if (deps.exact?.(text, d)) return { kind: "exact" };
  const p = deps.plainer?.(bare || text, d);
  if (p) return { kind: "action", steps: p.steps, via: "said plainer" };
  const r = deps.route(text, d);
  const tryModel = async (): Promise<Outcome | null> => {
    if (!deps.intent || isGarbled(cleanTranscript(text)) || !intentGate(r, d, deps.request(text))) return null;
    const a = await deps.intent(text, d, r.kind === "chat");
    if (a?.kind === "run") return { kind: "action", steps: a.steps, via: a.via };
    if (a?.kind === "chat" && deps.brain && deps.chattable(text)) return { kind: "chat" };
    return null;
  };
  switch (r.kind) {
    case "small":
      return { kind: "small", intent: r.intent };
    case "lead": {
      // "Hey august, turn on the lights": a greeting, then the rest is a request in its own right.
      const d2 = deps.decide(r.rest);
      if (d2.kind === "run") return { kind: "action", steps: d2.steps, via: d2.via };
      const p2 = deps.plainer?.(r.rest, d2);
      if (p2) return { kind: "action", steps: p2.steps, via: "said plainer" };
      if (deps.smallTalk(r.rest)) return { kind: "small", intent: r.intent };
      if (deps.intent && intentGate(LEAD_REST, d2, deps.request(r.rest))) {
        const a = await deps.intent(r.rest, d2, true);
        if (a?.kind === "run") return { kind: "action", steps: a.steps, via: a.via };
      }
      return deps.brain ? { kind: "chat" } : { kind: "small", intent: r.intent };
    }
    case "selfhelp":
      return { kind: "help" };
    case "rate":
    case "fixReply":
    case "address":
    case "callMe":
      return { kind: "small", intent: r.kind };
    case "chat":
      return (await tryModel()) ?? { kind: "chat" };
    case "multi":
    case "command":
    case "unclear": {
      if (d.kind === "run") return { kind: "action", steps: d.steps, via: d.via };
      const m = await tryModel();
      if (m) return m;
      if (d.kind === "ask") return { kind: "ask", candidate: d.candidate, steps: d.steps };
      if (d.kind === "partial") return { kind: "ask", candidate: d.unknown, steps: d.steps };
      return { kind: "none" };
    }
  }
}
