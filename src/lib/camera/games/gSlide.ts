// Companion game Part 5: the sliding puzzle. Put the tiles back in order: click a tile next to the gap, use the
// arrow keys in the full game window, or say "up", "left", "tile 5". Always solvable (shuffled by legal slides);
// stronger settings shuffle more. Fewer moves is better on the leaderboard.
import { slideDir, slideMove, slideShuffle, slideSolved } from "./puzzles";
import { norm, numberIn } from "./fuzzy";
import { opNum } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

export function slideGame(ctx: GameCtx): Game {
  const n = tune("game.slide.size");
  let tiles = slideShuffle(n, ctx.rnd, Math.round(tune("game.slide.moves") * (0.5 + ctx.strength())));
  let moves = 0;
  let over = false;
  let t0 = 0;

  const show = (line?: string) => ctx.card({ board: { kind: "slide", cols: n, cells: tiles.map((x) => (x ? String(x) : "")) }, score: `${moves} moves`, line });
  const apply = (next: number[] | null) => {
    if (over || !next) return false;
    tiles = next;
    moves++;
    if (slideSolved(tiles)) {
      over = true;
      show("Solved!");
      ctx.anim("trophy", "excited");
      const secs = Math.round((performance.now() - t0) / 1000);
      ctx.end({ game: "slide", result: "win", score: moves, lowerBetter: true, margin: 1 - Math.min(1, moves / (n * n * 12)) }, `Solved in ${moves} moves and ${secs} seconds!`);
    } else show();
    return true;
  };
  const dir = (d: string) => (["up", "down", "left", "right"].includes(d) ? apply(slideDir(tiles, n, d as "up")) : false);

  return {
    needs: {},
    hearAll: true,
    start() {
      t0 = performance.now();
      show(ctx.voice ? "Say up, down, left or right, or a tile number." : "Click a tile next to the gap, or use the arrow keys.");
      ctx.say("Sliding puzzle! Put the numbers back in order.", true);
      if (ctx.voice) ctx.say(`The rows are: ${Array.from({ length: n }, (_, r) => tiles.slice(r * n, r * n + n).map((x) => x || "gap").join(" ")).join(", then ")}.`);
    },
    tick() {},
    onCam() {},
    onSaid(text) {
      const t = norm(text);
      if (/\b(give up|i quit)\b/.test(t)) {
        over = true;
        ctx.end({ game: "slide", result: "done", margin: -1 }, "Next time! It's a tricky one.");
        return true;
      }
      const d = /\b(up|down|left|right)\b/.exec(t)?.[1];
      if (d) return dir(d);
      const k = numberIn(t);
      if (k !== null && k > 0) return apply(slideMove(tiles, n, tiles.indexOf(k)));
      return false;
    },
    async command(op) {
      const i = opNum(op, "cell");
      if (i !== null) apply(slideMove(tiles, n, i));
      else if (op.startsWith("dir:")) dir(op.slice(4));
      return "";
    },
    stop() {
      over = true;
    },
  };
}
