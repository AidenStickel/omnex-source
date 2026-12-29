// Argus's spoken answers (owner's answer 4 and the speed numbers of 2026-12-27). A plain spoken question goes to a
// local Ollama model with thinking off (route.ts picks qwen3:1.7b or qwen4:35b-a3b) and is spoken sentence by
// sentence: each finished sentence is made ahead in the main voice (the lessons' prepare approach, v3/prerender.ts)
// while the one before plays, because the Atlas voice makes speech at only 0.6× real time. Talking over it stops it.
// Anything else (tasks, @mentions, no model) stays with the companion chat's full agent.
import { Channel, invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import type { VoiceController } from "../../voice/controller";
import { TELL_EVENT } from "../../companion/events";
import { inHours, quietHours } from "../../voice/v3/quiet";
import { systemPrompt } from "./personality";
import { isPlainQuestion, modelFor, pickRoute } from "./route";
import { Speakable } from "../../voice/v3/firstSentence";
import { handoffState, HANDOFF_SAY } from "../../voice/v3/twoBrains";
import { talk, whispering } from "./state";
import { splitSentences } from "../../voice/text";

const ctlOf = async () => (await import("../../../components/VoiceControl")).voiceController() as VoiceController;
const bubble = (text: string) => void emit(TELL_EVENT, { op: "say", arg: text }).catch(() => {});
let turn = 0;
/** Back to follow-up listening (the conversation goes on), unless voice control is busy, paused or asking. */
const relisten = (c: VoiceController) => (c.ui.phase === "wake" || c.ui.phase === "command") && void c.idle(true);

/** Says lines one after another in the main voice, each made while the one before plays. Stops when the owner talks
 *  over it, says something new or presses Esc. Resolves with what was said. */
export async function speakLines(next: () => Promise<string | null>, ctl?: VoiceController): Promise<string> {
  const c = ctl ?? (await ctlOf());
  const my = ++turn;
  const barges = c.barges;
  const heard = c.ui.heard;
  const stopped = () => my !== turn || c.barges !== barges || c.ui.heard !== heard;
  const said: string[] = [];
  for (;;) {
    const s = await next();
    if (s === null || stopped()) break;
    // A long answer can outlast the follow-up window: keep listening so the owner can still talk over it.
    if (c.ui.phase === "wake") void c.idle(true);
    await c.speak(s, false, undefined, true);
    said.push(s);
    if (stopped()) break;
  }
  return said.join(" ");
}

/** A whole text (a briefing), sentence by sentence with the next one made ahead. */
export async function speakText(text: string, ctl?: VoiceController): Promise<string> {
  const c = ctl ?? (await ctlOf());
  // Whisper mode: shorter (the first two sentences).
  const all = splitSentences(text);
  const parts = whispering(inHours(quietHours())) ? all.slice(0, 2) : all;
  for (const p of parts) void c.prepareSpeech(p, true);
  let i = 0;
  const said = await speakLines(async () => (i < parts.length ? parts[i++] : null), c);
  relisten(c);
  return said;
}

/** Ollama's model for this question, or null. */
export function answerModel(text: string): string | null {
  if (!talk.argus || !talk.s.fastVoice || !isPlainQuestion(text)) return null;
  return modelFor(pickRoute(text), talk.models, talk.s.quickModel, talk.s.hardModel);
}

/** hub.fast: takes a plain spoken question and answers it out loud; false leaves it to the full agent. */
export function fastAnswer(text: string, fallback: (text: string) => void): boolean {
  const model = answerModel(text);
  if (!model) return false;
  void answer(text, model, fallback);
  return true;
}

async function answer(text: string, model: string, fallback: (text: string) => void) {
  const hard = pickRoute(text) === "hard";
  const whisper = whispering(inHours(quietHours()));
  const system = systemPrompt(talk.style, { userName: talk.userName, whisper, replyLen: talk.replyLen });
  const r = await streamReply({ model, system, text, maxTokens: whisper ? 60 : hard ? 320 : 160, fast: !hard });
  if (r.failed && !r.said) return fallback(text);
}

export interface StreamOpts {
  model: string;
  system: string;
  text: string;
  maxTokens: number;
  /** Shown in the speech bubble while it thinks (default "…"). */
  thinking?: string;
  /** The voice controller (default: the main window's). */
  ctl?: VoiceController;
  /** Fast Brain step 1: a small model kept loaded for good with a 4096 context (Rust argus_ask `fast`). */
  fast?: boolean;
  /** Fast Brain step 1: when the fast brain answers only [[SMART]] (twoBrains.ts), this smart brain answers instead. */
  handoff?: { model: string; system: string; maxTokens: number };
  /** Something already being said (a filler): the answer waits for it to end. */
  before?: Promise<void>;
}

/** Asks a local Ollama model and speaks the answer sentence by sentence as it's written (each made ahead while the
 *  one before plays). Used by Argus's fast answers and by the conversation brain (lib/convo) for every personality.
 *  Resolves with what was said, and whether the model failed. */
export async function streamReply(o: StreamOpts): Promise<{ said: string; failed: boolean; ms: number }> {
  const c = o.ctl ?? (await ctlOf());
  // Fast Brain step 1, Task 4: the first clause is spoken as soon as it's written (firstSentence.ts).
  const cut = new Speakable();
  // Task 3: the fast brain's answer is held until it's clear it isn't the handover.
  let sofar = "";
  let gate = (o.handoff ? "wait" : "no") as "yes" | "no" | "wait";
  const feed = (piece: string) => {
    if (gate === "no") return cut.push(piece);
    sofar += piece;
    gate = handoffState(sofar);
    return gate === "no" ? cut.push(sofar) : [];
  };
  const queue: string[] = [];
  let done = false;
  let failed = false;
  let got = false;
  let wake: (() => void) | null = null;
  const poke = () => (wake?.(), (wake = null));
  const push = (s: string) => {
    queue.push(s);
    void c.prepareSpeech(s, true);
    poke();
  };
  const ch = new Channel<string>();
  ch.onmessage = (piece) => ((got = true), feed(piece).forEach(push));
  bubble(o.thinking ?? "…");
  const t0 = performance.now();
  invoke<string>("argus_ask", { model: o.model, system: o.system, text: o.text, maxTokens: o.maxTokens, fast: o.fast ?? false, onEvent: ch })
    // Nothing streamed (the channel failed): the whole answer still comes back.
    .then((all) => {
      if (!got && typeof all === "string") feed(all).forEach(push);
      if (gate === "wait" && sofar.trim()) (gate = "no"), cut.push(sofar).forEach(push);
      if (gate !== "yes") cut.end().forEach(push);
    })
    .catch(() => (failed = true))
    .finally(() => ((done = true), poke()));
  await o.before;
  const said = await speakLines(async () => {
    for (;;) {
      if (queue.length) return queue.shift() ?? null;
      if (done) return null;
      await new Promise<void>((r) => (wake = r));
    }
  }, c);
  if ((gate as string) === "yes" && o.handoff) {
    // The fast brain wasn't sure: say so at once (pre-rendered), then the smart brain answers.
    console.debug(`[argus] ${o.model} handed over to ${o.handoff.model}`);
    const before = c.speak(HANDOFF_SAY, false, undefined, true);
    return streamReply({ ...o, model: o.handoff.model, system: o.handoff.system, maxTokens: o.handoff.maxTokens, fast: false, handoff: undefined, ctl: c, before });
  }
  if (said) bubble(said);
  const ms = Math.round(performance.now() - t0);
  console.debug(`[argus] ${o.model} answered in ${ms} ms`);
  relisten(c);
  return { said, failed, ms };
}
