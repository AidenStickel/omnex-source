// Smarter conversation, the running part (owner's 20 answers, 2026-12-27; spec 2026-12-27-argus-conversation.md).
// Installed on voice control after start-up (VoiceControl.tsx, lazy): every sentence that reaches the controller's
// command step comes here first (controller.convo.take). Small talk gets an instant canned reply in the speaker's
// personality (Argus: dry British butler; CRT Bot: playful buddy; plain voice: neutral); anything that isn't a
// command goes to the local brain (chatRun.ts) and is answered in place, by voice; commands still win. Also: "call
// me …", "don't say it like that", "good answer" / "bad answer", "what can you do", several asks in one sentence
// (the setting), the best-guess wording ("I believe you meant … Shall I?") and the gentle mood offers.
import { listen } from "@tauri-apps/api/event";
import { api } from "../api";
import type { VoiceController } from "../voice/controller";
import type { Decision } from "../voice/v3/resolve";
import { describeStep, needsConfirm } from "../voice/commands";
import { splitParts } from "../voice/smart";
import { YES_NO } from "../voice/v3/choice";
import { CATALOG } from "../voice/catalog";
import { COMPANION_SETTINGS_EVENT, decodeCompanion } from "../companion/settings";
import { onCam } from "../camera/camEvents";
import { decodeTalk, encodeTalk, talkKey, type TalkSettings } from "../argus/talk/settings";
import { talk } from "../argus/talk/state";
import { routeOf, stripLeadName, type Decided } from "./classify";
import { addRating, avoided, avoidLine, noteMiss } from "./learn";
import { replyFor, warmLines } from "./replies";
import { canDo, howTo, noHowTo } from "./selfhelp";
import { MOOD_INTENTS, smallTalkOf, type Intent } from "./smalltalk";
import { moodFromFace, MOOD_OFFER, offerOk, statusQuip } from "./signature";
import { chatAnswer, ensureModels, haveBrain, quickBrain, whileLooking } from "./chatRun";
import { historyBlock } from "./context";
import { wantsTools } from "../argus/agent/tools";
import { knownApp } from "../voice/v3/reflex";

const APP_STEPS = new Set(["open_app", "switch_app"]);
import { tryIntent } from "./intentHook";
import { exactAnswer, exactFirst } from "./exact";
import { followOn, selfCorrect } from "./correct";
import { pickPlainer } from "../voice/intent/plainer";
import { controlLive } from "../argus/control/state";
import { addr, meName, ownerName, persona, rt, sayLine, serious, type ConvoHost } from "./live";



let listening = false;


function apply(raw: Record<string, string>) {
  rt.s = decodeTalk(raw);
  rt.c = decodeCompanion(raw);
}

/** Hooks the layer onto voice control (again after each settings load: cheap, idempotent). */
export function installConvo(ctl: VoiceController, raw: Record<string, string>) {
  apply(raw);
  const h = ctl as unknown as ConvoHost;
  rt.host = h;
  ctl.convo = { take: (text, d) => take(text, d), ask: (q, cand) => askWording(q, cand) };
  if (!listening) {
    listening = true;
    void listen(COMPANION_SETTINGS_EVENT, () => void api.settingsAll().then(apply).catch(() => {}));
    onCam((e) => {
      if (e.kind !== "expr") return;
      const m = moodFromFace(e.id);
      if (m) rt.mood = { mood: m, at: e.at };
    });
    void ensureModels();
    void import("./greet").then((m) => m.startGreeter()).catch(() => {});
    // The common replies are made ahead in the main voice, so "thank you" → "You're welcome, sir." starts at once.
    window.setTimeout(() => warm(), 8000);
  }
}

function warm() {
  const h = rt.host;
  if (!h || !rt.s.smallTalk) return;
  const lines = warmLines(persona(), { address: rt.s.address, name: ownerName(), me: meName(), hour: new Date().getHours() });
  for (const l of lines.slice(0, 12)) void h.prepareSpeech(l, true);
}

const decided = (d: Decision): Decided => ({
  kind: d.kind,
  actions: d.kind === "run" ? d.steps.map((st) => (st.action === "companion" ? `companion:${String(st.args.op ?? "")}` : st.action)) : [],
  via: d.kind === "run" ? d.via : undefined,
});

export const replyOpts = () => ({ persona: persona(), address: rt.s.address, name: ownerName(), me: meName(), wit: rt.s.wit, askBack: rt.s.askBack, serious: serious(), hour: new Date().getHours(), avoid: rt.host ? avoided(rt.host.store.brain) : [] });


/** Answer 6: Argus words its best guess as a question it can act on. */
function askWording(q: string, candidate: string): string {
  if (persona() !== "argus" || !/^Did you mean/.test(q)) return q;
  const a = rt.s.address === "sir" ? ", sir" : "";
  return `I believe you meant “${candidate}”${a}. Shall I?`;
}

