// Companion Part 1d, more interactivity (spec "More interactivity", owner's 10 answers), the pure parts: the
// right-click radial menu (Talk, Pet, Play, Feed, Hide, Sleep, Settings, and Play's games), what each file-drop
// choice does, the photo file's name, and the hover games (shy, ticklish, hold still for a pose).
// Tests: tests/ui/companionInteract.test.mjs.
import type { StateId } from "./types.ts";
import { tune, tuneDefault, tuneLine, type TuneKey } from "./tune.ts";

/** A spoken line from a "lines" tunable with {name} filled in. */
const said = (k: TuneKey, name: string) => tuneLine(k).replace(/\{name\}/g, () => name);

export interface RadialItem { id: string; label: string }
export const RADIAL: RadialItem[] = [
  { id: "talk", label: "Talk" },
  { id: "mute", label: "Mute mic" },
  { id: "pet", label: "Pet" },
  { id: "play", label: "Play" },
  { id: "games", label: "Games" },
  { id: "gestures", label: "Gestures" },
  { id: "feed", label: "Feed" },
  { id: "hide", label: "Hide" },
  { id: "sleep", label: "Sleep" },
  { id: "settings", label: "Settings" },
];
/** Argus's right-click menu: talk, mute, gestures, hide, sleep, settings (no sprite play). */
export const HOLO_RADIAL: RadialItem[] = RADIAL.filter((r) => ["talk", "mute", "gestures", "hide", "sleep", "settings"].includes(r.id));
/** Play's ring: the games and toys, and the photo. */
export const PLAY_RING: RadialItem[] = [
  { id: "tag", label: "Tag" },
  { id: "seek", label: "Hide & seek" },
  { id: "toss", label: "Toss" },
  { id: "ball", label: "Ball" },
  { id: "yarn", label: "Yarn" },
  { id: "catch", label: "Catch" },
  { id: "photo", label: "Photo" },
  { id: "back", label: "Back" },
];

/** Camera Part 3: the Games ring (camera games; they start in the main window, where the camera runs). */
export const GAMES_RING: RadialItem[] = [
  { id: "cg:rps", label: "Rock paper scissors" },
  { id: "cg:simon", label: "Simon says" },
  { id: "cg:stare", label: "Staring contest" },
  { id: "cg:peek", label: "Peekaboo" },
  { id: "cg:copy", label: "Copy me" },
  { id: "cg:charades", label: "Guess my face" },
  { id: "cg:reaction", label: "Reaction speed" },
  { id: "cg:math", label: "Finger math" },
  { id: "cg:draw", label: "Air drawing" },
  { id: "words", label: "Word games" },
  { id: "puzzles", label: "Puzzles & moves" },
  { id: "back", label: "Back" },
];

/** Part 5: the word and trivia games (no camera needed). */
export const WORDS_RING: RadialItem[] = [
  { id: "cg:trivia", label: "Trivia" },
  { id: "cg:song", label: "Guess the song" },
  { id: "cg:hangman", label: "Hangman" },
  { id: "cg:chain", label: "Word chain" },
  { id: "cg:riddle", label: "Riddles" },
  { id: "cg:twenty", label: "20 questions" },
  { id: "gback", label: "Back" },
];

/** Part 5: brain and puzzle games, and the camera and body games. */
export const PUZZLES_RING: RadialItem[] = [
  { id: "cg:memory", label: "Memory" },
  { id: "cg:ttt", label: "Tic-tac-toe" },
  { id: "cg:c4", label: "Connect 4" },
  { id: "cg:sprint", label: "Math sprint" },
  { id: "cg:slide", label: "Sliding puzzle" },
  { id: "cg:dance", label: "Dance battle" },
  { id: "cg:box", label: "Boxing" },
  { id: "gback", label: "Back" },
];

export interface RadialPlan {
  /** An order for the companion window itself ({ op, arg }). */
  tell?: { op: string; arg?: string };
  /** A message for the main window (CMD_EVENT): listen, or "camgame" with `text` = the game. */
  cmd?: string;
  text?: string;
  /** Open this Omnex page. */
  page?: string;
  /** Show another ring. */
  ring?: "play" | "main" | "games" | "words" | "puzzles";
}

/** What a radial button does. Unknown ids do nothing. */
export function radialPlan(id: string): RadialPlan {
  switch (id) {
    case "talk": return { cmd: "listen" };
    case "mute": return { cmd: "mute" };
    case "unmute": return { cmd: "unmute" };
    case "pet": return { tell: { op: "pet" } };
    case "play": return { ring: "play" };
    case "games": return { ring: "games" };
    case "gestures": return { cmd: "gestures" };
    case "words": return { ring: "words" };
    case "puzzles": return { ring: "puzzles" };
    case "gback": return { ring: "games" };
    case "feed": return { tell: { op: "snack" } };
    case "hide": return { tell: { op: "hide" } };
    case "sleep": return { tell: { op: "sleep" } };
    case "settings": return { page: "companion" };
    case "tag": return { tell: { op: "cursorgame", arg: "tag" } };
    case "seek": return { tell: { op: "cursorgame", arg: "seek" } };
    case "toss": return { tell: { op: "toss", arg: "on" } };
    case "ball": return { tell: { op: "toy", arg: "ball" } };
    case "yarn": return { tell: { op: "toy", arg: "yarn" } };
    case "catch": return { tell: { op: "catch" } };
    case "photo": return { tell: { op: "photo" } };
    case "back": return { ring: "main" };
    default: return id.startsWith("cg:") ? { cmd: "camgame", text: id.slice(3) } : {};
  }
}

