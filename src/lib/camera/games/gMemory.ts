// Companion game Part 5: memory sequence. He plays a sequence on four pads (a color and a tone each; or four hand
// signs when that's picked and camera games are on); repeat it by clicking the pads, saying the colors ("red, blue")
// or showing the signs. One more step each round, a little faster each time. Two players take turns on their own
// sequences; the longest wins.
import { MemorySeq } from "./puzzles";
import { beep, opNum, PADS } from "./kit";
import { norm } from "./fuzzy";
import { tune } from "../../companion/tune";
import type { Sign } from "../signs";
import type { Game, GameCtx } from "./host";
import { learnConfirmed } from "./gameLearn";

const SIGNS: { sign: Sign; label: string }[] = [
  { sign: "fist", label: "fist" },
  { sign: "palm", label: "open hand" },
  { sign: "peace", label: "peace" },
  { sign: "thumbsUp", label: "thumbs up" },
];

export function memoryGame(ctx: GameCtx): Game {
  const signs = ctx.cam && tune("game.memory.kind") === "signs";
  const two = ctx.players === 2;
  const names = signs ? SIGNS.map((s) => s.label) : PADS.map((p) => p.name);
  let m = new MemorySeq(4, ctx.rnd);
  let phase: "intro" | "show" | "input" | "pause" | "done" = "intro";
  let step = 0;
  let nextAt = 0;
  let lastInput = 0;
  let lastSign: Sign | null = null;
  let player = 0;
  const best: [number, number] = [0, 0];
  const speed = () => 1.3 - 0.6 * ctx.strength();

  const pads = (lit = -1, off = true) =>
    ctx.card({ board: { kind: "pads", cols: 2, cells: signs ? SIGNS.map((s) => s.label) : PADS.map((p) => p.color), lit: lit >= 0 ? lit : undefined, off }, score: two ? `P1 ${best[0]} : ${best[1]} P2` : `Best ${best[0]}` });
  const showMs = () => m.showMs(m.seq.length, tune("game.memory.showMs") * speed(), tune("game.memory.floorMs"), tune("game.memory.stepMs"));

  const round = (now: number) => {
    m.grow();
    step = 0;
    phase = "show";
    nextAt = now + 700;
    ctx.anim("simonpoint", "pointing");
    ctx.card({ big: `Round ${m.seq.length}`, line: two ? `Player ${player + 1}: watch…` : "Watch…", timer: undefined });
    if (ctx.voice) ctx.say(m.seq.map((i) => names[i]).join(", "), true);
  };

  const fail = (now: number) => {
    const got = m.seq.length - 1;
    best[player] = Math.max(best[player], got);
    beep(140, 400, 0.12, "sawtooth");
    ctx.anim("soreloser", "sorry");
    ctx.card({ line: `Oops! The next one was ${names[m.seq[m.pos]]}.`, timer: undefined });
    if (two && player === 0) {
      ctx.say(`Player 1 got ${got}. Player 2, your turn!`, true);
      player = 1;
      m = new MemorySeq(4, ctx.rnd);
      phase = "pause";
      nextAt = now + 2500;
      return;
    }
    phase = "done";
    if (two) {
      const w = best[0] === best[1] ? 0 : best[0] > best[1] ? 1 : 2;
      return ctx.end({ game: "memory", result: "done", score: best[0], p2: best[1] }, `Player 1 ${best[0]}, player 2 ${best[1]}. ${w ? `Player ${w} wins!` : "A tie!"}`);
    }
    ctx.end({ game: "memory", result: "done", score: got, margin: Math.max(-1, Math.min(1, (got - 7) / 5)) }, `You repeated ${got} in a row!`);
  };

  const press = (i: number, bySign = false) => {
    if (phase !== "input" || i < 0 || i > 3) return;
    const now = performance.now();
    lastInput = now;
    if (!signs) beep(PADS[i].tone, 180);
    pads(i, false);
    const r = m.input(i);
    if (r === "fail") return fail(now);
    // A right sign in the sequence teaches the reader that sign (calibration limits fix 9).
    if (bySign) learnConfirmed(ctx.live(), { sign: SIGNS[i].sign });
    if (r === "round") {
      best[player] = Math.max(best[player], m.seq.length);
      ctx.anim("happy", "happy");
      ctx.card({ line: "Yes!" });
      phase = "pause";
      nextAt = now + 1100;
    }
  };

  return {
    needs: signs ? { hands: true } : {},
    hearAll: true,
    start() {
      ctx.card({ big: "Memory sequence", line: signs ? "Repeat my signs!" : "Repeat my colors: click the pads or say them." });
      ctx.say(signs ? "Memory! Repeat my hand signs." : "Memory! Watch the pads, then repeat them.", true);
      pads();
      phase = "pause";
      nextAt = performance.now() + 2600;
    },
    tick(now) {
      if (phase === "pause" && now >= nextAt) return round(now);
      if (phase === "show" && now >= nextAt) {
        if (step >= m.seq.length) {
          phase = "input";
          lastInput = now;
          m.pos = 0;
          pads(-1, false);
          ctx.card({ line: "Your turn!", timer: 1 });
          if (ctx.voice) ctx.listen("Your turn!");
          return;
        }
        const i = m.seq[step];
        const ms = showMs();
        pads(i);
        if (!signs) beep(PADS[i].tone, ms * 0.8);
        else ctx.card({ line: `Show: ${SIGNS[i].label}` });
        window.setTimeout(() => phase === "show" && pads(), ms);
        step++;
        nextAt = now + ms + 200;
        return;
      }
      if (phase === "input") {
        const left = 1 - (now - lastInput) / 6000;
        ctx.card({ timer: Math.max(0, left) });
        if (left <= 0) return fail(now);
        if (signs) {
          const sg = ctx.live().sign;
          if (sg && sg !== lastSign && now - lastInput > 350) {
            const idx = SIGNS.findIndex((s) => s.sign === sg);
            if (idx >= 0) press(idx, true);
          }
          lastSign = sg;
        }
      }
    },
    onCam() {},
    onSaid(text) {
      if (phase !== "input") return false;
      const words = norm(text).split(" ");
      const seq = words.map((w) => names.findIndex((n) => n.split(" ")[0] === w)).filter((i) => i >= 0);
      for (const i of seq) if (phase === "input") press(i);
      return seq.length > 0;
    },
    async command(op) {
      const i = opNum(op, "cell");
      if (i !== null) press(i);
      return "";
    },
    stop() {
      phase = "done";
    },
  };
}
