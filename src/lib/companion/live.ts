// Companion (Part 1b), the main window's live state that the phrase table reads without waiting: is the
// companion on, its own name, and what it is in the middle of (a game, the What's New tour, a "yes or no"
// offer, a chat). Plain data, no browser APIs, so the tests use it as is.
import type { CompanionMode, CompanionSettings } from "./settings.ts";

export type GameKind = "rps" | "guess" | "catch" | "fetch";

export interface Live {
  on: boolean;
  /** Its own name, lowercase ("pip"), or "". */
  name: string;
  mode: CompanionMode;
  game: { kind: GameKind; secret?: number; tries?: number; score?: number } | null;
  /** The What's New tour is running. */
  tour: boolean;
  /** "Want me to show you what's new?" waits for yes / no until this time (ms). */
  offerUntil: number;
  /** "Let's chat": no wake word until "bye". */
  chat: boolean;
  /** When "I'm leaving" was said (ms), for "I'm back". */
  leftAt: number;
  /** The last thing "remember that" saved (memory id and text), for "forget that". */
  lastMemory: { id: string; text: string; at: number } | null;
  /** Timers and reminders that rang (for "I'm back"). */
  rang: { text: string; at: number }[];
  /** An Omnex update's tour was offered and put off (good morning mentions it). */
  newsPending: boolean;
  /** Its last reply (for "note this" when no chat answer is open). */
  lastSaid: string;
  /** Part 1c: a status question waits for an answer until `until` (ms): "want details?" (yes / no), a switch or
   *  stop that asks first (yes / no), or the 98% question (switch / pause / keep going). */
  ask: StatusAsk | null;
  /** Lessons: a guided lesson, a wiki lesson or a quiz is running ("" = none). */
  lesson: "" | "guided" | "wiki" | "quiz";
  /** A quiz question waits: true / false (thumbs answer) or multiple choice (fingers answer). */
  quiz: "" | "tf" | "mc";
  /** Thumbs and finger counts answer it too (the "Quiz answers" setting); the camera treats it as a question. */
  quizGest: boolean;
  /** The moment he brought up last (for "forget that"). */
  lastMoment: { id: string; at: number } | null;
  /** Topics learned in wiki lessons (lowercase), and those due for review: "quiz me on volcanoes" reaches them. */
  lessonTopics: string[];
  lessonsDue: string[];
  /** Argus Talk: a conversation keeps listening this long after each answer without the wake word (0 = off). */
  convoMs: number;
}

export interface StatusAsk {
  kind: "details" | "confirm" | "limit98";
  /** What runs on "yes" (an ops1c op and its argument). */
  op: string;
  arg: string;
  until: number;
}

export const live: Live = { on: false, name: "", mode: "", game: null, tour: false, offerUntil: 0, chat: false, leftAt: 0, lastMemory: null, rang: [], newsPending: false, lastSaid: "", ask: null, lesson: "", quiz: "", quizGest: false, lastMoment: null, lessonTopics: [], lessonsDue: [], convoMs: 0 };

/** Waiting for an answer: a game, the tour, a lesson, an offer or a chat keep listening without the wake word. */
export const busy = (now = Date.now()) => !!live.game || live.tour || !!live.lesson || live.offerUntil > now || live.chat || (!!live.ask && live.ask.until > now);

/** Resets everything (tests). */
export function resetLive() {
  Object.assign(live, { on: false, name: "", mode: "", game: null, tour: false, offerUntil: 0, chat: false, leftAt: 0, lastMemory: null, rang: [], newsPending: false, lastSaid: "", ask: null, lesson: "", quiz: "", quizGest: false, lastMoment: null, lessonTopics: [], lessonsDue: [], convoMs: 0 });
}

/** Follow-up listening: the Companion page's seconds after each answer; longer while a game, the tour, an
 *  offer or a chat waits for an answer; the Voice page's own window when the companion is off. */
export function followMs(s: Pick<CompanionSettings, "on" | "followUpSecs">, now = Date.now()): number | null {
  if (!s.on) return null;
  const base = live.chat ? 120000 : busy(now) ? 20000 : s.followUpSecs > 0 ? s.followUpSecs * 1000 : null;
  // Argus's conversations: never shorter than the conversation's silence window.
  return live.convoMs > 0 ? Math.max(base ?? 0, live.convoMs) : base;
}