/** Button centres around (0, 0), `r` px out, the first at the top, clockwise. */
export function radialLayout(n: number, r: number): { x: number; y: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, n);
    return { x: Math.round(Math.cos(a) * r), y: Math.round(Math.sin(a) * r) };
  });
}

// ---------- a file dropped on it ----------

export type DropChoice = "summarize" | "explain" | "convert" | "teach" | "library";
export const DROP_CHOICES: { id: DropChoice; label: string }[] = [
  { id: "summarize", label: "Summarize" },
  { id: "explain", label: "Explain" },
  { id: "convert", label: "Convert" },
  { id: "teach", label: "Teach me this" },
  { id: "library", label: "File in Library" },
];

export interface DropPlan {
  /** "chat": AI Chat opens with the file attached and `prompt` in the box; "library": copied into the Library. */
  kind: "chat" | "library";
  prompt: string;
  /** What it says. */
  say: string;
  /** Set when the full feature comes later (it does the closest thing now). */
  deferred?: string;
}

export const fileName = (path: string) => path.replace(/^.*[\\/]/, "");

/** What a drop choice does with the file. The Library keeps offline wikis (.zim); other files go to AI Chat. */
export function dropPlan(choice: DropChoice, path: string): DropPlan {
  const name = fileName(path);
  switch (choice) {
    case "summarize": return { kind: "chat", prompt: tune("fun.dropAsk.summarize"), say: said("fun.drop.summarize", name) };
    case "explain": return { kind: "chat", prompt: tune("fun.dropAsk.explain"), say: said("fun.drop.explain", name) };
    case "convert": return { kind: "chat", prompt: tune("fun.dropAsk.convert"), say: said("fun.drop.convert", name) };
    case "teach": return { kind: "chat", prompt: tune("fun.dropAsk.teach"), say: said("fun.drop.teach", name), deferred: "Narrated lessons come with Part 2 (Lessons); AI Chat teaches it for now." };
    case "library":
      if (/\.zim$/i.test(name)) return { kind: "library", prompt: "", say: said("fun.drop.filed", name) };
      return { kind: "chat", prompt: tune("fun.dropAsk.keep"), say: said("fun.drop.notWiki", name), deferred: "Filing any file in the Library needs a Library for documents (later)." };
  }
}

// ---------- photo mode ----------

/** "CRT-Bot-2026-12-26-15-30-12.png": the character and the local time, safe on every system. */
export function photoName(who: string, d: Date, ext: "png" | "gif"): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const base = who.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Companion";
  return `${base}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.${ext}`;
}

/** The poses it strikes for a photo (one at random). */
export const PHOTO_POSES: StateId[] = ["victory", "thumbsup", "salute", "hearteyes"];

// ---------- hover ----------

export type HoverEvent = "shy" | "tickle" | "pose";
// The constants are the defaults; the live values are the "fun.*" hover tunables (Tune everything).
/** Hovered this long → shy (it blushes and looks away). */
export const SHY_MS = tuneDefault("fun.shyMs");
/** The mouse held still on it this long → a cute pose (after the pets). */
export const POSE_MS = tuneDefault("fun.poseMs");
/** Direction changes within TICKLE_WINDOW_MS that count as a fast wiggle. */
export const TICKLE_TURNS = tuneDefault("fun.tickleTurns");
export const TICKLE_WINDOW_MS = tuneDefault("fun.tickleWindowMs");

/** Watches the mouse over the character: shy after a long hover, ticklish on a fast wiggle, a pose when held still. */
export class HoverTrack {
  private since: number | null = null;
  private stillSince = 0;
  private last: { x: number; y: number } | null = null;
  private dir = 0;
  private turns: number[] = [];
  private done = new Set<HoverEvent>();
  private tickleAt = -Infinity;

  /** One mouse sample (screen px). Returns at most one event per sample. */
  feed(onChar: boolean, x: number, y: number, now: number): HoverEvent | null {
    if (!onChar) {
      this.since = null;
      this.last = null;
      this.turns = [];
      this.done.clear();
      return null;
    }
    if (this.since === null) {
      this.since = now;
      this.stillSince = now;
      this.last = { x, y };
      return null;
    }
    const l = this.last ?? { x, y };
    const dx = x - l.x;
    if (Math.hypot(dx, y - l.y) > 3) this.stillSince = now;
    if (Math.abs(dx) >= tune("fun.wigglePx")) {
      const d = Math.sign(dx);
      if (this.dir && d !== this.dir) this.turns.push(now);
      this.dir = d;
    }
    this.last = { x, y };
    const win = tune("fun.tickleWindowMs");
    this.turns = this.turns.filter((t) => now - t < win);
    if (this.turns.length >= tune("fun.tickleTurns") && now - this.tickleAt > tune("fun.tickleGapMs")) {
      this.tickleAt = now;
      this.turns = [];
      return "tickle";
    }
    if (!this.done.has("pose") && now - this.stillSince >= tune("fun.poseMs")) {
      this.done.add("pose");
      return "pose";
    }
    if (!this.done.has("shy") && now - this.since >= tune("fun.shyMs")) {
      this.done.add("shy");
      return "shy";
    }
    return null;
  }
}
