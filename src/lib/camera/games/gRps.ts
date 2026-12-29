// Camera game: rock paper scissors, best of five. He counts down ("Rock… paper… scissors… shoot!"), reads your hand
// right after "shoot", shows his throw on his screen, and dances or sulks. The brain is a setting (fair / smart /
// cheeky). With two players in view he referees and keeps score. Part 4: the throw is read on every vision frame
// from "shoot" (track/learn's hand reader), and counts once your hand settles on it (ThrowReader in rps.ts: a
// pumping fist isn't a rock); a throw you confirm by playing teaches the reader your hand.
import { playerOf, readHand, rpsOf, type Rps, type Sign } from "../signs";
import { COUNTDOWN, judge, matchOver, pickMove, referee, SHOOT_AT, ThrowReader } from "./rps";
import { palmOf, type Hand } from "../track/handTrack";
import { learnHand } from "../track/learn";
import { tune } from "../../companion/tune";
import type { Live } from "../loop";
import type { Game, GameCtx } from "./host";

const SIGN_OF: Record<Rps, Sign> = { rock: "fist", paper: "palm", scissors: "peace" };

const WORD: Record<Rps, string> = { rock: "Rock", paper: "Paper", scissors: "Scissors" };

export function rpsGame(ctx: GameCtx): Game {
  const two = ctx.players === 2;
  const p = () => ({ stillMs: tune("track.rps.stillMs"), need: tune("track.rps.need") });
  const readers: [ThrowReader, ThrowReader] = [new ThrowReader(p()), new ThrowReader(p())];
  const lastPalm: ({ x: number; y: number; size: number; t: number } | null)[] = [null, null];
  /** The shape numbers of each player's throw (they teach the reader once the round is played). */
  const shape: (number[] | null)[] = [null, null];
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
    readers.forEach((r) => r.reset());
    shape[0] = shape[1] = null;
    ctx.anim("countdown", "thinking");
    ctx.say("Rock, paper, scissors, shoot!");
  };

  /** One vision frame after "shoot": each player's hand into their reader. */
  const read = (l: Live, now: number) => {
    const hands = (l.hands ?? []) as Hand[];
    for (let slot = 0; slot < 2; slot++) {
      if (thrown[slot]) continue;
      const h = two ? hands.find((x) => playerOf(x) === slot + 1) ?? null : slot === 0 ? hands[0] ?? null : null;
      if (!h) continue;
      const rd = readHand(h);
      const pc = palmOf(h);
      const lp = lastPalm[slot];
      const speed = lp && now > lp.t ? Math.hypot(pc.x - lp.x, pc.y - lp.y) / pc.size / ((now - lp.t) / 1000) : 0;
      lastPalm[slot] = { ...pc, t: now };
      const r = rpsOf(rd.sign as Sign);
      readers[slot].push(now, r, rd.conf, speed);
      if (r) shape[slot] = rd.f;
      const e = now - t0 >= SHOOT_AT + 120 ? readers[slot].early(now) : null;
      if (e) thrown[slot] = e;
    }
  };

  const settle = (now: number) => {
    t0 = -1;
    waitUntil = now + 2600;
    if (two) {
      const [a, b] = thrown;
      if (!a || !b) return miss(now);
      const w = referee(a, b);
      if (w === 1) p1++;
      if (w === 2) p2++;
      ctx.anim(w ? "windance" : "tiegame", w ? "excited" : "surprised");
      ctx.card({ big: `${WORD[a]} vs ${WORD[b]}`, line: w ? `Player ${w} scores!` : "A tie!", score: score() });
      ctx.say(w ? `${WORD[a]} versus ${WORD[b]}. Player ${w} scores!` : `Both ${WORD[a].toLowerCase()}. Tie!`);
      const over = matchOver(p1, p2);
      if (over) end({ game: "rps", result: "done" }, `Player ${over === "me" ? 1 : 2} wins the match, ${Math.max(p1, p2)} to ${Math.min(p1, p2)}!`);
      return;
    }
    const you = thrown[0];
    if (!you) return miss(now);
    // You played it: that hand shape was your throw.
    if (shape[0]) learnHand(SIGN_OF[you], you === "rock" ? 0 : you === "paper" ? 5 : 2, shape[0], "game");
    misses = 0;
    const pick = pickMove(ctx.plus.rpsBrain, history, ctx.rnd, you);
    history.push(you);
    const r = judge(you, pick.move);
    if (r === "win") me++;
    if (r === "lose") him++;
    ctx.anim(`rps_${pick.move}`, "happy");
    window.setTimeout(() => ctx.anim(r === "lose" ? "windance" : r === "win" ? "soreloser" : "tiegame", r === "lose" ? "excited" : r === "win" ? "sorry" : "surprised"), 900);
    const peek = pick.peeked ? " Okay, I peeked. Sorry!" : "";
    const line = r === "win" ? `${WORD[you]} beats ${pick.move}. You got me!` : r === "lose" ? `${WORD[pick.move]} beats ${you}. Point for me!` : `We both picked ${you}!`;
    ctx.card({ big: `${WORD[you]} vs ${WORD[pick.move]}`, line: line + peek, score: score() });
    ctx.say(line + peek, true);
    const over = matchOver(me, him);
    if (over) end({ game: "rps", result: over === "me" ? "win" : "lose", me, him }, over === "me" ? `You win the match, ${me} to ${him}! Rematch?` : `I win the match, ${him} to ${me}!`);
  };

  const miss = (now: number) => {
    misses++;
    waitUntil = now + 1800;
    ctx.card({ big: "?", line: two ? "I need both hands on shoot." : "I didn't see your hand. Again!" });
    if (misses >= 3) end(null, "I can't see your hands well. Try more light, or hold your hand up higher.");
  };

  return {
    needs: { hands: true },
    start() {
      ctx.card({ big: "Ready?", line: two ? "Player 1 on the right, player 2 on the left. First to 3." : "Best of five. Show your hand on “shoot”.", score: score(), hint: "Fist = rock · open hand = paper · V = scissors" });
      ctx.say(two ? "Two players! I'll referee. First to three wins." : "Rock paper scissors! First to three wins.");
      waitUntil = performance.now() + 2500;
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
      let w = 0;
      COUNTDOWN.forEach((c, i) => el >= c.at && (w = i));
      if (w !== word) {
        word = w;
        ctx.card({ big: COUNTDOWN[w].word, line: "", timer: undefined });
      }
      if (el >= SHOOT_AT + tune("track.rps.windowMs")) {
        for (let k = 0; k < 2; k++) thrown[k] ??= readers[k].final();
        settle(now);
      } else if (el >= SHOOT_AT + 120 && thrown[0] && (!two || thrown[1])) settle(now);
    },
    frame(l: Live, now: number) {
      if (done || t0 < 0) return;
      if (now - t0 >= SHOOT_AT - 100) read(l, now);
    },
    onCam() {},
    stop() {},
  };
}
