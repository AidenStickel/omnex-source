// Companion game Part 5: math sprint. As many sums as you can in a minute (tunable): say or type the answer, click
// one of four, or hold it up on your fingers (answers stay 0–10 then; needs camera games on). The level rises after
// three right in a row and drops after two misses. Two players take turns, one sprint each.
import { mathSprintQ, sprintPoints } from "./puzzles";
import { levelFor, shuffle } from "./trivia";
import { numberIn } from "./fuzzy";
import { beep, opNum } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";
import { learnConfirmed } from "./gameLearn";

export function sprintGame(ctx: GameCtx): Game {
  const fingers = ctx.cam;
  const two = ctx.players === 2;
  const total = tune("game.sprint.secs") * 1000;
  let level = levelFor("adaptive", ctx.strength());
  let q: { text: string; answer: number } | null = null;
  let choices: string[] = [];
  let phase: "intro" | "run" | "between" | "done" = "intro";
  let start = 0;
  let qAt = 0;
  let waitUntil = 0;
  let heldSince = -1;
  let run = 0;
  let miss = 0;
  let player = 0;
  const solved: [number, number] = [0, 0];
  const pts: [number, number] = [0, 0];

  const ask = (now: number) => {
    q = mathSprintQ(level, ctx.rnd, fingers);
    qAt = now;
    heldSince = -1;
    const wrong = new Set<number>();
    while (wrong.size < 3) {
      const d = q.answer + (Math.floor(ctx.rnd() * 7) - 3 || 4);
      if (d >= 0 && d !== q.answer) wrong.add(d);
    }
    choices = ctx.voice ? [] : shuffle([q.answer, ...wrong].map(String), ctx.rnd);
    ctx.card({ big: `${q.text} = ?`, choices: choices.length ? choices : undefined, right: undefined, picked: undefined, score: two ? `P${player + 1}: ${solved[player]} solved` : `${solved[0]} solved · ${pts[0]} pts`, hint: fingers ? "Say it, click it, or hold it up on your fingers" : undefined });
    if (ctx.voice) {
      ctx.say(q.text.replace("−", "minus").replace("×", "times").replace("÷", "divided by"), true);
      ctx.listen(q.text);
    }
  };

  const answer = (n: number | null, now: number) => {
    if (phase !== "run" || !q || n === null) return false;
    if (n === q.answer) {
      solved[player]++;
      pts[player] += sprintPoints(now - qAt, level);
      run++;
      miss = 0;
      beep(880, 90, 0.08);
      if (run % 3 === 0 && level < 3) level++;
      if (ctx.voice) ctx.say("Yes!");
    } else {
      run = 0;
      miss++;
      beep(180, 160, 0.08, "sawtooth");
      if (miss >= 2 && level > 1) (level--, (miss = 0));
      if (ctx.voice) ctx.say(`No, ${q.answer}.`);
    }
    ask(now);
    return true;
  };

  const end = () => {
    phase = "done";
    ctx.card({ choices: undefined, timer: undefined });
    if (two) {
      const w = solved[0] === solved[1] ? 0 : solved[0] > solved[1] ? 1 : 2;
      return ctx.end({ game: "sprint", result: "done", score: solved[0], p2: solved[1] }, `Player 1 solved ${solved[0]}, player 2 ${solved[1]}. ${w ? `Player ${w} wins!` : "A tie!"}`);
    }
    ctx.anim(solved[0] >= 15 ? "trophy" : "clap", "happy");
    ctx.end({ game: "sprint", result: "done", score: solved[0], margin: Math.max(-1, Math.min(1, (solved[0] - 12) / 8)) }, `Time! You solved ${solved[0]} sums for ${pts[0]} points.`);
  };

  return {
    needs: fingers ? { hands: true } : {},
    hearAll: true,
    start() {
      ctx.card({ big: "Math sprint", line: `${Math.round(total / 1000)} seconds. As many sums as you can!` });
      ctx.say(`Math sprint! ${Math.round(total / 1000)} seconds. Ready… go!`, true);
      ctx.anim("countdown", "excited");
      waitUntil = performance.now() + 3200;
    },
    tick(now) {
      if ((phase === "intro" || phase === "between") && now >= waitUntil) {
        phase = "run";
        start = now;
        return ask(now);
      }
      if (phase !== "run") return;
      const left = 1 - (now - start) / total;
      ctx.card({ timer: Math.max(0, left) });
      if (left <= 0) {
        if (two && player === 0) {
          player = 1;
          phase = "between";
          waitUntil = now + 3000;
          level = levelFor("adaptive", ctx.strength());
          ctx.card({ big: "Player 2", line: `Player 1 solved ${solved[0]}. Player 2, get ready!`, choices: undefined });
          ctx.say(`Player 1 solved ${solved[0]}. Player 2, get ready!`, true);
          return;
        }
        return end();
      }
      if (fingers && q) {
        const c = ctx.live().count;
        if (c === q.answer && now - qAt > 500) {
          heldSince = heldSince < 0 ? now : heldSince;
          if (now - heldSince > 500) {
            // A right answer held on one hand teaches the reader that count (calibration limits fix 9).
            learnConfirmed(ctx.live(), { count: c });
            answer(c, now);
          }
        } else heldSince = -1;
      }
    },
    onCam() {},
    onSaid(text) {
      if (phase !== "run") return false;
      return answer(numberIn(text), performance.now());
    },
    async command(op) {
      const i = opNum(op, "pick");
      if (i !== null && choices[i] !== undefined) answer(Number(choices[i]), performance.now());
      return "";
    },
    stop() {
      phase = "done";
    },
  };
}
