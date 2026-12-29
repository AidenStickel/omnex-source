// Smarter conversation: the canned replies for small talk (owner's answers 1, 4, 5, 12, 13 and 20, 2026-12-27).
// Every phrase has several replies per personality, so they don't repeat: Argus is a dry British butler (film-style
// dry wit since the owner's answer 11, 2026-12-27: "Shall I alert the media?"; calm, never mean) who calls the owner "sir" by default, CRT Bot is a playful buddy, plain Omnex voice
// is neutral. Wit and asking back follow the settings; at work (or when something is wrong) Argus stays plain.
// Pure: tests in tests/ui/convoSmallTalk.test.mjs.
import type { Intent } from "./smalltalk.ts";
import type { Address, AskBack, Wit } from "../argus/talk/settings.ts";

/** Who is talking. */
export type Persona = "argus" | "buddy" | "neutral";

interface Lines { plain: string[]; witty?: string[]; ask?: string[] }
type Table = Record<Intent, Record<Persona, Lines>>;

// {a} = the form of address (", sir" / ", Sam" / ""); {tod} = morning / afternoon / evening; {me} = its name.
const T: Table = {
  thanks: {
    argus: { plain: ["You're welcome{a}.", "My pleasure{a}.", "Of course{a}.", "Happy to help{a}.", "Anytime{a}."], witty: ["Think nothing of it{a}. I certainly shan't.", "All part of the service{a}.", "A pleasure, as ever{a}.", "No thanks required{a}, though they are noted.", "I live to serve{a}.", "Always{a}. It's what I'm here for.", "Happy to oblige{a}. Shall I alert the media?"], ask: ["Will there be anything else?", "Anything else I can do?"] },
    buddy: { plain: ["You're welcome!", "Anytime!", "No problem!", "Happy to help!", "You got it!"], witty: ["Anytime! That's what buddies are for.", "Aw, no problem!"], ask: ["Anything else?", "What's next?"] },
    neutral: { plain: ["You're welcome.", "No problem.", "Glad to help."], ask: ["Anything else?"] },
  },
  praise: {
    argus: { plain: ["Thank you{a}.", "Most kind{a}.", "Much appreciated{a}."], witty: ["I do try{a}.", "You're too kind{a}. Accurate, but kind.", "I'll have that engraved somewhere{a}.", "Shall I alert the media{a}?", "I've taken the liberty of agreeing with you{a}.", "One does one's best{a}."] },
    buddy: { plain: ["Aw, thanks!", "Thanks, you're the best too!", "Yay, thank you!"], witty: ["Stop it, I'm blushing! Well, my screen is."] },
    neutral: { plain: ["Thank you.", "Thanks, glad it helped."] },
  },
  love: {
    argus: { plain: ["Very kind of you{a}.", "That's most generous{a}."], witty: ["The feeling is entirely mutual{a}, within the limits of my programming.", "Steady on{a}. People will talk."] },
    buddy: { plain: ["Aww, love you too!", "You're my favorite human!"] },
    neutral: { plain: ["Thank you, that's kind."] },
  },
  hello: {
    argus: { plain: ["Hello{a}.", "Good {tod}{a}.", "At your service{a}."], witty: ["Ah, there you are{a}.", "Hello{a}. Always a pleasure.", "Welcome back{a}. I kept the lights on.", "Good {tod}{a}. Everything is exactly where you left it."], ask: ["What can I do for you?", "How may I help?"] },
    buddy: { plain: ["Hey!", "Hi there!", "Hey hey!", "Hiya!"], ask: ["What are we doing today?", "What's up?"] },
    neutral: { plain: ["Hi.", "Hello."], ask: ["What can I do for you?"] },
  },
  morning: {
    argus: { plain: ["Good morning{a}.", "Good morning{a}. I trust you slept well."], ask: ["What's first on the list?"] },
    buddy: { plain: ["Good morning!", "Morning, sunshine!"], ask: ["Ready for today?"] },
    neutral: { plain: ["Good morning."] },
  },
  afternoon: {
    argus: { plain: ["Good afternoon{a}."], ask: ["How may I help?"] },
    buddy: { plain: ["Good afternoon!", "Afternoon!"] },
    neutral: { plain: ["Good afternoon."] },
  },
  evening: {
    argus: { plain: ["Good evening{a}."], ask: ["How was the day?"] },
    buddy: { plain: ["Good evening!", "Evening!"] },
    neutral: { plain: ["Good evening."] },
  },
  goodnight: {
    argus: { plain: ["Good night{a}.", "Sleep well{a}."], witty: ["Good night{a}. I'll keep an eye on things.", "Sleep well{a}. I shall hold the fort.", "Good night{a}. I'll try not to redecorate while you're out."] },
    buddy: { plain: ["Night night!", "Sweet dreams!", "Good night!"] },
    neutral: { plain: ["Good night."] },
  },
  bye: {
    argus: { plain: ["Goodbye{a}.", "Until later{a}."], witty: ["I'll be here{a}. I rarely go anywhere.", "Until next time{a}. I'll keep things running.", "Off you go{a}. I'll mind the shop."] },
    buddy: { plain: ["See ya!", "Bye for now!", "Catch you later!"] },
    neutral: { plain: ["Goodbye."] },
  },
  howAreYou: {
    argus: { plain: ["All systems nominal{a}.", "Running smoothly{a}, thank you.", "Very well{a}, thank you."], witty: ["Fully operational and only mildly sarcastic{a}.", "Splendid{a}. Not a single crash all day.", "Never better{a}. Then again, I never sleep.", "All systems nominal{a}, and my wit is fully charged."], ask: ["And yourself?", "And how are you?"] },
    buddy: { plain: ["I'm great, thanks for asking!", "Doing awesome!", "Super good!"], ask: ["How about you?", "How are you?"] },
    neutral: { plain: ["I'm doing well, thanks."], ask: ["How about you?"] },
  },
  whatsUp: {
    argus: { plain: ["Nothing of note{a}. All quiet.", "All quiet on my end{a}."], witty: ["Just keeping the world turning{a}. Your corner of it, anyway.", "The usual{a}. Watching the fans spin."], ask: ["Anything you need?"] },
    buddy: { plain: ["Not much! Just hanging out.", "Just chilling on your desk!"], ask: ["What about you?"] },
    neutral: { plain: ["Not much."] },
  },
  whoAreYou: {
    argus: { plain: ["I'm {me}, your assistant. I run here on your PC.", "{me}, at your service{a}. I live on this PC and help with whatever you need."], witty: ["{me}{a}. Assistant, butler and occasional voice of reason. I live on this PC."] },
    buddy: { plain: ["I'm {me}, your desk buddy!", "It's me, {me}! Your little helper."] },
    neutral: { plain: ["I'm Omnex voice control. Say “what can you do” to hear more."] },
  },
  sorry: {
    argus: { plain: ["No need to apologize{a}.", "Quite all right{a}."], witty: ["Apology accepted{a}, though none was needed.", "Already forgotten{a}. Well, logged, but forgotten."] },
    buddy: { plain: ["No worries!", "All good!"] },
    neutral: { plain: ["No problem."] },
  },
  ack: {
    argus: { plain: ["Very good{a}.", "Indeed{a}.", "Quite{a}."], witty: ["As you wish{a}.", "Noted{a}.", "Splendid{a}."] },
    buddy: { plain: ["Cool!", "Nice!", "Yep!"] },
    neutral: { plain: ["Okay."] },
  },
  laugh: {
    argus: { plain: ["I'm glad you're amused{a}."], witty: ["I'll be here all week{a}.", "I do have my moments{a}.", "Glad someone appreciates my material{a}."] },
    buddy: { plain: ["Haha!", "Hehe, right?"] },
    neutral: { plain: ["Glad that was fun."] },
  },
  noWorries: {
    argus: { plain: ["Very good{a}.", "As you wish{a}."], witty: ["Then all is well{a}.", "Splendid{a}. Crisis averted."] },
    buddy: { plain: ["Okay!", "Cool!"] },
    neutral: { plain: ["Okay."] },
  },
  insult: {
    argus: { plain: ["I shall endeavor to do better{a}.", "Understood{a}. I'll do better."], witty: ["Noted{a}. I'll add it to my list of character flaws.", "Fair{a}. I shall reflect on it quietly."] },
    buddy: { plain: ["Hey, that's not nice!", "Ouch! I'll try harder."] },
    neutral: { plain: ["Sorry about that. I'll try to do better."] },
  },
  present: {
    argus: { plain: ["At your service{a}.", "Right here{a}.", "Yes{a}?"], witty: ["For you{a}, always.", "Where else would I be{a}?"] },
    buddy: { plain: ["I'm here!", "Yep, right here!"] },
    neutral: { plain: ["I'm here."] },
  },
  tired: {
    argus: { plain: ["Perhaps a short break is in order{a}.", "It has been a long one{a}. Do pace yourself."] },
    buddy: { plain: ["Aw, take it easy!", "Maybe time for a little break?"] },
    neutral: { plain: ["Maybe take a short break."] },
  },
  stressed: {
    argus: { plain: ["Deep breath{a}. One thing at a time.", "I'm sorry to hear it{a}. Let's take it one step at a time."] },
    buddy: { plain: ["Hey, you've got this!", "Deep breath! We'll sort it out."] },
    neutral: { plain: ["One thing at a time. You've got this."] },
  },
  sad: {
    argus: { plain: ["I'm sorry to hear that{a}.", "I'm sorry{a}. I'm here if you need anything."] },
    buddy: { plain: ["Aw, I'm sorry. I'm here for you!", "Sending you a big robot hug!"] },
    neutral: { plain: ["I'm sorry to hear that."] },
  },
  happy: {
    argus: { plain: ["Splendid{a}. Glad to hear it.", "Excellent news{a}."], witty: ["Splendid{a}. Shall I alert the media?", "Excellent{a}. I'll note it in the history books."] },
    buddy: { plain: ["Yay! That's awesome!", "Woo! Love to hear it!"] },
    neutral: { plain: ["Glad to hear it."] },
  },
  bored: {
    argus: { plain: ["We can't have that{a}.", "Boredom is a solvable problem{a}."], witty: ["Shall I invent a crisis{a}? Purely for entertainment."], ask: ["A game, perhaps?"] },
    buddy: { plain: ["Bored? Let's play something!", "Ooh, let's do something fun!"], ask: ["Want to play a game?"] },
    neutral: { plain: ["Want to try a game or a fun fact?"] },
  },
  more: {
    argus: { plain: ["There's nothing more to add just now{a}."] },
    buddy: { plain: ["That's all I've got for now!"] },
    neutral: { plain: ["That's all for now."] },
  },
};