/** The plain-code steps before any model (Argus Brain 2): an exact answer (sums, dates, units), then the built-in
 *  phrase an everyday wording means ("it's too dark in here"). True when one took the sentence. */
async function plainly(text: string, bare: string, d: Decision, now: number): Promise<boolean> {
  const h = rt.host!;
  if (exactFirst(d)) {
    const say = exactAnswer(bare || text, { now: new Date(now), turns: rt.mem.recent(now) });
    if (say) return void sayLine(say, { owner: text, intent: "exact" }), true;
  }
  const p = pickPlainer(bare || text, d, (t) => h.decide(t), controlLive.protocols.map((x) => x.name), h.apps ?? []);
  // "Get my little game thing going" is no program called "little game thing": left to the brain (JARVIS part 1).
  if (!p || p.d.steps.some((s) => APP_STEPS.has(s.action) && typeof s.args.name === "string" && !knownApp(s.args.name, h.apps ?? []))) return false;
  rt.mem.add({ who: "owner", text, at: now, intent: "cmd" });
  await h.plan(p.d.steps, "");
  return true;
}

/** Questions about this PC or the owner's day, and "if … then …": the local model looks things up (and does what was
 *  asked) before it answers (argus/agent). False: no tool helped. */
async function tools(text: string): Promise<boolean> {
  const h = rt.host!;
  if (!rt.s.chat || !wantsTools(text) || !haveBrain()) return false;
  h.set({ reply: "Looking…" });
  const heard = h.ui?.heard;
  const r = await whileLooking(import("../argus/agent/run").then((m) => m.useTools(text, h, { model: quickBrain(), protocols: controlLive.protocols.map((p) => p.name), history: historyBlock(rt.mem.recent(), meName()), sir: addr() }))).catch(() => null);
  // Something new was said meanwhile: this answer is out of date.
  if (heard !== h.ui?.heard) return true;
  if (!r) return false;
  if (r.facts) return void chatAnswer(text, false, r.facts), true;
  if (!r.later.length) return void (await sayLine(r.say || "Done.", { owner: text, intent: "tool" })), true;
  // Commands that always ask have their own question.
  if (r.later.every(needsConfirm)) return void (r.say && (await sayLine(r.say, { owner: text, intent: "tool" })), await h.plan(r.later, "")), true;
  // Not one of the easy-to-undo commands, or an email or a page decided it: always the owner's yes first.
  const q = `${r.say} ${r.question}`.trim();
  rt.mem.add({ who: "owner", text, at: Date.now(), intent: "tool" });
  await h.askFor(q, YES_NO, [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], (id) => (id === "yes" ? h.plan(r.later, "") : sayLine("Very well. Nothing done.")));
  return true;
}

