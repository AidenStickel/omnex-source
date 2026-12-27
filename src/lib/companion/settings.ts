// Companion settings: raw `companion.*` keys in Omnex's settings store (so the start-up Settings type doesn't
// grow). Every "option for all / setting" answer from the owner is here with its recommended default.
import type { Fps } from "./clock.ts";
import type { CharacterId } from "./types.ts";
import type { FedUpPick, ReactStyle } from "./rough.ts";
import { HOLO_ID, HOLO_SIZE, HOLO_VOICE, type HoloId } from "./holo/id.ts";

/** A sprite character (characters.ts) or the holographic companion, Argus (holo/id.ts). */
export type CompanionCharacter = CharacterId | HoloId;

export type Roam = "wander" | "edges" | "follow" | "stay";
export type ShowWhen = "hideGames" | "voiceOn" | "afterWake" | "always";
export type Vision = "off" | "ask" | "look" | "always";
export type Personality = "buddy" | "calm" | "playful" | "custom";
export type BrainPick = "auto" | "faster" | "smarter";
/** How it confirms a command: a short word and an animation (default), a full sentence, only an animation, only a sound. */
export type ConfirmStyle = "short" | "sentence" | "animation" | "sound";
/** Companion modes (Part 1b): focus (quiet, still), game (hides until the game closes), party, night. "" = none. */
export type CompanionMode = "" | "focus" | "game" | "party" | "night";
/** "Talk less / more": how long its own answers and bubble get. */
export type ReplyLen = "short" | "normal" | "long";
/** After an Omnex update: ask "Want me to show you what's new?" (default), start the tour, or never. */
export type WhatsNewPick = "ask" | "auto" | "never";
/** Part 1c (AI status): how long the status card stays, how much the first answer says, alert sounds,
 *  check-ins, the daily recap and "what did Claude finish?" summaries. */
export type CardTime = "auto" | "closed";
export type StatusDetail = "short" | "full";
export type AlertSound = "chime" | "voice";
export type CheckIns = "alerts" | "hourly" | "back";
export type RecapWhen = "night" | "time" | "ask";
export type SummaryPick = "short" | "detailed" | "off";
/** Desktop life (owner's answer 6): with several screens, follow me (walks or pops over to the screen with your
 *  mouse or the window you use; default) / all screens (wanders across every screen) / this screen only. */
export type ScreenMode = "follow" | "all" | "stay";
/** Desktop life: climbs and stands on windows: off / the window you use only (default) / any window. */
export type ClimbOn = "off" | "active" | "any";
/** Screen awareness (owner's answer 4): off / reacts to the app in front / reactions + reads the screen with the
 *  local vision model when you ask (default). */
export type ScreenAware = "off" | "react" | "help";
/** Part 1d: the key you hold for "follow the laser" ("" = off). */
export type LaserKey = "" | "f8" | "f9" | "scroll" | "rctrl" | "ralt";

