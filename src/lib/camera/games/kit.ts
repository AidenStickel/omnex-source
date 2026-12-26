// Companion games Part 5: small helpers the new games share (loaded with them, never at start-up): his common lines,
// the home AI with a time limit (only when "Home AI adds questions" is on; the built-in banks always work), soft
// beeps for the memory pads and the beat, and pointing at a board with your index finger (Part 4's tracked hand).
import { tune } from "../../companion/tune";
import { gl } from "./lines";
import type { GameCtx } from "./host";
import type { Live } from "../loop";

/** "Yes!" / "Not quite. It's Paris." and friends. */
export const p5 = {
  right: () => gl("game.p5.right"),
  wrong: (answer: string) => gl("game.p5.wrong", { answer }),
  timeUp: (answer: string) => gl("game.p5.timeUp", { answer }),
  streak: (n: number) => gl("game.p5.streak", { n }),
  youWin: () => gl("game.p5.youWin"),
  iWin: () => gl("game.p5.iWin"),
  draw: () => gl("game.p5.draw"),
  thinking: () => gl("game.p5.thinking"),
  p2turn: (p: number) => gl("game.p5.p2turn", { p }),
};

/** The home AI's answer within the time limit, or null (off, not running, too slow). Local only. */
export async function askAi(system: string, text: string): Promise<string | null> {
  if (!tune("game.ai")) return null;
  try {
    const { askHome } = await import("../../voice/homeAi");
    const t = await Promise.race([askHome(system, text, false), new Promise<null>((r) => window.setTimeout(() => r(null), tune("game.ai.timeoutMs")))]);
    const clean = (t ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    return clean || null;
  } catch {
    return null;
  }
}

/** The first JSON object in an AI answer, or null. */
export function jsonIn<T>(text: string | null): T | null {
  const m = /\{[\s\S]*\}/.exec(text ?? "");
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}

let audio: AudioContext | null = null;
/** A short soft beep (memory pads, the beat, hits). */
export function beep(freq: number, ms = 160, vol = 0.12, wave: OscillatorType = "square") {
  if (typeof AudioContext === "undefined") return;
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = wave;
    o.frequency.value = freq;
    const t = audio.currentTime;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + ms / 1000 + 0.02);
  } catch {
    // no audio device: silent play
  }
}

/** The four memory pads: color and tone. */
export const PADS: { color: string; tone: number; name: string }[] = [
  { color: "#ff5a5a", tone: 330, name: "red" },
  { color: "#4fd17a", tone: 392, name: "green" },
  { color: "#4f9dff", tone: 494, name: "blue" },
  { color: "#ffd34f", tone: 587, name: "yellow" },
];

/** Pointing at a board with your index finger: the cell under the fingertip (as you see yourself, mirrored), once
 *  you hold it there. The whole picture maps onto the board, with a margin. */
export class Pointer {
  private cell = -1;
  private since = 0;
  private fired = -1;
  readonly cols: number;
  readonly rows: number;
  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
  }

  /** The cell chosen now (held long enough), or -1. Also the cell under the finger, for the card. */
  feed(l: Live, now: number): { pick: number; over: number } {
    const tip = l.hand?.[8];
    if (!tip || l.sign !== "point") {
      this.cell = -1;
      this.fired = -1;
      return { pick: -1, over: -1 };
    }
    const m = 0.15;
    const x = Math.min(0.999, Math.max(0, (1 - tip.x - m) / (1 - 2 * m)));
    const y = Math.min(0.999, Math.max(0, (tip.y - m) / (1 - 2 * m)));
    const c = Math.floor(y * this.rows) * this.cols + Math.floor(x * this.cols);
    if (c !== this.cell) {
      this.cell = c;
      this.since = now;
      this.fired = -1;
    }
    if (this.fired !== c && now - this.since >= tune("game.point.holdMs")) {
      this.fired = c;
      return { pick: c, over: c };
    }
    return { pick: -1, over: c };
  }
}

/** "pick:2" → 2; null when the op isn't that kind. */
export function opNum(op: string, kind: string): number | null {
  if (!op.startsWith(kind + ":")) return null;
  const n = Number(op.slice(kind.length + 1));
  return Number.isInteger(n) ? n : null;
}

/** Ends a game that hears everything when you say "stop" or "I quit" (the voice table also catches these). */
export const quitWords = (t: string) => /^(stop|quit|end|exit)( the)?( game)?$|^i quit$|^game over$/i.test(t.trim());

export type { GameCtx };
