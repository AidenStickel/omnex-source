// Argus "Talk" settings (owner's answers 1, 2, 3, 4, 8 and 18, 2026-12-27): raw `argus.*` keys in Omnex's settings
// store, so neither the start-up Settings type nor the companion's own table grows. The voiceprint and the
// "briefing given today" marks are this computer's own (`device.argus.*`, which sync never copies). Pure: tests in
// tests/ui/argusTalk.test.mjs.

/** Answer 1: how often Argus speaks up by itself. */
export type Proactivity = "matters" | "very" | "asked";
/** Answer 3: dry British butler, strictly professional, or adapts to what's in front (default). */
export type ArgusPersonality = "butler" | "professional" | "adaptive";
/** Answer 18: with several monitors it follows your attention, stays where you put it (default) or lives on one. */
export type MonitorMode = "follow" | "stay" | "home";

// ---------- Conversation (owner's 20 answers, 2026-12-27, spec 2026-12-27-argus-conversation.md) ----------
// Kept in its own block (another part adds camera-monitor settings to this file). Small talk, chat with the local
// brain, and how Argus (and CRT Bot and plain Omnex voice, each in its own personality) talks.

/** Answer 5: how often a reply asks something back (at most one question per reply). */
export type AskBack = "sometimes" | "often" | "never";
/** Answer 13: opinions and wit. Serious while working or when something is wrong, whatever the pick. Default "lots"
 *  since the JARVIS answers (answer 11, 2026-12-27). */
export type Wit = "light" | "lots" | "neutral";
/** Answer 14: several asks in one sentence. */
export type MultiAsk = "all" | "each" | "first";
/** Knowledge questions: the local AI checked against offline Wikipedia (default: end-goal answer 6, "100% local, web
 *  opt-in", 2026-12-27, overriding the conversation spec's answer 8) or a web lookup. "Look it up online" in a
 *  sentence uses the web for that one question either way. */
export type Knowledge = "web" | "offline";
/** Answer 12: "sir", the owner's first name, or nothing. */
export type Address = "sir" | "name" | "none";

export interface ConvoSettings {
  /** Answer 1: instant canned replies for thanks, hello, bye, how are you… (no model). */
  smallTalk: boolean;
  /** Answer 1: anything that isn't a command or a canned phrase goes to the local brain. */
  chat: boolean;
  askBack: AskBack;
  wit: Wit;
  multi: MultiAsk;
  knowledge: Knowledge;
  address: Address;
  /** "Call me …": the name Argus uses with address "name" ("" = the companion's user name). */
  callName: string;
  /** Answer 18: time-of-day greeting, status quips, styled acknowledgements, "Good night, sir.". */
  signature: boolean;
  /** Answer 10: notices mood from words (and the camera) and adjusts, gently. */
  mood: boolean;
  /** Answer 19: "good answer" / "bad answer" and thumbs after a reply are logged on this PC. */
  rateReplies: boolean;
  /** "Understand any wording" (spec 2026-12-27-understanding.md): a sentence no fixed phrase matches goes to the
   *  quick local model, which maps it to a command ("make it brighter in here" → brighten the lights). */
  understand: boolean;
  /** When the quick model's pick isn't confirmed, ask the smart model once. Off by default: measured on the owner's
   *  PC it took 10–30 s (the two models don't fit in video memory together, so each swap reloads one). */
  understandSmart: boolean;
}

export const CONVO_DEFAULTS: ConvoSettings = {
  smallTalk: true,
  chat: true,
  askBack: "sometimes",
  // JARVIS wit (owner's answer 11, 2026-12-27): lots of dry wit by default, calm and never mean (convo/wit.ts).
  wit: "lots",
  multi: "all",
  knowledge: "offline",
  address: "sir",
  callName: "",
  signature: true,
  mood: true,
  rateReplies: true,
  understand: true,
  understandSmart: false,
};