export interface CompanionSettings {
  on: boolean;
  character: CompanionCharacter;
  /** Argus (the hologram): the ring's size on screen, px (120–400). */
  holoSize: number;
  /** Argus's speaking voice while it is the companion ("" = keep Omnex's own voice). holo/voiceSwap.ts. */
  holoVoice: string;
  /** Sprite height on screen, px (48–256). */
  size: number;
  fps: Fps;
  roam: Roam;
  show: ShowWhen;
  callWake: boolean;
  callPtt: boolean;
  callClick: boolean;
  callType: boolean;
  bubbleSaid: boolean;
  bubbleAnswer: boolean;
  bubbleThinking: boolean;
  bubbleCaptions: boolean;
  /** Hide the bubble after this many seconds (0 = stay). */
  bubbleSecs: number;
  vision: Vision;
  personality: Personality;
  customText: string;
  voice: string;
  speakAsWrites: boolean;
  speed: number;
  brain: BrainPick;
  confirm: ConfirmStyle;
  /** Keep listening this many seconds after an answer, without the wake word (0 = off). */
  followUpSecs: number;
  /** Mic always on for the wake word: any pause that wasn't "Mic off" / "stop listening" (a mic error, "I'm
   *  leaving") turns listening back on by itself (owner, 2026-12-26). */
  alwaysListen: boolean;
  /** Fall asleep after this many idle minutes (0 = never). */
  sleepAfter: number;
  reactions: boolean;
  reactEvents: boolean;
  reactContext: boolean;
  reactTime: boolean;
  reactPlay: boolean;
  /** 0 calm … 1 lively. */
  liveliness: number;
  soundsOn: boolean;
  volume: number;
  showWhy: boolean;
  /** JSON: per-animation like/dislike counts (learned). */
  likes: string;
  /** JSON {x, y}: where it was last (screen px). */
  pos: string;
  mode: CompanionMode;
  /** Its own name ("your name is Pip"): also a wake word. "" = the character's name. */
  name: string;
  /** What it calls you ("call me Sam"); also saved in Omnex memory. */
  userName: string;
  replyLen: ReplyLen;
  whatsNew: WhatsNewPick;
  /** JSON [{ t, r, at }]: songs you rated ("rate this song"). */
  songs: string;
  cardTime: CardTime;
  statusDetail: StatusDetail;
  /** "Near a limit" thresholds, percent, comma-separated ("80,90,98"). */
  nearAt: string;
  alertSound: AlertSound;
  checkIns: CheckIns;
  recap: RecapWhen;
  /** The daily recap's time when `recap` is "time" ("21:00"). */
  recapAt: string;
  summaries: SummaryPick;
  // ---- Part 1d (play): rough-handling reactions and more interactivity ----
  /** How it reacts to rough handling: spoken line + bubble, bubble only, sound only. */
  reactStyle: ReactStyle;
  /** Fully fed up: sulk then forgive, storm off and hide, throw a pixel back. */
  fedUp: FedUpPick;
  /** Light memory: today's throw count ("2026-12-26|12"). */
  roughDay: string;
  /** The toss game's best distance, px. */
  tossBest: number;
  /** Peeks from behind windows, climbs and sits on title bars, naps in a corner of your window. */
  winPlay: boolean;
  /** Playfully pushes small windows a few pixels (never the one you're typing in). */
  pushWindows: boolean;
  laserKey: LaserKey;
  /** Plays with its ball and yarn on its own; stacks pixel blocks on the taskbar over time. */
  toys: boolean;
  /** Pixel blocks stacked so far (kept). */
  blocks: number;
  screens: ScreenMode;
  /** The screen "stay on one screen" keeps to (-1 = the one it's on). */
  screenPick: number;
  /** Comments on what you're doing (local rules): 0 off, 1 rarely, 2 sometimes, 3 often. */
  comments: number;
  /** "How much it talks" (talk.ts): 0 silent (bubble only), 1 some, 2 normal, 3 more. */
  talk: number;
  /** Reacts to a double clap, laughing and whistling (local, in the voice microphone). */
  micReact: boolean;
  /** Hover games: shy when hovered long, ticklish, a pose when you hold still. */
  hoverPlay: boolean;
  // ---- Lyrics and captions in the bubble (owner, 2026-12-26) ----
  /** When: off / when I ask (default) / automatically for music / automatically for music and videos. */
  lyricsWhen: "off" | "ask" | "music" | "all";
  /** Display: a karaoke line (the active word lit, the next line faded) or scrolling captions. */
  lyricsStyle: "karaoke" | "scroll";
  /** Sharing the speech model: voice first (captions pause while you talk to him) or captions first. */
  lyricsShare: "voice" | "captions";
  /** He mouths and sings along to the lyrics. */
  lyricsSing: boolean;
  /** Lyrics box and text size, percent (100–250; lyricsSize.ts). */
  lyricsSize: number;
  // ---- Desktop life and screen awareness (owner's answers 4 and 6, 2026-12-26) ----
  /** Climbs and stands on windows (rides them when dragged, falls when they close). */
  climbOn: ClimbOn;
  screenAware: ScreenAware;
  /** What "what's this?" reads: the window in front or its whole screen. */
  screenScope: "window" | "screen";
  /** Your own app list, one per line: "program = kind" (appKinds.ts). Comes before the built-in list. */
  appMap: string;
  /** Programs it never reacts to, one per line (or comma-separated). */
  appNever: string;
  // ---- Memory of you (owner's 7th answer, 2026-12-26): routines and moments, this PC only unless synced ----
  /** Learns your routine (start time, breaks, music by time of day, game days). Off = learning paused. */
  memLearn: boolean;
  /** Remembers moments: game records, first times, streaks, liked songs, logged moods, what you told him. */
  memMoments: boolean;
  /** How often he brings a memory up by himself: 0 never, 1 rarely, 2 sometimes. */
  memMention: number;
  /** Greetings that know your routine ("you're early today"). */
  memGreet: boolean;
  /** Offers your usual music for the time of day. */
  memSuggest: boolean;
  /** Stays quiet at your usual focus times. */
  memFocusQuiet: boolean;
  /** Copies the memory to your other computers through sync (off = this PC only). */
  memSync: boolean;
  // ---- Lessons (owner's 10th answer): guided help and wiki lessons with quizzes ----
  /** The camera checks the camera steps of a guided lesson (a stretch, a thumbs up). */
  lessonCam: boolean;
  /** The home AI writes wiki lessons (off, or no home AI running: built from the article by rules). */
  lessonAi: boolean;
  /** Quiz answers by voice, thumbs and finger count, or by voice only. */
  lessonAnswers: "all" | "voice";
  /** Offers a review quiz when a topic is due. */
  lessonReview: boolean;
  // ---- On the phone (row 9 of the camera / companion spec) ----
  /** He walks over to the phone when you use it away from the PC ("hand-off"), and back when you return. */
  phoneHandoff: boolean;
  /** The phone may poke him, wave and say hi (he acts it out here). */
  phonePokes: boolean;
  /** His alerts also go to the phone (check-in screen and a phone notification). */
  phoneAlerts: boolean;
}

