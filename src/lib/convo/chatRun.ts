// Smarter conversation: a chat reply from the local brain (owner's answers 2, 3, 7, 8, 9, 10, 17 and 20). The model
// is picked per sentence (chatBrain.ts); a slower answer says "One moment" first while it works. Knowledge questions
// look things up with Argus Mind's key-less web search (the default) or, with the backup choice, the offline
// Wikipedia (Library) and no internet. The reply is spoken sentence by sentence (talkAnswer.ts) and the turn is
// kept for follow-ups; with Argus, Mind memory saves it (used only when the owner asks).
import { invoke } from "@tauri-apps/api/core";
import { modelFor, type Route } from "../argus/talk/route";
import { talk, whispering } from "../argus/talk/state";
import { inHours, quietHours } from "../voice/v3/quiet";
import { chatRoute, chatSystem, chatTokens, isKnowledge, isLive, lookupQuery, snippetsBlock, stripWeb, wantsWeb } from "./chatBrain";
import { historyBlock } from "./context";
import { wikiFacts, within } from "./offlineWiki";
import { avoided, preferHard } from "./learn";
import { momentLine } from "./replies";
import { meName, nowMood, ownerName, persona, rt, sayLine, serious } from "./live";
import { HANDOFF_RULE, pickBrain } from "../voice/v3/twoBrains";

let models: string[] = [];
let loadedAt = 0;
let loading: Promise<void> | null = null;

/** Ollama's models (cached five minutes; Argus Talk's list when it has one). */
export function ensureModels(): Promise<void> {
  if (talk.models.length) models = talk.models;
  if (Date.now() - loadedAt < 5 * 60_000 && models.length) return Promise.resolve();
  loading ??= invoke<string[]>("argus_models").then((m) => void ((models = m), (loadedAt = Date.now()))).catch(() => void (loadedAt = Date.now())).finally(() => (loading = null));
  return loading;
}

const pick = (route: Route) => modelFor(route, talk.models.length ? talk.models : models, rt.s.quickModel, rt.s.hardModel);
export const haveBrain = () => !!pick("quick");
/** The quick model Ollama really has (the setting's, else the next one down the ladder). */
export const quickBrain = () => pick("quick") ?? "";
/** The strong model Ollama really has (the JARVIS brain's smart brain). */
export const smartBrain = () => pick("hard") ?? "";
/** The models Ollama has (empty until read). */
export const ollamaModels = () => (talk.models.length ? talk.models : models);


/** Says "One moment" while the tools work, unless they are done before `ms`. */
export async function whileLooking<T>(work: Promise<T>, ms = 900): Promise<T> {
  const h = rt.host;
  let spoke: Promise<void> | undefined;
  const t = window.setTimeout(() => void (spoke = h?.speak(momentLine(persona(), { address: rt.s.address, name: ownerName(), hour: new Date().getHours() }), false, undefined, true)), ms);
  const r = await work.finally(() => window.clearTimeout(t));
  await spoke;
  return r;
}

/** Web results (Argus Mind's search) for the question, as prompt text. */
async function webFacts(q: string): Promise<string> {
  const hits = await within(invoke<{ title: string; url: string; snippet: string }[]>("argus_search", { query: lookupQuery(q) }), 4500);
  return hits?.length ? snippetsBlock(hits) : "";
}

/** Answers a sentence out loud with the local brain. `more`: "tell me more" about the last question. */
export async function chatAnswer(text: string, more: boolean, looked = ""): Promise<void> {
  const h = rt.host;
  if (!h) return;
  const p = persona();
  const now = Date.now();
  // Back to listening while it thinks and talks (talking over the answer stops it; the busy watchdog stays out of it).
  if (!rt.typing) void h.idle(true, "Thinking… (you can talk again)");
  // "…, look it up online": the web for this one question, even with offline knowledge.
  const webAsk = !more && wantsWeb(text);
  const asked = more ? (rt.mem.lastAsked(now)?.text ?? text) : webAsk ? stripWeb(text) || text : text;
  const history = historyBlock(rt.mem.recent(now), meName());
  rt.mem.add({ who: "owner", text, at: now });
  if (p === "argus") void import("../argus/mind/ops").then((m) => m.recordTurn("you", text, "voice")).catch(() => {});
  const knowledge = !more && !looked && (webAsk || isKnowledge(asked));
  const offline = rt.s.knowledge === "offline" && !webAsk;
  // The tools already did the thinking: the quick model words the answer.
  const base = looked ? "quick" : chatRoute(asked, preferHard(h.store.brain), knowledge && !offline && isLive(asked));
  // Fast Brain step 1, Task 3: the smart brain also for writing, planning, code and follow-ups to a smart answer.
  const prev = rt.mem.lastReply(now);
  const route = base === "quick" && !looked && pickBrain(asked, { followUp: prev?.route === "hard" && now - prev.at < 120_000 }) === "smart" ? "hard" : base;
  const model = pick(route);
  if (!model) return sayLine(p === "argus" ? `I'm afraid my thinking engine isn't running just now${rt.s.address === "sir" ? ", sir" : ""}. Start Ollama and ask me again.` : "The local AI isn't running right now. Start Ollama and try again.");
  const whisper = p === "argus" && whispering(inHours(quietHours()));
  // A slower answer (strong model, or a lookup) says "One moment" while it works; the answer waits for it to end.
  const slow = route === "hard" || knowledge;
  const before = slow ? h.speak(momentLine(p, { address: rt.s.address, name: ownerName(), hour: new Date().getHours() }), false, undefined, true) : undefined;
  const facts = looked ? looked : knowledge ? await (offline ? wikiFacts(asked) : webFacts(asked).then((w) => w || wikiFacts(asked))) : "";
  const system = chatSystem({
    persona: p, style: p === "argus" ? talk.style : undefined, me: meName(), address: rt.s.address, name: ownerName(), wit: serious() ? "neutral" : rt.s.wit, askBack: rt.s.askBack,
    more, whisper, mood: nowMood(now), history, facts, factsFrom: looked ? "tools" : offline ? "wiki" : "web", avoid: avoided(h.store.brain), now: new Date(),
  });
  const { streamReply } = await import("../argus/talk/talkAnswer");
  await before;
  // The fast brain answers first and hands a question it isn't sure of to the smart brain ("Let me think about that.").
  const smart = route === "quick" ? pick("hard") : null;
  const handoff = smart && smart !== model ? { model: smart, system, maxTokens: chatTokens("hard", more, whisper) } : undefined;
  const r = await streamReply({ model, system: handoff ? `${system}\n\n${HANDOFF_RULE}` : system, text: more ? `${asked}\n\n(Tell me more: give the fuller version.)` : asked, maxTokens: chatTokens(route, more, whisper), ctl: h as unknown as import("../voice/controller").VoiceController, fast: route === "quick", handoff });
  if (!r.said) return sayLine(p === "argus" ? `I'm afraid I lost my train of thought${rt.s.address === "sir" ? ", sir" : ""}. Ask me again?` : "Sorry, I lost that one. Ask me again?");
  rt.mem.add({ who: "me", text: r.said, at: Date.now(), route, model });
  h.set({ reply: r.said, plan: [] });
  if (p === "argus") void import("../argus/mind/ops").then((m) => m.recordTurn("argus", r.said, "voice")).catch(() => {});
  // Argus's answer card beside him (popup cards, 2026-12-27).
  if (p === "argus") void import("../argus/talk/cardsRt").then((m) => m.answerShown(asked, r.said)).catch(() => {});
}
