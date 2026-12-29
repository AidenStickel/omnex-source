// Fast Brain step 1, Task 3: the fast brain first, the smart brain when needed. Plain rules pick the brain (long
// questions, "why / explain / compare / plan / write / code / calculate", a follow-up to a smart answer → smart).
// The fast brain is told to answer only HANDOFF when it isn't sure, so a hard question is handed over instead of
// bluffed: Argus says "Let me think about that." at once and the smart brain answers (talkAnswer.ts streamReply).
// Fast = the voice model (device.voice.localModel, qwen3:4b, all on the card); smart = qwen4:35b-a3b.
// Pure. Tests: tests/ui/twoBrains.test.mjs.

export type Brain = "fast" | "smart";
export const HANDOFF = "[[SMART]]";
/** Said at once when the fast brain hands over (pre-rendered in speaker.ts WARM). */
export const HANDOFF_SAY = "Let me think about that.";
export const SMART_WORDS = 18;

const SMART = /\b(why|explain|explains|explaining|compare|comparison|plan|planning|write|draft|code|coding|program|script|calculate|calculation|solve|prove|analy[sz]e|summari[sz]e|step by step|in detail|pros and cons|difference between|versus|vs|strategy|debug|essay|story|poem)\b/;

/** Which brain answers a spoken question. */
export function pickBrain(q: string, ctx: { followUp: boolean }): Brain {
  const n = q.toLowerCase().replace(/['\u2019]/g, "").trim();
  if (ctx.followUp) return "smart";
  if (n.split(/\s+/).filter(Boolean).length > SMART_WORDS) return "smart";
  return SMART.test(n) ? "smart" : "fast";
}

/** Added to the fast brain's instructions. */
export const HANDOFF_RULE = `If you don't know the answer, aren't sure, or it needs careful step-by-step thinking, reply with exactly ${HANDOFF} and nothing else.`;

/** While the fast brain's answer streams in: "yes" it handed over, "no" it's a real answer, "wait" too early to tell. */
export function handoffState(sofar: string): "yes" | "no" | "wait" {
  const t = sofar.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").trimStart().toUpperCase();
  if (!t) return "wait";
  if (t.startsWith(HANDOFF) || /^\[\[\s*SMART\s*\]\]/.test(t)) return "yes";
  return HANDOFF.startsWith(t) || /^\[\[\s*S?M?A?R?T?$/.test(t) ? "wait" : "no";
}

/** A whole answer that is the handover. */
export const isHandoff = (answer: string) => handoffState(answer) === "yes";
