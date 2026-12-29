// Camera game: Simon says. He points and gives an order (a hand sign, a head move, a face or a body move); only
// "Simon says" orders count. The difficulty setting (easy / normal / hard) sets the traps, the time and how many
// steps an order has. One mistake ends the game; the score is the rounds you got through.
import { camId, type CamEvent } from "../camEvents";
import { checkRound, decidedEarly, nextRound, type Round } from "./simon";
import type { Game, GameCtx } from "./host";
import { readHand, type Sign } from "../signs";
import { learnHand } from "../track/learn";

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
    const r0 = r;
    const trap = !r.simon;
    r = null;
    if (res === "pass") {
      n++;
      // The signs you made for Simon were confirmed: they teach the reader your hand.
      const h = ctx.live().hand;
      const sign = r0.acts.map((a) => a.id).find((id) => id.startsWith("sign:"))?.slice(5) as Sign | undefined;
      if (r0.simon && h && sign && ctx.live().sign === sign) learnHand(sign, null, readHand(h).f, "game");
      ctx.anim("happy", "happy");
      ctx.card({ line: trap ? "Ha, you didn't fall for it!" : "Nice!", timer: undefined, score: `Score ${n}` });
      ctx.say(trap ? "Good, Simon didn't say!" : ["Nice!", "Yes!", "Perfect!", "Got it!"][n % 4]);
      waitUntil = now + 1600;
      return;
    }
    over = true;
    ctx.anim("soreloser", "sorry");
    const why = trap ? "Simon didn't say! You're out." : "Too slow, or not quite. You're out!";
    ctx.card({ line: why, timer: undefined });
    ctx.end({ game: "simon", result: "done", score: n }, `${why} You made it through ${n} round${n === 1 ? "" : "s"}.`);
  };

  return {
    needs: { hands: true, mesh: true, pose },
    start() {
      const lvl = ctx.plus.simon;
      ctx.card({ big: "Simon says", line: `Difficulty: ${lvl}. Only do it when Simon says!` });
      ctx.say(`Simon says! Difficulty ${lvl}. Only do it when I say “Simon says”.`, true);
      waitUntil = performance.now() + 3500;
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
      // Part 4: a sign you're already holding counts too (a held sign fires its event only once), but only for a
      // real "Simon says": a trap is failed only by doing it after the order.
      const lv = ctx.live();
      if (r.simon && lv.sign && now - t0 > 600) {
        const id = `sign:${lv.sign}`;
        if (r.acts.some((a) => a.id === id) && done[done.length - 1] !== id) done.push(id);
      }
      const left = 1 - (now - t0) / r.ms;
      if (now - lastTimer > 250) {
        lastTimer = now;
        ctx.card({ timer: Math.max(0, left) });
      }
      if (left <= 0 || (now - t0 > 700 && decidedEarly(r, done))) judge(now);
    },
    onCam(e: CamEvent) {
      if (!r || performance.now() - t0 < 600) return;
      const id = camId(e);
      if (id.startsWith("blink") || id.startsWith("count") || id.startsWith("unsure")) return;
      if (done[done.length - 1] !== id) done.push(id);
    },
    stop() {
      over = true;
    },
  };
}