const CONVO_CHOICES: Partial<Record<keyof ConvoSettings, readonly string[]>> = {
  askBack: ["sometimes", "often", "never"],
  wit: ["light", "lots", "neutral"],
  multi: ["all", "each", "first"],
  knowledge: ["web", "offline"],
  address: ["sir", "name", "none"],
};
// ---------- end of the Conversation block ----------

export interface TalkSettings extends ConvoSettings {
  proactivity: Proactivity;
  personality: ArgusPersonality;
  monitors: MonitorMode;
  /** "Home" monitor's index in the screen list (-1 = the one it's on when Home is picked). */
  homeScreen: number;
  /** Answer 2: each briefing can be turned off. */
  briefMorning: boolean;
  briefEvening: boolean;
  briefStatus: boolean;
  /** Weather in briefings (needs the internet; off = no request to open-meteo at all). */
  briefWeather: boolean;
  /** Fahrenheit (default, American English) or Celsius. */
  units: "f" | "c";
  /** JSON { name, lat, lon } of the owner's saved place, or "" (Argus asks once). */
  location: string;
  /** Answer 4: keeps listening without the wake word once a conversation has started. */
  convo: boolean;
  /** Seconds of silence that end a conversation (4–30). */
  convoSecs: number;
  /** Only obeys the owner's voice (once a voiceprint is saved). */
  ownerOnly: boolean;
  /** How close a voice must be to the owner's voiceprint, 0.30–0.80 (cosine similarity). */
  ownerMatch: number;
  /** Whispering (or quiet hours) makes Argus speak softer and shorter. */
  whisper: boolean;
  /** Spoken questions go to a fast local model (quick ones) or a strong one (hard ones). */
  fastVoice: boolean;
  quickModel: string;
  hardModel: string;
  /** HUD panels beside Argus (answer 8). */
  panels: boolean;
  /** Popup cards (2026-12-27, cards.ts), each group on its own switch: the four "daddy's home" cards, timers and
   *  reminders, answers and weather, alerts, "What I'm doing". All need `panels`. */
  cardsWelcome: boolean;
  cardsTimers: boolean;
  cardsAnswers: boolean;
  cardsAlerts: boolean;
  cardsActivity: boolean;
  /** Move with the camera (owner, 2026-12-27; camMove.ts): look at a monitor and do the look gesture. */
  camLook: boolean;
  /** The look gesture's id (one of camMove.ts LOOK_GESTURES). */
  camLookGesture: string;
  /** Hold up 1-4 fingers: Argus goes to that monitor (left to right). */
  camFingers: boolean;
  /** Point left / right: one monitor that way (not while music plays or in a tour). */
  camPoint: boolean;
  /** The monitor the camera sits on, left to right from 1; -1 = the main screen. Look + gesture and follow use it. */
  camScreen: number;
  /** The full HUD over every monitor ("Argus, HUD on"; owner's answer 9, 2026-12-27). */
  hud: boolean;
  /** How much the full HUD moves: subtle (default: a slow ring turn and soft fades), full (scan sweep, livelier
   *  rings) or off (still). Reduced motion in Settings always means still. */
  hudMotion: "subtle" | "full" | "off";
}

export const TALK_DEFAULTS: TalkSettings = {
  ...CONVO_DEFAULTS,
  // JARVIS brain decisions (2026-12-28, answer 6): "often, like JARVIS" by default.
  proactivity: "very",
  personality: "adaptive",
  monitors: "stay",
  homeScreen: -1,
  briefMorning: true,
  briefEvening: true,
  briefStatus: true,
  briefWeather: true,
  units: "f",
  location: "",
  convo: true,
  convoSecs: 30,
  ownerOnly: true,
  ownerMatch: 0.5,
  whisper: true,
  fastVoice: true,
  // Quick brain bench 2026-12-27 (docs/superpowers/specs/2026-12-27-hearing-and-quick-brain.md): qwen3:4b 10/10 logic at
  // 66.7 tok/s, first word in 0.10 s; qwen3:1.7b 8/10. route.ts QUICK_LADDER falls back to 1.7b when 4b isn't pulled yet.
  quickModel: "qwen3:4b",
  hardModel: "qwen4:35b-a3b",
  panels: true,
  cardsWelcome: true,
  cardsTimers: true,
  cardsAnswers: true,
  cardsAlerts: true,
  cardsActivity: true,
  camLook: true,
  camLookGesture: "sign:pinch",
  camFingers: true,
  camPoint: true,
  camScreen: -1,
  hud: true,
  hudMotion: "subtle",
};

