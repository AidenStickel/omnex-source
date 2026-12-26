// Camera game: rock paper scissors, best of five. He counts down ("Rock… paper… scissors… shoot!"), reads your hand
// right after "shoot", shows his throw on his screen, and dances or sulks. The brain is a setting (fair / smart /
// cheeky). With two players in view he referees and keeps score.
import { playerOf, rpsOf, SignTracker, type Rps } from "../signs";
import { countdown, judge, matchOver, pickMove, readMs, referee, shootAt } from "./rps";
import type { Game, GameCtx } from "./host";
import { tune } from "../../companion/tune.ts";
import { gl, numWord } from "./lines.ts";

const WORD: Record<Rps, string> = { rock: "Rock", paper: "Paper", scissors: "Scissors" };

export function rpsGame(ctx: GameCtx): Game {
  const two = ctx.players === 2;
  const trackers: [SignTracker, SignTracker] = [new SignTracker(tune("game.rps.holdMs")), new SignTracker(tune("game.rps.holdMs"))];
  const history: Rps[] = [];
  let me = 0;
  let him = 0;
  let p1 = 0;
  let p2 = 0;
  let t0 = -1;
  let word = -1;
  let misses = 0;
  let waitUntil = 0;
  let done = false;
  const end: GameCtx["end"] = (o, line) => {
    done = true;
    ctx.end(o, line);
  };
  const thrown: [Rps | null, Rps | null] = [null, null];
  const score = () => (two ? `P1 ${p1} : ${p2} P2` : `You ${me} : ${him} Bot`);

  const round = (now: number) => {
    t0 = now;
    word = -1;
    thrown[0] = thrown[1] = null;
    ctx.anim("countdown", "thinking");
    ctx.say(gl("game.rps.shoot"));
  };

  const read = (now: number) => {
    const hands = ctx.live().hands ?? [];
    for (let slot = 0; slot < 2; slot++) {
      const h = two ? hands.find((x) => playerOf(x) === slot + 1) ?? null : slot === 0 ? hands[0] ?? null : null;
      trackers[slot].holdMs = tune("game.rps.holdMs");
      trackers[slot].update(h, now);
      const s = trackers[slot].majority(now, tune("game.rps.holdMs"));
      const r = s ? rpsOf(s) : null;
      if (r && !thrown[slot]) thrown[slot] = r;
    }
  };

  const settle = (now: number) => {
    t0 = -1;
    waitUntil = now + tune("game.rps.nextMs");
    if (two) {
      const [a, b] = thrown;
      if (!a || !b) return miss(now);
      const w = referee(a, b);
      if (w === 1) p1++;
      if (w === 2) p2++;
      ctx.anim(w ? "windance" : "tiegame", w ? "excited" : "surprised");
      ctx.card({ big: `${WORD[a]} vs ${WORD[b]}`, line: w ? gl("game.rps.p2ScoreCard", { p: w }) : gl("game.rps.p2TieCard"), score: score() });
      ctx.say(w ? gl("game.rps.p2Score", { a: WORD[a], b: WORD[b], p: w }) : gl("game.rps.p2Tie", { throw: a }));
      const over = matchOver(p1, p2);
      if (over) end({ game: "rps", result: "done" }, gl("game.rps.p2Match", { p: over === "me" ? 1 : 2, hi: Math.max(p1, p2), lo: Math.min(p1, p2) }));
      return;
    }
    const you = thrown[0];
    if (!you) return miss(now);
    misses = 0;
    const pick = pickMove(ctx.plus.rpsBrain, history, ctx.rnd, you);
    history.push(you);
    const r = judge(you, pick.move);
    if (r === "win") me++;
    if (r === "lose") him++;
    ctx.anim(`rps_${pick.move}`, "happy");
    window.setTimeout(() => ctx.anim(r === "lose" ? "windance" : r === "win" ? "soreloser" : "tiegame", r === "lose" ? "excited" : r === "win" ? "sorry" : "surprised"), tune("game.rps.reactMs"));
    const peek = pick.peeked ? " " + gl("game.rps.peeked") : "";
    const v = { yours: you, his: pick.move };
    const line = gl(r === "win" ? "game.rps.youWin" : r === "lose" ? "game.rps.youLose" : "game.rps.tie", v);
    ctx.card({ big: `${WORD[you]} vs ${WORD[pick.move]}`, line: line + peek, score: score() });
    ctx.say(line + peek, true);
    const over = matchOver(me, him);
    if (over) end({ game: "rps", result: over === "me" ? "win" : "lose", me, him }, gl(over === "me" ? "game.rps.matchWin" : "game.rps.matchLose", { me, him }));
  };

  const miss = (now: number) => {
    misses++;
    waitUntil = now + tune("game.rps.missMs");
    ctx.card({ big: "?", line: gl(two ? "game.rps.miss2" : "game.rps.miss") });
    if (misses >= tune("game.rps.maxMisses")) end(null, gl("game.rps.giveUp"));
  };

  return {
    needs: { hands: true },
    start() {
      const n = tune("game.rps.winTo");
      const v = { n, nWord: numWord(n), best: numWord(2 * n - 1) };
      ctx.card({ big: "Ready?", line: gl(two ? "game.rps.introCard2" : "game.rps.introCard", v), score: score(), hint: gl("game.rps.hint") });
      ctx.say(gl(two ? "game.rps.intro2" : "game.rps.intro", v));
      waitUntil = performance.now() + tune("game.rps.startMs");
    },
    tick(now) {
      if (done) return;
      if (t0 < 0) {
        if (waitUntil && now >= waitUntil) {
          waitUntil = 0;
          round(now);
        }
        return;
      }
      const el = now - t0;
      const cd = countdown();
      const shoot = shootAt();
      let w = 0;
      cd.forEach((c, i) => el >= c.at && (w = i));
      if (w !== word) {
        word = w;
        ctx.card({ big: cd[w].word, line: "", timer: undefined });
      }
      if (el >= shoot - tune("game.rps.earlyReadMs")) read(now);
      if (el >= shoot + readMs() || (el >= shoot + tune("game.rps.settleMs") && thrown[0] && (!two || thrown[1]))) settle(now);
    },
    onCam() {},
    stop() {},
  };
}
