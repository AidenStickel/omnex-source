// "Understand any wording" in the conversation layer (spec 2026-12-27-understanding.md). runtime.ts take() calls
// `tryIntent` for a sentence nothing ran (a near miss, an unknown part, "unclear", or chat that sounds like a
// request) before "Did you mean …?", "I don't have that command" or the chat brain. The model step itself
// (voice/intent/*) loads lazily on first use. Ollama off, the setting off, too slow or unsure: false, and
// everything goes on as before. A success says nothing extra: the steps run like the built-in phrase would
// (risky ones still ask first), and the wording is learned (two uses make it instant).
import { invoke } from "@tauri-apps/api/core";
import type { Decision } from "../voice/v3/resolve";
import { learnFromAi } from "../voice/v3/learning";
import { chattable, isGarbled } from "../voice/v3/hearGuard";
import { cleanTranscript, normalize } from "../voice/text";
import type { ConvoRoute } from "./classify";
import type { IntentCache } from "../voice/intent/cache";
import type { IntentReply, IntentRequest } from "../voice/intent/layer";
import { chatAnswer, haveBrain, quickBrain } from "./chatRun";
import { rt } from "./live";

let cache: IntentCache | null = null;

/** The model call through Rust (the page may not reach 127.0.0.1:11434 itself). */
const tauriChat = (r: IntentRequest) => invoke<IntentReply>("argus_intent", { model: r.model, system: r.system, text: r.text, format: r.format ?? null, tools: r.tools ?? null, maxTokens: r.maxTokens });

/** How long the whole step may take before today's behavior takes over. */
export const INTENT_MS = 4500;
/** With "Ask the smart model when unsure" on (it reloads a big model: 10–30 s measured). */
export const SMART_MS = 30_000;

/** True when the model step took the sentence (ran a command or answered as chat). */
export async function tryIntent(text: string, d: Decision, r: ConvoRoute): Promise<boolean> {
  const h = rt.host;
  // Letter soup from noise ("OX-O-D-2") once turned the lights on: never the model's to guess.
  if (!h || !rt.s.understand || !haveBrain() || isGarbled(cleanTranscript(text))) return false;
  const [{ intentGate }, L, C] = await Promise.all([import("../voice/intent/order"), import("../voice/intent/layer"), import("../voice/intent/cache")]);
  if (!intentGate(r, d, L.intentLists().request(text))) return false;
  cache ??= new C.IntentCache();
  // "Forget that" blocked this wording: no remembered answer and nothing learned.
  const blocked = h.store.brain.phrasings.some((p) => p.blocked && p.said === normalize(text));
  if (blocked) cache.drop(text);
  h.set({ reply: "Understanding…" });
  const a = await L.understandAny(text, {
    chat: tauriChat,
    chatty: r.kind === "chat",
    quick: quickBrain(),
    hard: rt.s.understandSmart ? rt.s.hardModel : "",
    cache: blocked ? null : cache,
    learn: blocked ? null : (said, steps) => h.store.update((b) => learnFromAi(b, said, steps)),
    // Called on the controller: passed bare it lost `this`, threw, and no rewrite ever ran in the app.
    decide: (t) => h.decide(t),
    timeoutMs: rt.s.understandSmart ? SMART_MS : INTENT_MS,
  }).catch(() => null);
  if (a?.kind === "run") {
    rt.mem.add({ who: "owner", text, at: Date.now(), intent: "cmd" });
    await h.plan(a.steps, "");
    return true;
  }
  if (a?.kind === "chat" && r.kind !== "chat" && rt.s.chat && chattable(text)) return void chatAnswer(text, false), true;
  return false;
}
