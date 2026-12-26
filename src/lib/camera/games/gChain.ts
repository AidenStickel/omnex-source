// Companion game Part 5: word chain. Each word starts with the last letter of the one before, no repeats. Against
// him (he answers from his word list, ending on tough letters when he's strong, and sometimes runs dry when he's
// easy), or two players taking turns while he referees. Run out of time and you lose; he runs out of words, you win.
import { WORDS } from "./bank/words";
import { WordChain } from "./words";
import { askAi, p5 } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

export function chainGame(ctx: GameCtx): Game {
  const two = ctx.players === 2;
  const limit = tune("game.chain.secs") * 1000;
  const chain = new WordChain(WORDS, tune("game.chain.strict"));
  let turn = 0;
  let t0 = 0;
  let len = 0;
  let phase: "wait" | "you" | "him" | "check" | "done" = "wait";
  let waitUntil = 0;

  const need = () => chain.need().toUpperCase();
  const yourTurn = (now: number, said = "") => {
    phase = "you";
    t0 = now;
    const who = two ? `Player ${turn + 1}, ` : "";
    const line = chain.last ? `${who}a word starting with ${need()}.` : `${who}say any word to start.`;
    ctx.card({ big: chain.last ? `…${need()}` : "Any word", line: said ? `${said} → ${line}` : line, score: `Chain ${len}`, timer: 1, input: "Your word" });
    ctx.say(said ? `${said}. ${line}` : line, !!said || ctx.voice);
    ctx.listen(line);
  };

  const end = (youWon: boolean, why: string) => {
    phase = "done";
    ctx.card({ input: undefined, timer: undefined });
    if (two) return ctx.end({ game: "chain", result: "done", score: len, who: `Player ${youWon ? turn + 1 : 2 - turn}` }, `${why} Player ${youWon ? turn + 1 : 2 - turn} wins with a chain of ${len}!`);
    ctx.anim(youWon ? "trophy" : "victory", youWon ? "excited" : "happy");
    ctx.end({ game: "chain", result: youWon ? "win" : "lose", score: len, margin: youWon ? 1 : -1 }, `${why} ${youWon ? p5.youWin() : p5.iWin()} The chain was ${len} words long.`);
  };

  const hisTurn = (now: number) => {
    phase = "him";
    waitUntil = now + tune("game.board.botDelayMs");
  };

  const play = async (raw: string) => {
    if (phase !== "you") return false;
    let r = chain.play(raw);
    if (!r.ok && r.why === "unknown") {
      phase = "check";
      const v = await askAi("You check words for a word game. Reply with only yes or no.", `Is ${JSON.stringify(raw.slice(0, 40))} a real English word?`);
      phase = "you";
      if (/^\s*yes\b/i.test(v ?? "")) r = forcePlay(raw);
    }
    if (!r.ok) {
      const why = r.why === "used" ? "That word was used already." : r.why === "letter" ? `It has to start with ${need()}.` : r.why === "short" ? "Words need three letters or more." : "I don't know that word.";
      ctx.anim("shakeno", "sorry");
      ctx.card({ line: why });
      ctx.say(why);
      return true;
    }
    len++;
    ctx.anim("nodyes", "happy");
    if (two) {
      turn = 1 - turn;
      yourTurn(performance.now(), raw);
    } else hisTurn(performance.now());
    return true;
  };

  // A word the home AI confirmed (strict mode, not in his list) goes in as if he knew it.
  const forcePlay = (raw: string) => {
    const w = raw.toLowerCase().replace(/[^a-z]/g, "");
    if (chain.used.has(w) || (chain.last && w[0] !== chain.need())) return { ok: false as const, why: "used" as const };
    chain.used.add(w);
    chain.last = w;
    return { ok: true as const };
  };

  return {
    needs: {},
    hearAll: true,
    start() {
      ctx.card({ big: "Word chain", line: "Each word starts with the last letter of the one before. No repeats!" });
      ctx.say(two ? "Word chain, two players! Each word starts with the last letter of the one before." : "Word chain! Each word starts with the last letter of mine. No repeats!", true);
      waitUntil = performance.now() + 2600;
    },
    tick(now) {
      if (phase === "wait" && now >= waitUntil) return yourTurn(now);
      if (phase === "him" && now >= waitUntil) {
        const s = ctx.strength();
        const tired = len >= 8 && ctx.rnd() < (1 - s) * 0.08;
        const w = tired ? null : chain.botMove(ctx.rnd, s);
        if (!w) return end(true, `I can't think of a word with ${need()}!`);
        len++;
        ctx.anim("thinking", "thinking");
        return yourTurn(now, w);
      }
      if (phase !== "you") return;
      const left = 1 - (now - t0) / limit;
      ctx.card({ timer: Math.max(0, left) });
      if (left <= 0) end(false, "Time's up!");
    },
    onCam() {},
    onSaid(text) {
      if (phase !== "you") return false;
      void play(text.trim().split(/\s+/).pop() ?? "");
      return true;
    },
    stop() {
      phase = "done";
    },
  };
}
