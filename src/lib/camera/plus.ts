// Camera Parts 2 and 3 settings (spec "Part 2: expression reactions…" and "Part 3: every expression and movement"):
// every behavior the owner made a setting, with its default. Raw `camera.*` keys like settings.ts. Pure:
// tests/ui/cameraPlus.test.mjs.
import { cameraKey } from "./settings.ts";

export type Speak = "sometimes" | "always" | "bubble" | "never";
export type Often = "smart" | "every" | "rarely";
export type LongMood = "checkin" | "suggest" | "adapt" | "off";
export type Thumbs = "context" | "answer" | "song" | "move";
export type Shortcuts = "off" | "few" | "many";
export type PoseRun = "needed" | "always" | "off";
export type GameSpeed = "full" | "balanced" | "light";
export type RpsBrain = "fair" | "smart" | "cheeky";
export type SimonLevel = "easy" | "normal" | "hard";
export type GameView = "card" | "window" | "him";
export type GameTalk = "hype" | "chill" | "silent";
export type PoseModel = "lite" | "full" | "heavy";

export interface CameraPlus {
  /** Does CRT Bot say something when he reacts to your face? Default "sometimes" (owner: a setting with every choice). */
  speak: Speak;
  /** How often he reacts to the same expression. Default smart cooldown. */
  often: Often;
  /** Expression sensitivity 0..1: 0 = only clear faces, 1 = catch small ones. Default careful. */
  faceSens: number;
  /** Calibration limits fix 6: head-move sensitivity (nod, shake, looks), its own setting so Chapter 11 doesn't move
   *  the expressions' bar. Not stored yet = the expression sensitivity, as before. */
  headSens: number;
  /** Sad, tired or annoyed for minutes. Default a gentle check-in. */
  longMood: LongMood;
  /** A private mood log: daily counts only (never pictures), local, never synced. Off by default. */
  moodLog: boolean;
  /** What a thumbs up / down rates. Default: depends on context. */
  thumbs: Thumbs;
  /** Face shortcuts: off / a few (nod or smile = yes, shake or frown = no, raised eyebrows = tell me more) / many + custom. */
  faceShortcuts: Shortcuts;
  /** Custom face shortcuts (JSON: expression → command text), used with "many". */
  faceMap: string;
  /** Sign and move commands: off / a few built in / many + custom. Default a few. Part 6: read only to migrate into
   *  the gesture manager (gestureCfg.ts) until it saves its own setting. */
  signCmds: Shortcuts;
  /** Custom sign and move commands (JSON: sign or move → command text). Part 6: migrated like signCmds. */
  signMap: string;
  /** Pose uses, each off until turned on. */
  posture: boolean;
  stretch: boolean;
  /** Minutes between stretch breaks. */
  stretchMins: number;
  awayBack: boolean;
  danceAlong: boolean;
  /** When the pose model runs. Default only when needed. */
  poseRun: PoseRun;
  /** Fix 11: which body model: lite (default, 5.8 MB), full (9.4 MB) or heavy (30.7 MB, most accurate), each a
   *  checked download on first use; a bigger one steps down on its own when the PC can't keep up. */
  poseModel: PoseModel;
  /** Camera speed in games. Default full speed. */
  gameSpeed: GameSpeed;
  rpsBrain: RpsBrain;
  simon: SimonLevel;
  /** How games show. Default the small Neon game card. */
  gameView: GameView;
  /** How he talks in games. Default hype. */
  gameTalk: GameTalk;
  /** Players in view for the games that referee two people (RPS, staring contest, reaction speed). */
  players: 1 | 2;
  /** The cloud model that double-checks or answers when a feature allows the cloud ("" = the default chat model). */
  cloudModel: string;
}

export const DEFAULT_PLUS: CameraPlus = {
  speak: "sometimes",
  often: "smart",
  faceSens: 0.25,
  headSens: 0.25,
  longMood: "checkin",
  moodLog: false,
  thumbs: "context",
  faceShortcuts: "few",
  faceMap: "{}",
  signCmds: "few",
  signMap: "{}",
  posture: false,
  stretch: false,
  stretchMins: 60,
  awayBack: false,
  danceAlong: false,
  poseRun: "needed",
  poseModel: "lite",
  gameSpeed: "full",
  rpsBrain: "fair",
  simon: "normal",
  gameView: "card",
  gameTalk: "hype",
  players: 1,
  cloudModel: "",
};