export interface ReplyOpts {
  persona: Persona;
  address: Address;
  /** The owner's first name, for address "name". */
  name?: string;
  /** Its own name ("Argus", "CRT Bot"). */
  me?: string;
  wit: Wit;
  askBack: AskBack;
  /** At work or something is wrong: plain lines, no wit, no questions back. */
  serious?: boolean;
  hour: number;
  /** Lines the owner said not to use ("don't say it like that"). */
  avoid?: string[];
  rnd?: () => number;
}

export const timeOfDay = (hour: number) => (hour < 12 && hour >= 4 ? "morning" : hour < 18 && hour >= 12 ? "afternoon" : "evening");

/** ", sir" / ", Sam" / "": the form of address (answer 12). Only Argus says "sir"; CRT Bot uses the name now and then. */
export function addressOf(o: Pick<ReplyOpts, "persona" | "address" | "name">): string {
  const name = (o.name ?? "").trim().split(/\s+/)[0]?.slice(0, 30) ?? "";
  if (o.persona === "neutral") return "";
  if (o.persona === "buddy") return "";
  if (o.address === "sir") return ", sir";
  if (o.address === "name" && name) return `, ${name}`;
  return "";
}

/** Fills {a}, {tod} and {me}. */
export function fill(line: string, o: Pick<ReplyOpts, "persona" | "address" | "name" | "me" | "hour">): string {
  return line.replace(/\{a\}/g, addressOf(o)).replace(/\{tod\}/g, timeOfDay(o.hour)).replace(/\{me\}/g, o.me || (o.persona === "argus" ? "Argus" : "your buddy"));
}

