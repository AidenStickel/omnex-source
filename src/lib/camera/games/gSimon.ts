// Camera game: Simon says. He points and gives an order (a hand sign, a head move, a face or a body move); only
// "Simon says" orders count. The difficulty setting (easy / normal / hard) sets the traps, the time and how many
// steps an order has. One mistake ends the game; the score is the rounds you got through.
import { camId, type CamEvent } from "../camEvents";
import { checkRound, decidedEarly, nextRound, type Round } from "./simon";
import type { Game, GameCtx } from "./host";
import { tune } from "../../companion/tune.ts";
import { gl, glAt } from "./lines.ts";

export function simonGame(ctx: GameCtx): Game {
  const pose = ctx.plus.poseRun !== "off";
  let n = 0;
  let r: Round | null = null;
  let t0 = 0;
  let done: string[] = [];
  let waitUntil = 0;
  let over = false;
  let lastTimer = 0;

  const next = (now: number) => {
    r = nextRound(ctx.plus.simon, n, ctx.rnd, pose);
    t0 = now;
    done = [];
    ctx.anim("simonpoint", "pointing");
    ctx.card({ big: `Round ${n + 1}`, line: r.text, timer: 1, score: `Score ${n}` });
    ctx.say(r.text, true);
  };

  const judge = (now: number) => {
    if (!r) return;
    const res = checkRound(r, done);
    const trap = !r.simon;
    r = null;
    if (res === "pass") {
      n++;
      ctx.anim("happy", "happy");
      ctx.card({ line: gl(trap ? "game.simon.dodgedCard" : "game.simon.passCard"), timer: undefined, score: `Score ${n}` });
      ctx.say(trap ? gl("game.simon.dodged") : glAt("game.simon.pass", n));
      waitUntil = now + tune("game.simon.passMs");
      return;
    }
    over = true;
    ctx.anim("soreloser", "sorry");
    const why = gl(trap ? "game.simon.outTrap" : "game.simon.outSlow");
    ctx.card({ line: why, timer: undefined });
    ctx.end({ game: "simon", result: "done", score: n }, gl("game.simon.final", { why, n, rounds: `${n} round${n === 1 ? "" : "s"}` }));
  };

  return {
    needs: { hands: true, mesh: true, pose },
    start() {
      const lvl = ctx.plus.simon;
      ctx.card({ big: "Simon says", line: gl("game.simon.introCard", { level: lvl }) });
      ctx.say(gl("game.simon.intro", { level: lvl }), true);
      waitUntil = performance.now() + tune("game.simon.startMs");
    },
    tick(now) {
      if (over) return;
      if (!r) {
        if (waitUntil && now >= waitUntil) {
          waitUntil = 0;
          next(now);
        }
        return;
      }
      const left = 1 - (now - t0) / r.ms;
      if (now - lastTimer > 250) {
        lastTimer = now;
        ctx.card({ timer: Math.max(0, left) });
      }
      if (left <= 0 || (now - t0 > tune("game.simon.earlyMs") && decidedEarly(r, done))) judge(now);
    },
    onCam(e: CamEvent) {
      if (!r || performance.now() - t0 < tune("game.simon.graceMs")) return;
      const id = camId(e);
      if (id.startsWith("blink") || id.startsWith("count") || id.startsWith("unsure")) return;
      if (done[done.length - 1] !== id) done.push(id);
    },
    stop() {
      over = true;
    },
  };
}
