// Camera games: reaction speed (five rounds: hand down, wait for "Go!", then show your open hand as fast as you can;
// a hand before "Go!" is a false start; with two players the first open hand wins the round) and finger math (sums
// you answer with your fingers, 1–10 on two hands, ten questions).
import type { CamEvent } from "../camEvents";
import { playerOf, signOf } from "../signs";
import { goDelay, mathQuestion, reactionResult, reactionWord } from "./mini";
import type { Game, GameCtx } from "./host";
import { tune } from "../../companion/tune.ts";
import { gl, glAt, gt, numWord } from "./lines.ts";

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
  const palms = () => (ctx.live().hands ?? []).filter((h) => signOf(h) === "palm");

  const ready = (now: number) => {
    const total = tune("game.reaction.rounds");
    if (round >= total) {
      phase = "done";
      if (two) return ctx.end({ game: "reaction", result: "done" }, gl("game.reaction.final2", { p1: wins[0], p2: wins[1], verdict: wins[0] === wins[1] ? gl("game.reaction.tie2") : gl("game.reaction.winner2", { p: wins[0] > wins[1] ? 1 : 2 }) }));
      const best = times.length ? Math.min(...times) : 0;
      if (!best) return ctx.end(null, gl("game.reaction.none"));
      return ctx.end({ game: "reaction", result: "done", score: best, lowerBetter: true }, gl("game.reaction.final", { ms: best, word: reactionWord(best) }));
    }
    round++;
    phase = "ready";
    readyAt = now;
    ctx.anim("flashready", "listening");
    ctx.card({ big: gt("game.reaction.handDown"), line: gl("game.reaction.ready", { n: round, total }), score: two ? `P1 ${wins[0]} : ${wins[1]} P2` : times.length ? `Best ${Math.min(...times)} ms` : "" });
  };

  return {
    needs: { hands: true },
    start() {
      ctx.card({ big: "Reaction speed", line: gl(two ? "game.reaction.introCard2" : "game.reaction.introCard") });
      ctx.say(gl(two ? "game.reaction.intro2" : "game.reaction.intro"), true);
      waitUntil = performance.now() + tune("game.reaction.startMs");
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
        if (!up.length && now - readyAt > tune("game.reaction.downMs")) {
          phase = "wait";
          goAt = now + goDelay(ctx.rnd);
          ctx.card({ big: gt("game.reaction.waitWord") });
        }
        return;
      }
      if (phase === "wait") {
        if (up.length) {
          const r = reactionResult(goAt, now);
          if (r.falseStart) {
            ctx.anim("soreloser", "sorry");
            const fs = gl("game.reaction.falseStart");
            ctx.card({ big: fs, line: gl("game.reaction.falseCard") });
            ctx.say(fs);
            phase = "pause";
            waitUntil = now + tune("game.reaction.falseMs");
            round--;
            return;
          }
        }
        if (now >= goAt) {
          phase = "go";
          ctx.card({ big: gt("game.reaction.goWord") });
          ctx.anim("excited", "excited");
        }
        return;
      }
      if (phase === "go") {
        if (up.length) {
          const ms = reactionResult(goAt, now).ms;
          phase = "pause";
          waitUntil = now + tune("game.reaction.resultMs");
          if (two) {
            const p = playerOf(up[0]);
            wins[p - 1]++;
            ctx.card({ big: `Player ${p}!`, line: `${ms} ms`, score: `P1 ${wins[0]} : ${wins[1]} P2` });
            ctx.say(gl("game.reaction.result2", { p, ms }));
          } else {
            times.push(ms);
            const word = reactionWord(ms);
            ctx.card({ big: `${ms} ms`, line: word, score: `Best ${Math.min(...times)} ms` });
            ctx.say(gl("game.reaction.result", { ms, word }));
          }
        } else if (now - goAt > tune("game.reaction.slowMs")) {
          phase = "pause";
          waitUntil = now + tune("game.reaction.slowPauseMs");
          const secs = Math.round(tune("game.reaction.slowMs") / 100) / 10;
          ctx.card({ big: gt("game.reaction.slowWord"), line: gl("game.reaction.slowCard", { secs, secsWord: Number.isInteger(secs) ? numWord(secs) : String(secs) }) });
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
    const total = tune("game.math.questions");
    if (n >= total) {
      over = true;
      return ctx.end({ game: "math", result: right >= tune("game.math.winAt") ? "win" : "done", score: right }, gl("game.math.final", { right, total }) + (right === total ? " " + gl("game.math.perfect") : ""));
    }
    q = mathQuestion(n, ctx.rnd);
    n++;
    t0 = now;
    wrongSince = -1;
    ctx.anim("thinking", "thinking");
    ctx.card({ big: `${q.text.replace(" plus ", " + ").replace(" minus ", " − ")} = ?`, line: gl("game.math.askCard", { n, total }), score: `${right} right`, timer: 1 });
    ctx.say(gl("game.math.ask", { sum: q.text }), true);
  };

  const result = (ok: boolean, now: number) => {
    if (!q) return;
    if (ok) right++;
    ctx.anim(ok ? "happy" : "sorry", ok ? "happy" : "sorry");
    const v = { answer: q.answer };
    ctx.card({ line: gl(ok ? "game.math.rightCard" : "game.math.wrongCard", v), score: `${right} right`, timer: undefined });
    ctx.say(ok ? glAt("game.math.right", right) : gl("game.math.wrong", v));
    q = null;
    waitUntil = now + tune("game.math.pauseMs");
  };

  return {
    needs: { hands: true },
    start() {
      ctx.card({ big: "Finger math", line: gl("game.math.introCard") });
      ctx.say(gl("game.math.intro"), true);
      waitUntil = performance.now() + tune("game.math.startMs");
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
      const timeMs = tune("game.math.timeMs");
      ctx.card({ timer: Math.max(0, 1 - (now - t0) / timeMs) });
      if (c === q.answer && now - t0 > tune("game.math.acceptMs")) return result(true, now);
      // A steady wrong answer held 1.5 s (after the first 3 s; both tunable) counts as the answer.
      if (c !== null && c > 0 && c !== q.answer && now - t0 > tune("game.math.wrongAfterMs")) {
        wrongSince = wrongSince < 0 ? now : wrongSince;
        if (now - wrongSince > tune("game.math.holdWrongMs")) return result(false, now);
      } else wrongSince = -1;
      if (now - t0 > timeMs) result(false, now);
    },
    onCam(_e: CamEvent) {},
    stop() {
      over = true;
    },
  };
}