export const COMPANION_DEFAULTS: CompanionSettings = {
  on: false,
  character: "crt",
  holoSize: HOLO_SIZE.def,
  holoVoice: HOLO_VOICE,
  size: 96,
  fps: 24,
  roam: "wander",
  show: "hideGames",
  callWake: true,
  callPtt: true,
  callClick: true,
  callType: true,
  bubbleSaid: true,
  bubbleAnswer: true,
  bubbleThinking: true,
  bubbleCaptions: true,
  bubbleSecs: 10,
  vision: "look",
  personality: "buddy",
  customText: "",
  voice: "",
  speakAsWrites: true,
  speed: 1,
  brain: "auto",
  confirm: "short",
  followUpSecs: 0,
  alwaysListen: true,
  sleepAfter: 10,
  reactions: true,
  reactEvents: true,
  reactContext: true,
  reactTime: true,
  reactPlay: true,
  liveliness: 0.5,
  soundsOn: true,
  volume: 0.4,
  showWhy: false,
  likes: "",
  pos: "",
  mode: "",
  name: "",
  userName: "",
  replyLen: "normal",
  whatsNew: "ask",
  songs: "",
  cardTime: "auto",
  statusDetail: "short",
  nearAt: "80,90,98",
  alertSound: "chime",
  checkIns: "alerts",
  recap: "night",
  recapAt: "21:00",
  summaries: "short",
  reactStyle: "voice",
  fedUp: "sulk",
  roughDay: "",
  tossBest: 0,
  winPlay: true,
  pushWindows: false,
  laserKey: "f8",
  toys: true,
  blocks: 0,
  screens: "follow",
  screenPick: -1,
  comments: 1,
  talk: 2,
  micReact: true,
  hoverPlay: true,
  lyricsWhen: "ask",
  lyricsStyle: "karaoke",
  lyricsShare: "voice",
  lyricsSing: true,
  lyricsSize: 160,
  climbOn: "active",
  screenAware: "help",
  screenScope: "window",
  appMap: "",
  appNever: "",
  memLearn: true,
  memMoments: true,
  memMention: 1,
  memGreet: true,
  memSuggest: true,
  memFocusQuiet: true,
  memSync: false,
  lessonCam: true,
  lessonAi: true,
  lessonAnswers: "all",
  lessonReview: true,
  phoneHandoff: true,
  phonePokes: true,
  phoneAlerts: true,
};

export const companionKey = (k: keyof CompanionSettings) => `companion.${k}`;

