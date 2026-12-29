// Smarter conversation: the live state shared by the running parts (runtime.ts, chatRun.ts, greet.ts): the
// controller hooks, the settings, who is talking, the conversation so far, and saying a short line.
import type { VoiceController } from "../voice/controller";
import type { Decision } from "../voice/v3/resolve";
import type { Step } from "../voice/commands";
import type { YES_NO } from "../voice/v3/choice";
import type { Brain } from "../voice/v3/learning";
import type { CompanionSettings } from "../companion/settings";
import { isHolo } from "../companion/holo/id";
import { live } from "../companion/live";
import { TALK_DEFAULTS, type TalkSettings } from "../argus/talk/settings";
import { talk } from "../argus/talk/state";
import { ConvoMemory } from "./context";
import type { Persona } from "./replies";
import type { Mood } from "./signature";

/** The controller's parts this layer uses (some are private there; passed as `this`, like v3/think.ts). */
export interface ConvoHost {
  speak: (text: string, long?: boolean, tone?: string, main?: boolean) => Promise<void>;
  prepareSpeech: (text: string, main?: boolean) => Promise<boolean>;
  idle: (followUp?: boolean, status?: string) => Promise<void>;
  set: (patch: { reply?: string; plan?: string[]; help?: boolean; panel?: boolean }) => void;
  decide: (text: string) => Decision;
  command: (text: string) => Promise<void>;
  plan: (steps: Step[], say: string) => Promise<void>;
  askFor: (question: string, options: typeof YES_NO, labels: { id: string; label: string }[], answer: (id: string, text: string) => Promise<void> | void) => Promise<void>;
  store: { brain: Brain; update: (f: (b: Brain) => Brain) => void };
  sayAll: boolean;
  ui?: { heard: string };
  /** Program names on this PC (empty until read). */
  apps?: string[];
  convo: VoiceController["convo"];
}

export const rt = {
  host: null as ConvoHost | null,
  s: { ...TALK_DEFAULTS } as TalkSettings,
  c: null as CompanionSettings | null,
  mem: new ConvoMemory(),
  mood: { mood: "" as Mood | "", at: 0 },
  lastOffer: 0,
  lastGreet: 0,
  /** A typed message is being answered: no follow-up listening afterwards. */
  typing: false,
};

/** Who is talking now: Argus (the hologram is the companion), CRT Bot (another companion), or plain Omnex voice. */
export function persona(): Persona {
  const c = rt.c;
  if (c?.on && isHolo(c.character)) return "argus";
  return c?.on ? "buddy" : "neutral";
}
export const meName = () => (persona() === "argus" ? "Argus" : live.name ? live.name.replace(/\b\w/g, (x) => x.toUpperCase()) : "CRT Bot");
/** The owner's name for "call me …" and address "name". */
export const ownerName = () => rt.s.callName || rt.c?.userName || "";
/** Argus at work (adaptive personality with a work app in front) or professional: plain, no wit. */
export const serious = () => persona() === "argus" && talk.style === "professional";
export const nowMood = (now = Date.now()): Mood | "" => (rt.s.mood && now - rt.mood.at < 10 * 60_000 ? rt.mood.mood : "");

export const addr = () => (persona() === "argus" && rt.s.address === "sir" ? ", sir" : persona() === "argus" && rt.s.address === "name" && ownerName() ? `, ${ownerName().split(" ")[0]}` : "");

/** Says a short line (main voice when made ahead, else the quick voice at once), shows it, keeps listening. */
export async function sayLine(line: string, from: { owner: string; intent?: string } | null = null) {
  const h = rt.host;
  if (!h) return;
  const now = Date.now();
  if (from) rt.mem.add({ who: "owner", text: from.owner, at: now, intent: from.intent ?? "small" });
  rt.mem.add({ who: "me", text: line, at: now, route: "canned", intent: from?.intent });
  h.set({ reply: line, plan: [] });
  void import("../companion/chat/say").then((m) => m.bubble(line)).catch(() => {});
  if (persona() === "argus") void import("../argus/mind/ops").then((m) => (from && m.recordTurn("you", from.owner, "voice"), m.recordTurn("argus", line, "voice"))).catch(() => {});
  const typed = rt.typing;
  await h.speak(line, false, undefined, true);
  if (!typed) void h.idle(true);
}