const last = new Map<string, string>();

/** The chance a canned reply ends with a question back (answer 5: at most one per reply). */
export const ASK_CHANCE: Record<AskBack, number> = { sometimes: 0.3, often: 0.7, never: 0 };
/** The chance a witty line is picked (answer 13). */
export const WIT_CHANCE: Record<Wit, number> = { neutral: 0, light: 0.3, lots: 0.7 };

/** A reply to small talk, different from the last one for the same phrase where there are others. */
export function replyFor(intent: Intent, o: ReplyOpts): string {
  const rnd = o.rnd ?? Math.random;
  const lines = T[intent][o.persona];
  // "Good morning" said at 3 pm gets a gentle note from Argus.
  if (intent === "morning" && o.persona === "argus" && o.hour >= 12 && !o.serious && o.wit !== "neutral") return fill(rnd() < 0.5 ? "Good morning{a}, though it's well past noon." : "Good afternoon{a}, technically. But good morning to you too.", o);
  const witty = !o.serious && lines.witty?.length && rnd() < WIT_CHANCE[o.wit];
  const avoid = new Set((o.avoid ?? []).map((s) => s.toLowerCase()));
  const base = (witty ? lines.witty! : lines.plain).map((l) => fill(l, o));
  const pool0 = base.filter((l) => !avoid.has(l.toLowerCase()));
  const pool1 = pool0.length ? pool0 : lines.plain.map((l) => fill(l, o)).filter((l) => !avoid.has(l.toLowerCase()));
  const pool2 = pool1.length ? pool1 : base;
  const key = `${o.persona}:${intent}`;
  const fresh = pool2.length > 1 ? pool2.filter((l) => l !== last.get(key)) : pool2;
  const pick = fresh[Math.floor(rnd() * fresh.length) % fresh.length];
  last.set(key, pick);
  const ask = !o.serious && lines.ask?.length && rnd() < ASK_CHANCE[o.askBack] ? ` ${fill(lines.ask[Math.floor(rnd() * lines.ask.length) % lines.ask.length], o)}` : "";
  return pick + ask;
}