const CHOICES: Partial<Record<keyof CompanionSettings, readonly (string | number)[]>> = {
  // CRT Bot or Argus the hologram: an old saved "vio", "axolotl" or "cube" isn't a choice any more, so it loads as
  // the default.
  character: ["crt", HOLO_ID],
  fps: [12, 24],
  roam: ["wander", "edges", "follow", "stay"],
  show: ["hideGames", "voiceOn", "afterWake", "always"],
  vision: ["off", "ask", "look", "always"],
  personality: ["buddy", "calm", "playful", "custom"],
  brain: ["auto", "faster", "smarter"],
  confirm: ["short", "sentence", "animation", "sound"],
  bubbleSecs: [5, 10, 0],
  mode: ["", "focus", "game", "party", "night"],
  replyLen: ["short", "normal", "long"],
  whatsNew: ["ask", "auto", "never"],
  cardTime: ["auto", "closed"],
  statusDetail: ["short", "full"],
  nearAt: ["80,90,98", "70,85,95", "90,95,99"],
  alertSound: ["chime", "voice"],
  checkIns: ["alerts", "hourly", "back"],
  recap: ["night", "time", "ask"],
  recapAt: ["18:00", "19:00", "20:00", "21:00", "22:00", "23:00"],
  summaries: ["short", "detailed", "off"],
  reactStyle: ["voice", "bubble", "sound"],
  fedUp: ["sulk", "storm", "pixel"],
  laserKey: ["", "f8", "f9", "scroll", "rctrl", "ralt"],
  screens: ["follow", "all", "stay"],
  climbOn: ["off", "active", "any"],
  screenAware: ["off", "react", "help"],
  screenScope: ["window", "screen"],
  lyricsWhen: ["off", "ask", "music", "all"],
  lyricsStyle: ["karaoke", "scroll"],
  lyricsShare: ["voice", "captions"],
  lessonAnswers: ["all", "voice"],
};
const RANGES: Partial<Record<keyof CompanionSettings, [number, number]>> = {
  size: [48, 256],
  holoSize: [HOLO_SIZE.min, HOLO_SIZE.max],
  speed: [0.5, 2],
  sleepAfter: [0, 120],
  followUpSecs: [0, 30],
  liveliness: [0, 1],
  volume: [0, 1],
  tossBest: [0, 1000000],
  blocks: [0, 60],
  screenPick: [-1, 15],
  comments: [0, 3],
  talk: [0, 3],
  lyricsSize: [100, 250],
  memMention: [0, 2],
};

/** Reads the settings store's raw values; anything missing or invalid falls back to the default. */
export function decodeCompanion(raw: Record<string, string | undefined>): CompanionSettings {
  const s: CompanionSettings = { ...COMPANION_DEFAULTS };
  const out = s as unknown as Record<string, unknown>;
  for (const k of Object.keys(COMPANION_DEFAULTS) as (keyof CompanionSettings)[]) {
    const v = raw[companionKey(k)];
    if (v === undefined) continue;
    const def = COMPANION_DEFAULTS[k];
    let val: unknown = v;
    if (typeof def === "boolean") val = v === "1" || v === "true";
    else if (typeof def === "number") {
      const n = Number(v);
      if (!Number.isFinite(n)) continue;
      const r = RANGES[k];
      val = r ? Math.min(r[1], Math.max(r[0], n)) : n;
    }
    const allowed = CHOICES[k];
    if (allowed && !allowed.includes(val as string | number)) continue;
    out[k] = val;
  }
  return s;
}

export function encodeCompanion(v: CompanionSettings[keyof CompanionSettings]): string {
  return typeof v === "boolean" ? (v ? "1" : "0") : String(v);
}

/** Integer scale for a sprite height (base sprites are ~24 cells tall): 48 → 2 … 256 → 10. */
export function scaleFor(size: number): number {
  return Math.max(2, Math.min(10, Math.round(size / 24)));
}

export function parsePos(raw: string): { x: number; y: number } | null {
  try {
    const p = JSON.parse(raw);
    return Number.isFinite(p?.x) && Number.isFinite(p?.y) ? { x: Math.round(p.x), y: Math.round(p.y) } : null;
  } catch {
    return null;
  }
}

/** Sent (Tauri event) when the page saves a companion setting, so the companion window reloads. */
export const COMPANION_SETTINGS_EVENT = "omnex://companion-settings";