export const talkKey = (k: keyof TalkSettings) => `argus.${k}`;
/** This computer's voiceprint of the owner (JSON number[]); never synced. */
export const VOICEPRINT_KEY = "device.argus.voiceprint";
/** "YYYY-MM-DD|m" / "YYYY-MM-DD|e": the morning and evening briefings already given today (this computer). */
export const BRIEF_DONE_KEY = "device.argus.briefDone";
/** Sent when a Talk setting is saved (the companion window and the main window's bridge reload). */
export const TALK_SETTINGS_EVENT = "omnex://companion-settings";

const CHOICES: Partial<Record<keyof TalkSettings, readonly (string | number)[]>> = {
  ...CONVO_CHOICES,
  proactivity: ["matters", "very", "asked"],
  personality: ["butler", "professional", "adaptive"],
  monitors: ["follow", "stay", "home"],
  units: ["f", "c"],
  // camMove.ts LOOK_GESTURES (kept here as plain ids so this file stays free of imports).
  hudMotion: ["subtle", "full", "off"],
  camLookGesture: ["sign:pinch", "sign:rockOn", "sign:peace", "sign:three", "sign:heart", "sign:ok", "draw:check"],
};
const RANGES: Partial<Record<keyof TalkSettings, [number, number]>> = { homeScreen: [-1, 15], camScreen: [-1, 16], convoSecs: [4, 30], ownerMatch: [0.3, 0.8] };

export function decodeTalk(raw: Record<string, string | undefined>): TalkSettings {
  const s: TalkSettings = { ...TALK_DEFAULTS };
  const out = s as unknown as Record<string, unknown>;
  for (const k of Object.keys(TALK_DEFAULTS) as (keyof TalkSettings)[]) {
    const v = raw[talkKey(k)];
    if (v === undefined) continue;
    const def = TALK_DEFAULTS[k];
    let val: unknown = v;
    if (typeof def === "boolean") val = v === "1" || v === "true";
    else if (typeof def === "number") {
      const n = Number(v);
      if (v.trim() === "" || !Number.isFinite(n)) continue;
      const r = RANGES[k];
      val = r ? Math.min(r[1], Math.max(r[0], n)) : n;
    } else if (k === "quickModel" || k === "hardModel") {
      if (!v.trim()) continue;
      val = v.trim();
    }
    const allowed = CHOICES[k];
    if (allowed && !allowed.includes(val as string | number)) continue;
    out[k] = val;
  }
  return s;
}

export const encodeTalk = (v: TalkSettings[keyof TalkSettings]): string => (typeof v === "boolean" ? (v ? "1" : "0") : String(v));

export interface Place { name: string; lat: number; lon: number }

export function parsePlace(raw: string): Place | null {
  try {
    const p = JSON.parse(raw);
    return p && typeof p.name === "string" && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? { name: p.name.slice(0, 80), lat: p.lat, lon: p.lon } : null;
  } catch {
    return null;
  }
}

/** The saved voiceprint, or null (bad, empty or too short to be real). */
export function parsePrint(raw: string | undefined): number[] | null {
  try {
    const v = JSON.parse(raw || "null");
    return Array.isArray(v) && v.length >= 64 && v.every((x) => typeof x === "number" && Number.isFinite(x)) ? v : null;
  } catch {
    return null;
  }
}