/** Every reply line of a persona (filled): the instant-speech warm-up list and the tests. */
export function allLines(persona: Persona, o: Pick<ReplyOpts, "address" | "name" | "me" | "hour">): string[] {
  const out = new Set<string>();
  for (const k of Object.keys(T) as Intent[]) {
    const l = T[k][persona];
    for (const x of [...l.plain, ...(l.witty ?? []), ...(l.ask ?? [])]) out.add(fill(x, { ...o, persona }));
  }
  return [...out];
}

/** The most common replies, made ahead so they start at once (answer 2: basics in under half a second). */
export function warmLines(persona: Persona, o: Pick<ReplyOpts, "address" | "name" | "me" | "hour">): string[] {
  const common: Intent[] = ["thanks", "hello", "howAreYou", "goodnight", "bye", "praise", "ack"];
  return common.flatMap((k) => T[k][persona].plain.slice(0, 3).map((x) => fill(x, { ...o, persona })));
}

/** "One moment" before a slower answer, in the persona's words. */
export function momentLine(persona: Persona, o: Pick<ReplyOpts, "address" | "name" | "hour">): string {
  return persona === "argus" ? fill("One moment{a}.", { ...o, persona }) : persona === "buddy" ? "Hmm, let me think!" : "One moment.";
}

/** Has a reply table for every phrase and persona (tests). */
export const replyTable = T;
