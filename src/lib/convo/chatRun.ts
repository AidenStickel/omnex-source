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
import { avoided, preferHard } from "./learn";
import { momentLine } from "./replies";
import { meName, nowMood, ownerName, persona, rt, sayLine, serious } from "./live";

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

const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), ms))]);

/** Web results (Argus Mind's search) for the question, as prompt text. */
async function webFacts(q: string): Promise<string> {
  const hits = await within(invoke<{ title: string; url: string; snippet: string }[]>("argus_search", { query: lookupQuery(q) }), 4500);
  return hits?.length ? snippetsBlock(hits) : "";
}

/** The offline Wikipedia's best article for the question (the Library), first paragraphs. */
async function wikiFacts(q: string): Promise<string> {
  const r = await within(invoke<{ hits: { kind: string; title: string; refId?: string; ref_id?: string }[] }>("search_everything", { query: lookupQuery(q), kinds: ["library"], limit: 4 }), 2500);
  const hit = (r?.hits ?? []).find((h) => h.kind === "library" && (h.refId ?? h.ref_id ?? "").includes("#"));
  if (!hit) return "";
  const ref = hit.refId ?? hit.ref_id ?? "";
  const cut = ref.indexOf("#");
  const a = await within(invoke<{ title: string; paragraphs: string[] }>("library_article", { file: ref.slice(0, cut), path: ref.slice(cut + 1) }), 2500);
  return a?.paragraphs?.length ? `${a.title}: ${a.paragraphs.filter((p) => p.length > 60).slice(0, 3).join(" ").slice(0, 1600)}` : "";
}

/** Answers a sentence out loud with the local brain. `more`: "tell me more" about the last question. */
export async function chatAnswer(text: string, more: boolean): Promise<void> {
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
  const knowledge = !more && (webAsk || isKnowledge(asked));
  const offline = rt.s.knowledge === "offline" && !webAsk;
  const route = chatRoute(asked, preferHard(h.store.brain), knowledge && !offline && isLive(asked));
  const model = pick(route);
  if (!model) return sayLine(p === "argus" ? `I'm afraid my thinking engine isn't running just now${rt.s.address === "sir" ? ", sir" : ""}. Start Ollama and ask me again.` : "The local AI isn't running right now. Start Ollama and try again.");
  const whisper = p === "argus" && whispering(inHours(quietHours()));
  // A slower answer (strong model, or a lookup) says "One moment" while it works; the answer waits for it to end.
  const slow = route === "hard" || knowledge;
  const before = slow ? h.speak(momentLine(p, { address: rt.s.address, name: ownerName(), hour: new Date().getHours() }), false, undefined, true) : undefined;
  const facts = knowledge ? await (offline ? wikiFacts(asked) : webFacts(asked).then((w) => w || wikiFacts(asked))) : "";
  const system = chatSystem({
    persona: p, style: p === "argus" ? talk.style : undefined, me: meName(), address: rt.s.address, name: ownerName(), wit: serious() ? "neutral" : rt.s.wit, askBack: rt.s.askBack,
    more, whisper, mood: nowMood(now), history, facts, factsFrom: offline ? "wiki" : "web", avoid: avoided(h.store.brain),
  });
  const { streamReply } = await import("../argus/talk/talkAnswer");
  await before;
  const r = await streamReply({ model, system, text: more ? `${asked}\n\n(Tell me more: give the fuller version.)` : asked, maxTokens: chatTokens(route, more, whisper), ctl: h as unknown as import("../voice/controller").VoiceController });
  if (!r.said) return sayLine(p === "argus" ? `I'm afraid I lost my train of thought${rt.s.address === "sir" ? ", sir" : ""}. Ask me again?` : "Sorry, I lost that one. Ask me again?");
  rt.mem.add({ who: "me", text: r.said, at: Date.now(), route, model });
  h.set({ reply: r.said, plan: [] });
  if (p === "argus") void import("../argus/mind/ops").then((m) => m.recordTurn("argus", r.said, "voice")).catch(() => {});
}