async function take(text: string, d: Decision): Promise<boolean> {
  const h = rt.host;
  if (!h) return false;
  // "Argus, open Spotify" inside a conversation: the older phrase lists only know the wake word, not the name.
  const bare = stripLeadName(text, meName());
  if (bare && bare !== text.trim() && d.kind !== "run" && d.kind !== "correction" && h.decide(bare).kind === "run") return void h.command(bare), true;
  const now = Date.now();
  // First-try score (JARVIS brain): a correction counts against the request before it.
  if (d.kind === "correction") void import("../argus/brain/firstTry").then((m) => m.noteNow(text, true)).catch(() => {});
  // "Set a timer for five, no, ten minutes" means ten.
  const meant = d.kind === "correction" ? null : selfCorrect(bare || text, (t) => h.decide(t));
  if (meant) return void h.command(meant), true;
  if (await plainly(text, bare, d, now)) return true;
  // "What about tomorrow?": the last question again with the new words.
  const asked = d.kind === "run" || d.kind === "correction" ? undefined : rt.mem.recent(now).filter((t) => t.who === "owner").pop();
  const next = asked && now - asked.at < 2 * 60_000 ? followOn(bare || text, asked.again ?? asked.text, (t) => h.decide(t), (t) => exactAnswer(t, { now: new Date(now) }) !== null) : null;
  if (next) {
    await h.command(next);
    // Kept as said for the talk, and as understood for the next "what about …".
    const t = rt.mem.recent().filter((x) => x.who === "owner").pop();
    if (t) t.again = next;
    return true;
  }
  const last = rt.mem.lastReply(now);
  if (!haveBrain() && rt.s.chat) await Promise.race([ensureModels(), new Promise((r) => window.setTimeout(r, 1500))]);
  const r = routeOf(text, decided(d), { smallTalk: rt.s.smallTalk, chat: rt.s.chat, persona: persona(), sinceReply: last ? now - last.at : Number.POSITIVE_INFINITY, brain: haveBrain() });
  // JARVIS brain (argus/brain): understand, then act with Omnex's abilities. Canned replies and the reflex layer stay instant.
  if (!CANNED.has(r.kind) && d.kind !== "correction" && (await import("../argus/brain/take").then((m) => m.brainTake(text, d)).catch(() => false))) return true;
  if (d.kind !== "run" && d.kind !== "correction" && (await tools(text))) return true;
  switch (r.kind) {
    case "command":
    case "unclear":
      // Nothing ran: the local model may still understand the wording (intentHook.ts), before "Did you mean …?".
      if (await tryIntent(text, d, r)) return true;
      rt.mem.add({ who: "owner", text, at: now, intent: "cmd" });
      return false;
    case "multi":
      return multi(text, d);
    case "small":
      return void small(r.intent, text), true;
    case "lead": {
      const d2 = h.decide(r.rest);
      if (d2.kind === "run") return void h.command(r.rest), true;
      if (await plainly(r.rest, r.rest, d2, now)) return true;
      if (smallTalkOf(r.rest)) return void small(r.intent, text), true;
      // "Hey august, turn on the lights": the rest may still be a request the model understands.
      if (await tryIntent(r.rest, d2, { kind: "chat", more: false })) return true;
      if (rt.s.chat && haveBrain()) return void chatAnswer(text, false), true;
      return void small(r.intent, text), true;
    }
    case "chat":
      // "I can't see anything" sounds like chat but is a request: the model step looks first.
      if (await tryIntent(text, d, r)) return true;
      return void chatAnswer(r.text ?? text, r.more), true;
    case "selfhelp":
      return void selfHelp(r.what, r.query, text), true;
    case "rate":
      return void rate(r.good, text), true;
    case "fixReply": {
      const what = r.avoid || last?.text || "";
      if (what) h.store.update((b) => avoidLine(b, what));
      return void sayLine(persona() === "argus" ? `Understood${addr()}. I won't say that again.` : persona() === "buddy" ? "Got it, I won't say that again!" : "Okay, I won't say that again.", { owner: text, intent: "fix" }), true;
    }
    case "address":
      void save("address", r.to);
      return void sayLine(r.to === "none" ? "As you wish. No more formalities." : r.to === "sir" ? "Very good, sir." : `Very good${ownerName() ? `, ${ownerName()}` : ""}.`, { owner: text, intent: "address" }), true;
    case "callMe":
      void save("callName", r.name).then(() => save("address", "name"));
      rt.s = { ...rt.s, address: "name" };
      return void sayLine(persona() === "argus" ? `Very good, ${r.name}. I shall call you that.` : `Okay, ${r.name}!`, { owner: text, intent: "address" }), true;
  }
}


async function save<K extends keyof TalkSettings>(k: K, v: TalkSettings[K]) {
  rt.s = { ...rt.s, [k]: v };
  talk.s = { ...talk.s, [k]: v };
  await api.settingsSet(talkKey(k), encodeTalk(v)).catch(() => {});
}

/** A canned reply; Argus's "how are you" is a status quip with real readings; moods may bring a gentle offer. */
async function small(intent: Intent, said: string) {
  const o = replyOpts();
  let line = replyFor(intent, o);
  if (intent === "howAreYou" && o.persona === "argus" && rt.s.signature && !rt.typing && Math.random() < 0.5) {
    const hl = await import("../argus/guardian/watch").then((m) => m.guardianHealth()).catch(() => null);
    const r = hl ? { cpu: hl.cpuLoad ?? undefined, gpuTemp: hl.gpu?.heatC ?? undefined, ramPct: hl.ramTotalMb ? (hl.ramUsedMb / hl.ramTotalMb) * 100 : undefined } : null;
    line = statusQuip(r, { address: rt.s.address, name: ownerName() });
  }
  const mood = MOOD_INTENTS[intent];
  if (mood) rt.mood = { mood, at: Date.now() };
  const offer = mood && rt.s.mood && !rt.typing && offerOk({ on: true, proactivity: rt.s.proactivity, lastOffer: rt.lastOffer, now: Date.now(), mood }) ? MOOD_OFFER[mood] : undefined;
  if (!offer) return sayLine(line, { owner: said, intent });
  rt.lastOffer = Date.now();
  rt.mem.add({ who: "owner", text: said, at: Date.now(), intent });
  const q = `${line} ${offer[o.persona]}`;
  await rt.host!.askFor(q, YES_NO, [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], async (id) => {
    if (id === "yes") return rt.host!.command(offer.command);
    await sayLine(o.persona === "argus" ? `Very good${addr()}.` : "Okay!");
  });
}