const pick = <T extends string>(v: string | undefined, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const bool = (v: string | undefined, d: boolean) => (v === "1" ? true : v === "0" ? false : d);
const num = (v: string | undefined, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const json = (v: string | undefined) => {
  try {
    const o = JSON.parse(v ?? "{}");
    return o && typeof o === "object" && !Array.isArray(o) ? JSON.stringify(o) : "{}";
  } catch {
    return "{}";
  }
};

export function decodePlus(raw: Record<string, string | undefined>): CameraPlus {
  const d = DEFAULT_PLUS;
  const r = (k: string) => raw[cameraKey(k)];
  return {
    speak: pick(r("speak"), ["sometimes", "always", "bubble", "never"] as const, d.speak),
    often: pick(r("often"), ["smart", "every", "rarely"] as const, d.often),
    faceSens: num(r("faceSens"), d.faceSens, 0, 1),
    headSens: num(r("headSens"), num(r("faceSens"), d.faceSens, 0, 1), 0, 1),
    longMood: pick(r("longMood"), ["checkin", "suggest", "adapt", "off"] as const, d.longMood),
    moodLog: bool(r("moodLog"), d.moodLog),
    thumbs: pick(r("thumbs"), ["context", "answer", "song", "move"] as const, d.thumbs),
    faceShortcuts: pick(r("faceShortcuts"), ["off", "few", "many"] as const, d.faceShortcuts),
    faceMap: json(r("faceMap")),
    signCmds: pick(r("signCmds"), ["off", "few", "many"] as const, d.signCmds),
    signMap: json(r("signMap")),
    posture: bool(r("posture"), d.posture),
    stretch: bool(r("stretch"), d.stretch),
    stretchMins: num(r("stretchMins"), d.stretchMins, 15, 240),
    awayBack: bool(r("awayBack"), d.awayBack),
    danceAlong: bool(r("danceAlong"), d.danceAlong),
    poseRun: pick(r("poseRun"), ["needed", "always", "off"] as const, d.poseRun),
    poseModel: pick(r("poseModel"), ["lite", "full", "heavy"] as const, d.poseModel),
    gameSpeed: pick(r("gameSpeed"), ["full", "balanced", "light"] as const, d.gameSpeed),
    rpsBrain: pick(r("rpsBrain"), ["fair", "smart", "cheeky"] as const, d.rpsBrain),
    simon: pick(r("simon"), ["easy", "normal", "hard"] as const, d.simon),
    gameView: pick(r("gameView"), ["card", "window", "him"] as const, d.gameView),
    gameTalk: pick(r("gameTalk"), ["hype", "chill", "silent"] as const, d.gameTalk),
    players: r("players") === "2" ? 2 : 1,
    cloudModel: r("cloudModel") ?? d.cloudModel,
  };
}

export const SPEAK_LABEL: Record<Speak, string> = { sometimes: "Sometimes", always: "Always a line", bubble: "Bubble only", never: "Never" };
export const OFTEN_LABEL: Record<Often, string> = { smart: "Smart cooldown", every: "Every time", rarely: "Rarely" };
export const LONG_LABEL: Record<LongMood, string> = { checkin: "Gentle check-in", suggest: "Suggest something", adapt: "Just adapt", off: "Off" };
export const THUMBS_LABEL: Record<Thumbs, string> = { context: "Depends on what's happening", answer: "The last AI answer", song: "The playing song", move: "His current move" };
export const SHORTCUT_LABEL: Record<Shortcuts, string> = { off: "Off", few: "A few", many: "Many + custom" };

export const POSE_MODEL_LABEL: Record<PoseModel, string> = { lite: "Lite (fastest)", full: "Full", heavy: "Heavy (most accurate)" };
/** Fix 11: the body model id to load. A bigger model needs enough processor cores, and steps down to lite after it
 *  made the checks too slow (`slow`, set by the vision loop until the settings change). */
export function poseModelFor(pick: PoseModel, cores: number, slow: boolean): "pose" | "poseFull" | "poseHeavy" {
  if (slow || pick === "lite") return "pose";
  if (pick === "heavy" && cores >= 8) return "poseHeavy";
  return cores >= 4 ? "poseFull" : "pose";
}

/** Vision rate (per second) while a game runs: full speed by default. */
export const gameRate = (p: Pick<CameraPlus, "gameSpeed">) => (p.gameSpeed === "full" ? 15 : p.gameSpeed === "balanced" ? 8 : 4);

/** Parses a custom map setting ("smile" → "open music"); bad JSON is an empty map. */
export function mapOf(raw: string): Record<string, string> {
  try {
    const o = JSON.parse(raw);
    const out: Record<string, string> = {};
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 200);
    return out;
  } catch {
    return {};
  }
}
