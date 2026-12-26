// Camera games: reaction speed (five rounds: hand down, wait for "Go!", then show your open hand as fast as you can;
// a hand before "Go!" is a false start; with two players the first open hand wins the round) and finger math (sums
// you answer with your fingers, 1–10 on two hands, ten questions).
import type { CamEvent } from "../camEvents";
import { handSign, playerOf, readHand } from "../signs";
import { learnHand } from "../track/learn";
import { goDelay, mathQuestion, reactionResult, reactionWord } from "./mini";
import type { Game, GameCtx } from "./host";

export function quickGame(ctx: GameCtx): Game {
  return ctx.id === "math" ? math(ctx) : reaction(ctx);
}

function reaction(ctx: GameCtx): Game {
  const two = ctx.players === 2;
  let round = 0;
  let phase: "ready" | "wait" | "go" | "pause" | "done" = "pause";
  let goAt = 0;
  let readyAt = 0;
  let waitUntil = 0;
  const times: number[] = [];
  const wins: [number, number] = [0, 0];
  const palms = () => (ctx.live().hands ?? []).filter((h) => handSign(h) === "palm");

  const ready = (now: number) => {
    if (round >= 5) {
      phase = "done";
      if (two) return ctx.end({ game: "reaction", result: "done" }, `Final score: player 1 ${wins[0]}, player 2 ${wins[1]}. ${wins[0] === wins[1] ? "A tie!" : `Player ${wins[0] > wins[1] ? 1 : 2} wins!`}`);
      const best = times.length ? Math.min(...times) : 0;
      if (!best) return ctx.end(null, "No clean rounds this time. Try again!");
      return ctx.end({ game: "reaction", result: "done", score: best, lowerBetter: true }, `Your best was ${best} milliseconds. ${reactionWord(best)}`);
    }
    round++;
    phase = "ready";
    readyAt = now;
    ctx.anim("flashready", "listening");
    ctx.card({ big: "Hand down…", line: `Round ${round} of 5. Show your open hand on GO!`, score: two ? `P1 ${wins[0]} : ${wins[1]} P2` : times.length ? `Best ${Math.min(...times)} ms` : "" });
  };

  return {
    needs: { hands: true },
    start() {
      ctx.card({ big: "Reaction speed", line: two ? "First open hand after GO wins the round." : "Show your open hand the moment I say GO." });
      ctx.say(two ? "Reaction speed, two players! First open hand after go wins." : "Reaction speed! Show your open hand the moment I say go.", true);
      waitUntil = performance.now() + 2500;
    },
    tick(now) {
      if (phase === "done") return;
      if (phase === "pause") {
        if (now >= waitUntil) ready(now);
        return;
      }
      const up = palms();
      if (phase === "ready") {
        // Wait until every hand is down, then the random wait starts.
        if (!up.length && now - readyAt > 600) {
          phase = "wait";
          goAt = now + goDelay(ctx.rnd);
          ctx.card({ big: "Wait for it…" });
        }
        return;
      }
      if (phase === "wait") {
        if (up.length) {
          const r = reactionResult(goAt, now);
          if (r.falseStart) {
            ctx.anim("soreloser", "sorry");
            ctx.card({ big: "False start!", line: "Wait for GO." });
            ctx.say("False start!");
            phase = "pause";
            waitUntil = now + 1800;
            round--;
            return;
          }
        }
        if (now >= goAt) {
          phase = "go";
          ctx.card({ big: "GO!" });
          ctx.anim("excited", "excited");
        }
        return;
      }
      if (phase === "go") {
        if (up.length) {
          const ms = reactionResult(goAt, now).ms;
          phase = "pause";
          waitUntil = now + 2200;
          if (two) {
            const p = playerOf(up[0]);
            wins[p - 1]++;
            ctx.card({ big: `Player ${p}!`, line: `${ms} ms`, score: `P1 ${wins[0]} : ${wins[1]} P2` });
            ctx.say(`Player ${p}, ${ms} milliseconds!`);
          } else {
            times.push(ms);
            ctx.card({ big: `${ms} ms`, line: reactionWord(ms), score: `Best ${Math.min(...times)} ms` });
            ctx.say(`${ms} milliseconds. ${reactionWord(ms)}`);
          }
        } else if (now - goAt > 3000) {
          phase = "pause";
          waitUntil = now + 1500;
          ctx.card({ big: "Too slow!", line: "Three seconds passed." });
        }
      }
    },
    onCam() {},
    stop() {
      phase = "done";
    },
  };
}

function math(ctx: GameCtx): Game {
  let n = 0;
  let right = 0;
  let q: { text: string; answer: number } | null = null;
  let t0 = 0;
  let wrongSince = -1;
  let waitUntil = 0;
  let over = false;

  const next = (now: number) => {
    if (n >= 10) {
      over = true;
      return ctx.end({ game: "math", result: right >= 7 ? "win" : "done", score: right }, `You got ${right} out of 10!${right === 10 ? " Perfect!" : ""}`);
    }
    q = mathQuestion(n, ctx.rnd);
    n++;
    t0 = now;
    wrongSince = -1;
    ctx.anim("thinking", "thinking");
    ctx.card({ big: `${q.text.replace(" plus ", " + ").replace(" minus ", " − ")} = ?`, line: `Question ${n} of 10. Show the answer on your fingers.`, score: `${right} right`, timer: 1 });
    ctx.say(`What's ${q.text}?`, true);
  };

  const result = (ok: boolean, now: number) => {
    if (!q) return;
    if (ok) right++;
    ctx.anim(ok ? "happy" : "sorry", ok ? "happy" : "sorry");
    ctx.card({ line: ok ? `Yes, ${q.answer}!` : `It's ${q.answer}.`, score: `${right} right`, timer: undefined });
    ctx.say(ok ? ["Yes!", "Correct!", "You got it!"][right % 3] : `Not quite, it's ${q.answer}.`);
    q = null;
    waitUntil = now + 1800;
  };

  return {
    needs: { hands: true },
    start() {
      ctx.card({ big: "Finger math", line: "Answer with your fingers. Two hands go up to 10." });
      ctx.say("Finger math! Show me the answer with your fingers.", true);
      waitUntil = performance.now() + 2500;
    },
    tick(now) {
      if (over) return;
      if (!q) {
        if (waitUntil && now >= waitUntil) {
          waitUntil = 0;
          next(now);
        }
        return;
      }
      const c = ctx.live().count;
      ctx.card({ timer: Math.max(0, 1 - (now - t0) / 12000) });
      if (c === q.answer && now - t0 > 600) {
        // A right answer on one hand teaches the reader that hand's count (Part 4).
        const hs = ctx.live().hands ?? [];
        if (hs.length === 1 && q.answer <= 5) learnHand(null, q.answer, readHand(hs[0]).f, "game");
        return result(true, now);
      }
      // A steady wrong answer held 1.5 s (after the first 3 s) counts as the answer.
      if (c !== null && c > 0 && c !== q.answer && now - t0 > 3000) {
        wrongSince = wrongSince < 0 ? now : wrongSince;
        if (now - wrongSince > 1500) return result(false, now);
      } else wrongSince = -1;
      if (now - t0 > 12000) result(false, now);
    },
    onCam(_e: CamEvent) {},
    stop() {
      over = true;
    },
  };
}