/** Answer 16: what it can do, and how to make it do something, from the command lists. */
async function selfHelp(what: "all" | "how", query: string, said: string) {
  const h = rt.host!;
  const entries = CATALOG.map((e) => ({ group: e.group, describe: e.describe, example: e.example }));
  if (what === "all") {
    h.set({ help: true, panel: true });
    return sayLine(canDo(entries, persona()), { owner: said, intent: "help" });
  }
  const a = howTo(query, entries, (p) => h.decide(p).kind === "run") ?? noHowTo(persona());
  return sayLine(a, { owner: said, intent: "help" });
}

/** Answer 19: "good answer" / "bad answer" right after a reply. */
export async function rate(good: boolean, said = "") {
  const h = rt.host;
  if (!h || !rt.s.rateReplies) return;
  const turns = rt.mem.recent();
  let reply: (typeof turns)[number] | undefined;
  let q = "";
  for (let i = turns.length - 1; i >= 0; i--) {
    if (!reply && turns[i].who === "me") reply = turns[i];
    else if (reply && turns[i].who === "owner") {
      q = turns[i].text;
      break;
    }
  }
  if (reply) h.store.update((b) => addRating(b, { at: Date.now(), q, reply: reply!.text, model: reply!.model ?? "", route: reply!.route ?? "canned", good }));
  // A bad answer usually means it misunderstood: the question goes in the weekly report.
  if (!good && q) h.store.update((b) => noteMiss(b, q));
  const p = persona();
  const line = good ? (p === "argus" ? `Thank you${addr()}. Noted.` : p === "buddy" ? "Yay, thanks!" : "Thanks, noted.") : p === "argus" ? `Noted${addr()}. I'll do better.` : p === "buddy" ? "Oops, noted! I'll do better." : "Noted. I'll do better.";
  if (said) await sayLine(line, { owner: said, intent: "rate" });
}

/** Camera thumbs right after a reply rate it (camera/actions.ts asks first). True when it took the thumb. */
export function rateByThumb(good: boolean): boolean {
  const last = rt.mem.lastReply();
  if (!last || Date.now() - last.at > 30_000 || !rt.s.rateReplies) return false;
  void rate(good, "").then(() => sayLine(good ? (persona() === "argus" ? `Thank you${addr()}.` : "Thanks!") : persona() === "argus" ? `Noted${addr()}.` : "Noted!"));
  return true;
}

/** Answer 14: several asks in one sentence. "all": run them all and say the results as one confirm (default);
 *  "first": only the first; "each": ask before each. */
function multi(text: string, d: Decision): boolean {
  const h = rt.host!;
  if (rt.s.multi === "all" || d.kind !== "run") {
    h.sayAll = true;
    return false;
  }
  const parts = splitParts(text).map((p) => ({ text: p, d: h.decide(p) })).filter((p) => p.d.kind === "run") as { text: string; d: Decision & { kind: "run" } }[];
  if (parts.length < 2) return false;
  if (rt.s.multi === "first") {
    void h.plan(parts[0].d.steps, "").then(() => h.set({ reply: `Did the first one. Say “${parts[1].text}” when you want the next.` }));
    return true;
  }
  const askPart = async (i: number): Promise<void> => {
    if (i >= parts.length) return;
    const desc = parts[i].d.steps.map(describeStep).join(", then ").replace(/^./, (c) => c.toLowerCase());
    await h.askFor(`Shall I ${desc}?`, YES_NO, [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], async (id) => {
      if (id === "yes") await h.plan(parts[i].d.steps, "");
      await askPart(i + 1);
    });
  };
  void askPart(0);
  return true;
}

/** Replies that are instant and fixed: never sent to the brain. */
const CANNED = new Set(["small", "rate", "fixReply", "address", "callMe", "selfhelp"]);

const TYPED = new Set(["small", "rate", "fixReply", "address", "callMe", "selfhelp"]);

/** Typed to the companion (answer 17, same brain): small talk, ratings, "call me …" and self-help get the same reply,
 *  spoken unless quiet mode is on. Returns the reply, or null when the chat's own agent should answer. */
export async function typedTake(text: string): Promise<string | null> {
  if (!rt.host) return null;
  const last = rt.mem.lastReply();
  const r = routeOf(text, { kind: "none" }, { smallTalk: rt.s.smallTalk, chat: false, persona: persona(), sinceReply: last ? Date.now() - last.at : Number.POSITIVE_INFINITY, brain: false });
  if (!TYPED.has(r.kind) || (r.kind === "small" && r.intent === "more")) return null;
  rt.typing = true;
  const took = await take(text, { kind: "none", suggestions: [] }).finally(() => (rt.typing = false));
  return took ? (rt.mem.lastReply()?.text ?? "") : null;
}
