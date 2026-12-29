// Companion Part 1b commands, run in the main window: fun (jokes, facts, feelings, mini games), attention,
// personality, pet care, chat and memory, the Omnex helpers. Routines, info, timers, capture and media are in
// ops1bMore.ts; the What's New tour in tourRun.ts. Existing Omnex features are reused through runStep (the
// same handlers voice commands use), so nothing is built twice. Loaded when such a command runs.
import { workspaces } from "../api";
import { askHome } from "../voice/homeAi";
import { EXTRA, runStep, type RunCtx, type RunResult } from "../voice/registry";
import { muteFor, unmute } from "../voice/v3/quiet";
import { bubble, confirmSay, loadCompanion, openCompanion, refreshFollow, saveCompanion, tell, voiceCtl } from "./cmdKit";
import { FACTS, JOKES, feelingLine, guessStep, pickFresh, rpsRound, type Rps } from "./fun";
import { live } from "./live";
import { memNote } from "./memBus";
import { companionState } from "./mainBridge";
import { aiStyle, plan1b } from "./plan1b";
import type { CompanionSettings } from "./settings";
import { chatterAloud } from "./talk";
import { isEmotion } from "./emotions";
import { tuneLine, type TuneKey } from "./tune";

const seen = new Set<string>();
/** An answer: spoken whatever the confirm style (it isn't a confirmation). */
/** Where the talk slider was before quiet mode (restored by "you can talk again"). */
const TALK_BEFORE = "omnex.companion.talkBefore";
/** Argus's own line for quiet mode (butler, professional or relaxed), or null when CRT Bot is the companion. */
const argusLine = async (k: "quietOn" | "quietOff"): Promise<string | null> => {
  const [{ talk }, { line }] = await Promise.all([import("../argus/talk/state"), import("../argus/talk/personality")]);
  return talk.argus ? line(k, talk.style) : null;
};
const answer = (say: string, ...tells: [string, string?][]): RunResult => {
  for (const [op, arg] of tells) tell(op, arg ?? "");
  return { say };
};
const step = (action: string, args: Record<string, string> = {}) => ({ action, args });
export const run = (ctx: RunCtx | undefined, action: string, args: Record<string, string> = {}) => (ctx ? runStep(step(action, args), ctx) : Promise.resolve({ say: "Voice control isn't ready yet." }));

/** Says something later (a timer, a finished download): bubble + voice. */
export async function announce(text: string, ...tells: [string, string?][]) {
  bubble(text);
  for (const [op, arg] of tells) tell(op, arg ?? "");
  if (chatterAloud()) await (await voiceCtl()).speak(text).catch(() => {});
}

