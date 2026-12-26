// What makes CRT Bot feel each emotion (owner's 4th answer: how you treat him, what's happening, your face on the
// camera, and commands). Tables only, pure: the companion window (companion/moodRt.ts) feeds them into mood.ts.
// Weights are Tune everything's "mood.w.*" (Moods group). Tests: tests/ui/companionMoods.test.mjs.
import type { BrainEvent } from "./brain.ts";
import type { EmotionId } from "./emotions.ts";
import type { TuneKey } from "./tune.ts";

export type Trigger = [EmotionId, TuneKey, string];

/** Behaviour-brain events (how you treat him, Omnex events). A failed job right after another one makes him angry. */
export const EVENT_MOOD: Partial<Record<BrainEvent, Trigger>> = {
  pet: ["loving", "mood.w.pet", "petted"],
  poke: ["annoyed", "mood.w.poke", "poked"],
  drag: ["nervous", "mood.w.drag", "carried around"],
  thrown: ["scared", "mood.w.thrown", "thrown"],
  stopThat: ["embarrassed", "mood.w.stop", "you said stop that"],
  hidden: ["lonely", "mood.w.hidden", "sent away"],
  wakeWord: ["curious", "mood.w.wake", "you called him"],
  downloadDone: ["joyful", "mood.w.done", "a download finished"],
  jobDone: ["joyful", "mood.w.done", "a job finished"],
  downloadFailed: ["sad", "mood.w.downloadFail", "a download failed"],
  jobFailed: ["annoyed", "mood.w.fail", "a job failed"],
  voiceError: ["confused", "mood.w.voiceError", "a voice error"],
  nearLimit: ["nervous", "mood.w.limitNear", "an AI limit is near"],
  limitReset: ["relieved", "mood.w.limitReset", "an AI limit reset"],
};
/** A second failure while still annoyed (at least this strong) turns into anger. */
export const ANGRY_FROM_ANNOYED = 0.4;

/** Orders the main window sends him that say how you treat him (praise, scolding, making up) or how a game went. */
export function tellMood(op: string, arg: string): Trigger | null {
  if (op === "goodjob") return ["proud", "mood.w.praise", "you praised him"];
  if (op === "bad") return ["sad", "mood.w.scold", "you scolded him"];
  if (op === "makeup") return ["grateful", "mood.w.makeup", arg === "treat" ? "a treat" : "you said sorry"];
  if (op === "anim") {
    const id = arg.split("|")[0];
    if (id === "windance" || id === "trophy") return ["proud", "mood.w.gameWin", "won a game"];
    if (id === "soreloser") return ["annoyed", "mood.w.gameLose", "lost a game"];
    if (id === "countdown" || id === "flashready") return ["determined", "mood.w.gameStart", "a game started"];
  }
  return null;
}

/** Your face on the camera: the mood he takes on when mirroring you, and when answering you like a friend. */
export const CAM_MOOD: Record<string, { mirror: EmotionId | null; respond: EmotionId | null }> = {
  smile: { mirror: "joyful", respond: "joyful" },
  laugh: { mirror: "silly", respond: "joyful" },
  surprise: { mirror: "scared", respond: "curious" },
  sad: { mirror: "sad", respond: "loving" },
  angry: { mirror: "angry", respond: "nervous" },
  tired: { mirror: "tired", respond: "tired" },
  yawn: { mirror: "tired", respond: "sleepygrumpy" },
  eyesClosed: { mirror: "tired", respond: "curious" },
  lookAway: { mirror: "bored", respond: "lonely" },
  wink: { mirror: "smug", respond: "shy" },
  kiss: { mirror: "loving", respond: "shy" },
  tongue: { mirror: "silly", respond: "silly" },
  nod: { mirror: "confident", respond: "proud" },
  shake: { mirror: "annoyed", respond: "confused" },
  browRaise: { mirror: "suspicious", respond: "curious" },
  mouthOpen: { mirror: "excited", respond: "curious" },
  cover: { mirror: "shy", respond: "curious" },
  talking: { mirror: null, respond: null },
};
export function camMood(expr: string, style: string): EmotionId | null {
  const m = CAM_MOOD[expr];
  return m ? (style === "mirror" ? m.mirror : m.respond) : null;
}

/** What's going on around him, checked every brain tick. */
export interface Around {
  hour: number;
  /** Seconds since you last touched the PC. */
  idleSecs: number;
  music: boolean;
  /** You are typing or coding. */
  working: boolean;
  /** Minutes in a row you've been working. */
  workMins: number;
  /** Minutes since you last petted, poked, talked to or played with him. */
  sinceTouchMins: number;
}
export interface Limits { lateHour: number; grumpyHour: number; boredMins: number; lonelyMins: number; workMins: number }

/** The slow feelings: [emotion, per-minute weight, why]. Late nights tire him (sleepy-grumpy after midnight), nothing
 *  going on bores him and then makes him lonely, being ignored while you're busy makes him lonely, music cheers him
 *  up, and working alongside you makes him focused. */
export function around(a: Around, l: Limits): Trigger[] {
  const out: Trigger[] = [];
  const awayMins = a.idleSecs / 60;
  const here = awayMins < 2;
  const late = a.hour >= l.lateHour || a.hour < l.grumpyHour;
  if (late && here) out.push(a.hour < l.grumpyHour ? ["sleepygrumpy", "mood.w.lateNight", "it's after midnight"] : ["tired", "mood.w.lateNight", "it's late"]);
  if (awayMins >= l.lonelyMins) out.push(["lonely", "mood.w.bored", "you've been away a while"]);
  else if (awayMins >= l.boredMins) out.push(["bored", "mood.w.bored", "nothing going on"]);
  if (here && a.sinceTouchMins >= l.lonelyMins) out.push(["lonely", "mood.w.ignored", "you've been ignoring him"]);
  if (a.music && here) out.push(["joyful", "mood.w.music", "music is playing"]);
  if (a.working && a.workMins >= l.workMins) out.push(["focused", "mood.w.work", "you're working"]);
  return out;
}
