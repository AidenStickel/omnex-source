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
import { isPlainQuestion, modelFor, pickRoute, Sentences } from "./route";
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
  const c = await ctlOf();
  const hard = pickRoute(text) === "hard";
  const whisper = whispering(inHours(quietHours()));
  const system = systemPrompt(talk.style, { userName: talk.userName, whisper, replyLen: talk.replyLen });
  const cut = new Sentences();
  const queue: string[] = [];
  let done = false;
  let failed = false;
  let wake: (() => void) | null = null;
  const poke = () => (wake?.(), (wake = null));
  const push = (s: string) => {
    queue.push(s);
    void c.prepareSpeech(s, true);
    poke();
  };
  const ch = new Channel<string>();
  ch.onmessage = (piece) => cut.push(piece).forEach(push);
  bubble("…");
  const t0 = performance.now();
  invoke<string>("argus_ask", { model, system, text, maxTokens: whisper ? 60 : hard ? 320 : 160, onEvent: ch })
    .then(() => cut.end().forEach(push))
    .catch(() => (failed = true))
    .finally(() => ((done = true), poke()));
  const said = await speakLines(async () => {
    for (;;) {
      if (queue.length) return queue.shift() ?? null;
      if (done) return null;
      await new Promise<void>((r) => (wake = r));
    }
  }, c);
  if (failed && !said) return fallback(text);
  if (said) bubble(said);
  console.debug(`[argus] ${model} answered in ${Math.round(performance.now() - t0)} ms`);
  relisten(c);
}