export async function run1b(op: string, arg: string, ctx?: RunCtx): Promise<RunResult> {
  const s = await loadCompanion();
  if (!s.on && op !== "offerno") {
    await openCompanion(s);
    s.on = true;
  }
  const p = plan1b(op, arg, s);
  if (p) {
    await saveCompanion(p.set);
    p.tell.forEach((t, i) => tell(t.op, t.arg ?? "", i * 900));
    let extra = "";
    // Switching its brain also switches the voice thinking model (model slots, tested first).
    if (op === "brain" && ctx) extra = (await run(ctx, "model_slots", { op: arg === "faster" ? "faster" : "better", slot: "thinking" })).say;
    const say = [confirmSay(s, p.short, p.long), extra].filter(Boolean).join(" ");
    return { say, quiet: !say };
  }
  const more = await import("./ops1bMore");
  if (more.handles(op)) return more.runMore(op, arg, ctx, s);
  if (["whatsnew", "offeryes", "offerno", "tour"].includes(op)) return (await import("./tourRun")).tourCommand(op, arg);
  switch (op) {
    case "joke": return answer(await aiOrList(s, "Tell one short, clean, original joke.", JOKES), ["play", "happy"]);
    case "fact": return answer(await aiOrList(s, "Tell one short, true, surprising fun fact.", FACTS), ["play", "surprised"]);
    case "feel": {
      // Emotions: in a mood he says which one and plays its reaction.
      const md = (await import("./moodLive")).moodNow();
      if (md.emo && isEmotion(md.emo)) return answer(tuneLine(`mood.say.${md.emo}` as TuneKey), ["moodshow"]);
      const st = companionState();
      const f = feelingLine(st.moods, st.why, st.asleep);
      return answer(f.say, ["play", f.mood === "excited" ? "excited" : f.mood === "sorry" ? "sorry" : f.mood === "curious" ? "surprised" : "happy"]);
    }
    case "game": return startGame(arg, s);
    case "rps": {
      const r = rpsRound(arg as Rps);
      return answer(r.say, ["play", r.result === "lose" ? "excited" : r.result === "win" ? "sorry" : "surprised"]);
    }
    case "guess": {
      const g = live.game;
      if (!g || g.kind !== "guess" || g.secret === undefined) return answer("We're not playing guess the number. Say “play guess the number”.");
      if (arg === "giveup") return endGame(`It was ${g.secret}! Good try.`);
      const r = guessStep(g.secret, Number(arg), g.tries ?? 0);
      g.tries = r.tries;
      if (r.done) return endGame(r.say, "excited");
      return answer(r.say, ["play", "surprised"]);
    }
    case "gameend": return endGame("Good game!");
    case "mute": {
      const mins = Math.max(1, Math.min(600, Number(arg) || 60));
      window.setTimeout(() => muteFor(mins * 60000), 3500);
      return answer(mins === 60 ? "Okay, quiet for an hour. I'll still be here." : `Okay, quiet for ${mins} minutes.`, ["play", "happy"]);
    }
    case "hush": {
      // Quiet mode: the "How much it talks" slider goes to Silent (answers stay in its bubble), remembering where it was.
      if (s.talk > 0) localStorage.setItem(TALK_BEFORE, String(s.talk));
      await saveCompanion({ talk: 0 });
      (await voiceCtl()).stopSpeaking();
      tell("play", "happy");
      bubble((await argusLine("quietOn")) ?? "Okay, I'll keep quiet. Say “you can talk again” whenever you want me back.");
      return { say: "", quiet: true };
    }
    case "talkagain": {
      const before = Math.max(1, Math.min(3, Number(localStorage.getItem(TALK_BEFORE)) || 2));
      unmute();
      await saveCompanion({ talk: s.talk > 0 ? s.talk : before });
      return answer((await argusLine("quietOff")) ?? "Thanks! I'm back to normal.", ["wave"]);
    }
    case "louder":
    case "softer": {
      await run(ctx, "volume", { op: op === "louder" ? "up" : "down" });
      tell("play", op === "louder" ? "excited" : "happy");
      const say = confirmSay(s, op === "louder" ? "Louder!" : "Softer.", op === "louder" ? "I turned the sound up." : "I turned the sound down.");
      return { say, quiet: !say };
    }
    case "callme": {
      const name = arg.trim().replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 30);
      await saveCompanion({ userName: name });
      // Omnex's shared memory (and voice control's facts), so every AI knows it.
      if (ctx && EXTRA.remember_fact) await EXTRA.remember_fact({ key: "my name", value: name }, ctx, step("remember_fact"));
      return answer(`Nice to meet you, ${name}!`, ["wave"]);
    }
    case "chat":
      live.chat = true;
      await refreshFollow(s);
      return answer(s.userName ? `Sure, ${s.userName}! What's on your mind? Say bye when you're done.` : "Sure! What's on your mind? Say bye when you're done.", ["play", "happy"]);
    case "chatend":
      live.chat = false;
      await refreshFollow(s);
      return answer("Bye! That was nice.", ["wave"]);
    case "remember": {
      const text = arg.trim().replace(/^./, (c) => c.toUpperCase());
      const m = await workspaces.memorySave({ projectId: null, kind: "fact", content: text.endsWith(".") ? text : `${text}.`, access: "all", source: "companion" }).catch(() => null);
      if (!m) return answer("I couldn't save that to memory.");
      live.lastMemory = { id: m.id, text, at: Date.now() };
      // Memory of you: also one of his moments ("you told me…"), deleted with it.
      memNote({ kind: "told", text, memId: m.id, at: Date.now() });
      return answer("Got it, I'll remember that. Say “forget that” to undo.", ["play", "happy"]);
    }
    case "forgetmem": {
      const m = live.lastMemory;
      live.lastMemory = null;
      if (!m) return answer("There's nothing new to forget.");
      await workspaces.memoryDelete(m.id).catch(() => {});
      memNote({ kind: "forgot", memId: m.id, at: Date.now() });
      return answer("Forgotten.", ["play", "sorry"]);
    }
    case "recall": return answer(await recall(s), ["play", "happy"]);
    default: return { say: `I don't know how to ${op} yet.` };
  }
}

/** A joke or fact: the home AI's new one now and then (when it runs), else the built-in list. */
async function aiOrList(s: CompanionSettings, ask: string, list: string[]): Promise<string> {
  if (Math.random() < 0.34) {
    const t = await Promise.race([askHome(aiStyle({ ...s, replyLen: "short" }), ask), new Promise<null>((r) => window.setTimeout(() => r(null), 4000))]).catch(() => null);
    const clean = (t ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    if (clean && clean.length < 300) return clean;
  }
  return pickFresh(list, seen);
}

async function startGame(kind: string, s: CompanionSettings): Promise<RunResult> {
  const k = kind || ["rps", "guess", "catch"][Math.floor(Math.random() * 3)];
  if (k === "rps") live.game = { kind: "rps" };
  else if (k === "guess") live.game = { kind: "guess", secret: 1 + Math.floor(Math.random() * 100), tries: 0 };
  else live.game = { kind: k === "fetch" ? "fetch" : "catch", score: 0 };
  await refreshFollow(s);
  switch (k) {
    case "rps": return answer("Rock, paper, scissors… shoot! Say rock, paper or scissors.", ["play", "excited"]);
    case "guess": return answer("I'm thinking of a number from 1 to 100. Guess!", ["play", "surprised"]);
    case "fetch": return answer("Fetch! Drag the ball and let go, and I'll bring it back. Say stop when you're done.", ["fetch"]);
    default: return answer("Catch! Click the ball before it lands. Say stop when you're done.", ["catch"]);
  }
}

async function endGame(say: string, mood = "happy"): Promise<RunResult> {
  live.game = null;
  tell("gameend");
  await refreshFollow();
  return answer(say, ["play", mood]);
}

async function recall(s: CompanionSettings): Promise<string> {
  const list = await workspaces.memories(null, true).catch(() => []);
  const facts = list.filter((m) => m.access !== "off" && (m.kind === "fact" || m.source === "companion" || m.source === "voice")).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
  const name = s.userName ? `You're ${s.userName}. ` : "";
  // Memory of you: his own routine notes and moments (this PC only), after what you told any AI.
  const mine = await import("./memory/memOps").then((m) => m.recallMine()).catch(() => "");
  if (!facts.length && !mine) return `${name}I don't remember anything else yet. Say “remember that …” to tell me something.`;
  return `${name}${facts.length ? `Here's what I remember: ${facts.map((m) => m.content.replace(/\.$/, "")).join(". ")}. ` : ""}${mine}`.trim();
}
