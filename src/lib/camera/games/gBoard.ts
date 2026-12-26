// Companion games Part 5: tic-tac-toe and Connect 4 against him (or two players on one PC). Click a square or
// column, say it ("top left", "center", "seven", "column three"), or point at it with your index finger and hold
// (when camera games are on). His strength follows the Opponent strength setting (adaptive learns from results).
import { c4Drop, c4Move, c4Winner, C4_COLS, C4_ROWS, tttMove, tttWinner, tttLine } from "./boards";
import { depthFor, mistakeFor } from "./adaptive";
import { norm, numberIn } from "./fuzzy";
import { opNum, p5, Pointer } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";
import { learnConfirmed } from "./gameLearn";

const FIRST_KEY = "omnex.games.boardFirst";
/** Who starts: you, him, or taking turns from game to game. */
function youFirst(): boolean {
  const f = tune("game.board.first");
  if (f !== "alternate") return f === "you";
  let last = "him";
  try {
    last = localStorage.getItem(FIRST_KEY) ?? "him";
    localStorage.setItem(FIRST_KEY, last === "you" ? "him" : "you");
  } catch {
    // private mode: you start
  }
  return last !== "you";
}

const ROW: Record<string, number> = { top: 0, upper: 0, middle: 1, center: 1, centre: 1, bottom: 2, lower: 2 };
const COL: Record<string, number> = { left: 0, middle: 1, center: 1, centre: 1, right: 2 };

/** A tic-tac-toe square from what was said (reading order 1–9, "top left", "center", "bottom"…), or -1. */
export function tttSpot(said: string): number {
  const n = norm(said);
  const num = numberIn(n);
  if (num !== null && num >= 1 && num <= 9) return num - 1;
  const w = n.split(" ");
  for (let i = 0; i + 1 < w.length; i++) if (w[i] in ROW && w[i + 1] in COL) return ROW[w[i]] * 3 + COL[w[i + 1]];
  if (w.some((x) => x === "center" || x === "centre" || x === "middle")) return 4;
  for (const x of w) {
    if (x === "top" || x === "upper") return 1;
    if (x === "bottom" || x === "lower") return 7;
    if (x === "left") return 3;
    if (x === "right") return 5;
  }
  return -1;
}

export function boardGame(ctx: GameCtx): Game {
  const c4 = ctx.id === "c4";
  const two = ctx.players === 2;
  const cols = c4 ? C4_COLS : 3;
  const marks = c4 ? ["R", "Y"] : ["X", "O"];
  const b: string[] = Array(c4 ? C4_COLS * C4_ROWS : 9).fill("");
  const pointer = ctx.cam ? new Pointer(cols, c4 ? 1 : 3) : null;
  let turn = youFirst() || two ? 0 : 1;
  let phase: "play" | "bot" | "done" = "play";
  let botAt = 0;
  let moves = 0;

  const name = (p: number) => (two ? `Player ${p + 1}` : p === 0 ? "You" : "Me");
  const show = (line: string, hot?: number[], over?: number) =>
    ctx.card({ board: { kind: c4 ? "c4" : "ttt", cols, cells: [...b], hot: hot ?? (over !== undefined && over >= 0 ? [over] : undefined), off: phase !== "play" }, line, score: two ? `${marks[0]} P1 · ${marks[1]} P2` : `You ${marks[0]} · Me ${marks[1]}` });

  const finish = () => {
    const w = c4 ? c4Winner(b) : null;
    const t = c4 ? null : tttWinner(b);
    const who = c4 ? (w ? w.who : null) : t;
    if (!who) return false;
    phase = "done";
    const hot = c4 ? w?.cells : (tttLine(b) ?? undefined);
    const draw = who === "draw";
    const p = draw ? -1 : marks.indexOf(who);
    const empty = b.filter((x) => !x).length;
    show(draw ? "A draw!" : two ? `${name(p)} wins!` : p === 0 ? "You win!" : "I win!", hot);
    const g = c4 ? "c4" : "ttt";
    if (two) {
      ctx.end({ game: g, result: "done", score: draw ? 0 : empty + 1, who: draw ? undefined : name(p) }, draw ? p5.draw() : `${name(p)} wins!`);
      return true;
    }
    ctx.anim(draw ? "tiegame" : p === 0 ? "windance" : "victory", draw ? "shrug" : p === 0 ? "excited" : "happy");
    ctx.end({ game: g, result: draw ? "tie" : p === 0 ? "win" : "lose", score: p === 0 ? empty + 1 : 0 }, draw ? p5.draw() : p === 0 ? p5.youWin() : p5.iWin());
    return true;
  };

  const next = () => {
    turn = 1 - turn;
    if (!two && turn === 1) {
      phase = "bot";
      botAt = performance.now() + tune("game.board.botDelayMs");
      ctx.anim("thinking", "thinking");
      show(p5.thinking());
      return;
    }
    phase = "play";
    const line = two ? p5.p2turn(turn + 1) : c4 ? "Your move: pick a column." : "Your move.";
    show(line);
    if (ctx.voice || two) ctx.say(line);
    ctx.listen(line);
  };

  const place = (cell: number) => {
    if (phase !== "play") return false;
    if (c4) {
      if (c4Drop(b, cell % C4_COLS, marks[turn]) < 0) return ctx.say("That column is full."), false;
    } else {
      if (cell < 0 || cell > 8 || b[cell]) return false;
      b[cell] = marks[turn];
    }
    moves++;
    if (!finish()) next();
    return true;
  };

  const botMove = () => {
    const s = ctx.strength();
    const c = c4 ? c4Move(b, marks[1], depthFor("c4", s), mistakeFor(s), ctx.rnd) : tttMove(b, marks[1] as "O", s, ctx.rnd);
    if (c < 0) return;
    if (c4) c4Drop(b, c, marks[1]);
    else b[c] = marks[1];
    moves++;
    if (ctx.voice) ctx.say(c4 ? `Column ${c + 1}.` : `I take square ${c + 1}.`);
    if (!finish()) next();
  };

  return {
    needs: pointer ? { hands: true } : {},
    hearAll: true,
    start() {
      const how = ctx.voice ? (c4 ? "Say a column from one to seven." : "Say a square from one to nine, or top left, center…") : pointer ? "Click, say it, or point and hold." : "Click or say your move.";
      ctx.card({ big: c4 ? "Connect 4" : "Tic-tac-toe", line: how });
      ctx.say(`${c4 ? "Connect 4" : "Tic-tac-toe"}! ${two ? "Player 1 starts." : turn === 0 ? "You start." : "I'll start."}`, true);
      turn = 1 - turn;
      next();
    },
    tick(now) {
      if (phase === "bot" && now >= botAt) return botMove();
      if (phase === "play" && pointer) {
        const f = pointer.feed(ctx.live(), now);
        if (f.pick >= 0) {
          // A held, sure point picked a square: it teaches the reader your pointing (calibration limits fix 9).
          learnConfirmed(ctx.live(), { sign: "point" });
          place(f.pick);
        }
        else if (f.over >= 0) show(two ? p5.p2turn(turn + 1) : "Hold to choose…", undefined, f.over);
      }
    },
    onCam() {},
    onSaid(text) {
      if (phase !== "play") return false;
      if (c4) {
        const n = numberIn(text);
        if (n !== null && n >= 1 && n <= C4_COLS) return place(n - 1), true;
        return false;
      }
      const i = tttSpot(text);
      return i >= 0 ? (place(i), true) : false;
    },
    async command(op) {
      const i = opNum(op, "cell");
      if (i !== null) place(i);
      return "";
    },
    stop() {
      phase = "done";
    },
  };
}
