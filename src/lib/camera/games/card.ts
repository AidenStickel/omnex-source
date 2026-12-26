// Camera games: what the game card shows (the small Neon card next to CRT Bot, or the full game window in Omnex).
// Plain data shared by the main window and the companion window.

export interface GameCardData {
  game: string;
  title: string;
  /** The big text: a countdown word, a score, "Go!", a sum. */
  big?: string;
  line?: string;
  score?: string;
  /** Time left, 0..1. */
  timer?: number;
  hint?: string;
  /** A trophy just earned. */
  trophy?: string;
  /** Air drawing: the strokes so far, as you see them (flat x, y lists in 0..1). */
  strokes?: number[][];
  /** Part 4: each stroke's color and thickness (doodle), in the same order. */
  colors?: string[];
  widths?: number[];
  /** The fingertip cursor (as you see it): where the pen is, and whether it is down or erasing. */
  cursor?: { x: number; y: number; mode: "up" | "down" | "erase" } | null;
  /** Doodle: the current color and thickness (the full window's toolbar shows them). */
  tool?: { color: string; width: number };
  /** Calibration: the sign to show (its label) and progress 0..1. */
  teach?: { what: string; done: number };
  /** Part 5: a board to click (tic-tac-toe marks, Connect 4 pieces, sliding puzzle numbers, memory pads). `hot`
   *  cells glow (a win, a hint), `lit` is the pad lit now, `off` stops clicks while he plays. */
  board?: { kind: "ttt" | "c4" | "slide" | "pads"; cols: number; cells: string[]; hot?: number[]; lit?: number; off?: boolean };
  /** Answers to click (trivia); after an answer `right` and `picked` show how it went. */
  choices?: string[];
  right?: number;
  picked?: number;
  /** Hangman: the letter keys, with the letters used so far. */
  keys?: string;
  /** The full game window's text box (word games): its placeholder. */
  input?: string;
  /** Boxing: targets and his throws over your picture (as you see it, 0..1). */
  marks?: { x: number; y: number; r: number; kind: "target" | "throw" | "hit" }[];
  /** False when the game doesn't use the camera (the full window shows the board instead of your picture). */
  cam?: boolean;
}

/** Window event: a toolbar button in the full game window (detail = the op: "undo", "color", "save"…). */
export const GAME_OP = "omnex:camera-game-op";

/** Main → companion window: a stop button on the card goes back to the main window with this op. */
export const CARD_STOP = "camgame";
/** Window event: the full game window's Stop button. */
export const GAME_STOP = "omnex:camera-game-stop";

/** Strokes for the card, thinned so the event stays small. */
export function packStrokes(strokes: { x: number; y: number }[][], max = 400): number[][] {
  const total = strokes.reduce((n, s) => n + s.length, 0) || 1;
  const step = Math.max(1, Math.ceil(total / max));
  return strokes.map((s) => s.filter((_, i) => i % step === 0 || i === s.length - 1).flatMap((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]));
}

let last: GameCardData | null = null;
/** The card on show now (the full game window reads it when it opens). */
export const lastCard = () => last;
export function setLastCard(c: GameCardData | null) {
  last = c;
}
