// "Understand any wording": checking a model's pick before anything runs (spec 2026-12-27-understanding.md).
// The pick must be one of the intents shown, its slots must be that intent's slots, the rendered phrase must run
// through the normal matcher as exactly that intent, and every free-text detail must come from what was said
// (resolve.ts grounded). Anything else is rejected: the model can never run something outside the command lists.
// Risky actions keep their confirm rules: the steps go to the controller's plan(), which asks first.
// Pure. Tests: tests/ui/intentCheck.test.mjs.
import type { Step } from "../commands.ts";
import type { Decision } from "../v3/resolve.ts";
import { grounded } from "../v3/resolve.ts";
import { keyOf, render, type Intent } from "./tools.ts";
import { forms } from "../commands.ts";
import { normalize, similarity } from "../text.ts";

/** What a model chose: an intent id (or "chat" / "none"), slot values, and how sure it is (0..1). */
export interface Choice {
  intent: string;
  slots: Record<string, string>;
  sure: number;
}

export type Checked = { ok: true; kind: "run"; steps: Step[]; phrase: string; sure: number } | { ok: true; kind: "chat" | "none"; sure: number } | { ok: false; error: string };

const MAX_SLOT = 200;

/** The JSON object in a model's answer (thinking and code fences left out), or null. */
function jsonOf(raw: string): Record<string, unknown> | null {
  const body = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
  const a = body.indexOf("{");
  const b = body.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const v = JSON.parse(body.slice(a, b + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const strSlots = (v: unknown): Record<string, string> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === "string" || typeof x === "number") out[k] = String(x);
  return out;
};

/** A model answer → a choice. JSON mode: {"intent","slots","sure"}. Tool mode: the first tool call. */
export function parseChoice(ans: { content?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] }): Choice | null {
  const call = ans.tool_calls?.[0]?.function;
  if (call?.name) {
    const args = typeof call.arguments === "string" ? jsonOf(call.arguments) ?? {} : (call.arguments as Record<string, unknown>) ?? {};
    return { intent: call.name, slots: strSlots(args), sure: 0.8 };
  }
  const j = jsonOf(ans.content ?? "");
  if (!j || typeof j.intent !== "string") {
    // Tool mode with no tool call: the model chose to just talk.
    return ans.tool_calls && (ans.content ?? "").trim() ? { intent: "chat", slots: {}, sure: 0.6 } : null;
  }
  const sure = typeof j.sure === "number" && Number.isFinite(j.sure) ? Math.max(0, Math.min(1, j.sure > 1 ? j.sure / 10 : j.sure)) : 0.5;
  return { intent: j.intent.trim(), slots: strSlots(j.slots), sure };
}

/** A slot value comes from what was said: one of its words (or numbers, "three" = 3) is in the sentence. */
export function slotSaid(value: string, said: string): boolean {
  const heard = new Set([...normalize(said).split(" "), ...forms(said).n.split(" ")].filter(Boolean));
  const words = [...normalize(value).split(" "), ...forms(value).n.split(" ")].filter((w) => w && !SMALL.has(w));
  if (!words.length) return false;
  return words.some((w) => heard.has(w) || [...heard].some((h) => h.length > 3 && w.length > 3 && (similarity(h, w) >= 0.75 || h.startsWith(w) || w.startsWith(h))));
}
const SMALL = new Set(["the", "a", "an", "my", "to", "of", "for", "at", "in", "on", "me", "it"]);

/** Checks a choice against the intents shown and the real matcher. `decide` is resolve() with this PC's state. */
export function checkChoice(c: Choice | null, shown: Intent[], said: string, decide: (text: string) => Decision): Checked {
  if (!c) return { ok: false, error: "no answer" };
  if (c.intent === "chat" || c.intent === "none") return { ok: true, kind: c.intent, sure: c.sure };
  const it = shown.find((i) => i.id === c.intent);
  if (!it) return { ok: false, error: `unknown intent ${c.intent.slice(0, 40)}` };
  // Slots the intent doesn't have are dropped (small models add them to everything); its own must be filled
  // with words that were said.
  const values: Record<string, string> = {};
  for (const s of it.slots) {
    const v = String(c.slots[s] ?? "").replace(/[{}]/g, "").trim();
    if (!v || v.length > MAX_SLOT) return { ok: false, error: `bad slot ${s}` };
    if (!slotSaid(v, said)) return { ok: false, error: `slot ${s} wasn't said` };
    values[s] = v;
  }
  const phrase = render(it.template, values);
  const d = decide(phrase);
  if (d.kind !== "run" || !d.steps.length) return { ok: false, error: "the phrase doesn't run" };
  if (keyOf(d.steps[0], Object.values(values)) !== it.key) return { ok: false, error: "the phrase runs something else" };
  if (!grounded(said, d.steps)) return { ok: false, error: "not grounded in what was said" };
  return { ok: true, kind: "run", steps: d.steps, phrase, sure: c.sure };
}
