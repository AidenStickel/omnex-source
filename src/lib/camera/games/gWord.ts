// Companion games Part 5: hangman and riddles. Hangman: he thinks of a word (longer when he's stronger); say a
// letter ("E", "echo", "is there a T"), click a key, or guess the whole word. Riddles: five classic riddles; a hint
// after the first miss, "I give up" tells you; the home AI may accept an answer the fuzzy check didn't.
import { WORDS } from "./bank/words";
import { RIDDLES, type Riddle } from "./bank/riddles";
import { Hangman, letterFrom, pickWord, RiddleRound } from "./words";
import { levelFor, shuffle } from "./trivia";
import { norm } from "./fuzzy";
import { askAi, p5 } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

export const wordGame = (ctx: GameCtx): Game => (ctx.id === "riddle" ? riddles(ctx) : hangman(ctx));

function hangman(ctx: GameCtx): Game {
  const word = pickWord(WORDS, levelFor("adaptive", ctx.strength()), ctx.rnd);
  const h = new Hangman(word, tune("game.hangman.lives"));
  let over = false;
  const show = (line?: string) => {
    const misses = [...h.guessed].filter((c) => !word.includes(c));
    ctx.card({ big: h.masked(), line, keys: [...h.guessed].join(""), score: `${h.maxWrong - h.wrong} lives`, hint: misses.length ? `Not in it: ${misses.join(" ").toUpperCase()}` : undefined, timer: 1 - h.wrong / h.maxWrong, input: "A letter or the word" });
  };
  const guess = (raw: string): boolean => {
    if (over) return false;
    const letter = letterFrom(raw);
    const w = norm(raw).replace(/ /g, "");
    const g = letter ?? (w.length >= 3 && /^[a-z]+$/.test(w) ? w : null);
    if (!g) return false;
    const r = h.guess(g);
    const L = g.toUpperCase();
    if (r === "repeat") return ctx.say(`You tried ${L} already.`), true;
    if (r === "hit") (ctx.anim("nodyes", "happy"), show(`Yes, there's ${/^[AEFHILMNORSX]/.test(L) ? "an" : "a"} ${L}!`), ctx.say(`Yes! ${L}.`));
    else if (r === "miss") (ctx.anim("shakeno", "sorry"), show(g.length > 1 ? `Not ${g}.` : `No ${L}.`), ctx.say(g.length > 1 ? `No, not ${g}.` : `No ${L}.`));
    if (r === "win" || r === "lose") {
      over = true;
      show(r === "win" ? `You got it: ${word}!` : `The word was ${word}.`);
      ctx.anim(r === "win" ? "windance" : "victory", r === "win" ? "excited" : "happy");
      const lives = h.maxWrong - h.wrong;
      ctx.end({ game: "hangman", result: r, score: r === "win" ? lives + 1 : 0, margin: r === "win" ? lives / h.maxWrong : -1 }, r === "win" ? `${p5.youWin()} The word was ${word}.` : `${p5.iWin()} The word was ${word}.`);
      return true;
    }
    if (ctx.voice) ctx.say(h.masked().replace(/_/g, "blank"));
    ctx.listen(`No ${L}.`);
    return true;
  };
  return {
    needs: {},
    hearAll: true,
    start() {
      show(`${word.length} letters. Guess a letter!`);
      ctx.anim("thinking", "thinking");
      const line = `I'm thinking of a word with ${word.length} letters. Guess a letter!`;
      ctx.say(line, true);
      ctx.listen(line);
    },
    tick() {},
    onCam() {},
    onSaid: guess,
    async command(op) {
      if (op.startsWith("key:")) guess(op.slice(4));
      return "";
    },
    stop() {
      over = true;
    },
  };
}

const SEEN = "omnex.games.riddleSeen";

function riddles(ctx: GameCtx): Game {
  const count = tune("game.riddle.count");
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
  } catch {
    seen = [];
  }
  const fresh = RIDDLES.filter((r) => !seen.includes(r.q));
  const list: Riddle[] = shuffle(fresh.length >= count ? fresh : RIDDLES, ctx.rnd).slice(0, count);
  try {
    localStorage.setItem(SEEN, JSON.stringify([...seen, ...list.map((r) => r.q)].slice(-RIDDLES.length + count)));
  } catch {
    // private mode
  }
  let i = -1;
  let round: RiddleRound | null = null;
  let solved = 0;
  let phase: "pause" | "ask" | "check" | "done" = "pause";
  let waitUntil = 0;

  const next = () => {
    i++;
    if (i >= list.length) {
      phase = "done";
      ctx.card({ input: undefined, hint: undefined });
      return ctx.end({ game: "riddle", result: solved * 2 >= list.length ? "win" : "done", score: solved, margin: solved / list.length - 0.5 }, `You solved ${solved} of ${list.length} riddles!`);
    }
    round = new RiddleRound(list[i], tune("game.riddle.tries"));
    phase = "ask";
    ctx.anim("guessing", "thinking");
    ctx.card({ big: `Riddle ${i + 1} of ${list.length}`, line: list[i].q, hint: undefined, score: `${solved} solved`, input: "Your answer, or “hint”" });
    ctx.say(list[i].q, true);
    ctx.listen(list[i].q);
  };
  const after = (line: string, ok: boolean) => {
    if (ok) solved++;
    ctx.anim(ok ? "happy" : "shrug", ok ? "happy" : "sorry");
    ctx.card({ line: `${list[i].q} → ${list[i].a.split("/")[0]}`, score: `${solved} solved` });
    ctx.say(line, true);
    phase = "pause";
    waitUntil = performance.now() + 2600;
  };
  const answer = async (said: string) => {
    if (phase !== "ask" || !round) return false;
    const r0 = round;
    let res = round.answer(said);
    if (res.result === "wrong" || (res.result === "reveal" && !/give up|tell me|reveal|know|idea|pass|skip|answer|what is it/i.test(said))) {
      phase = "check";
      const v = await askAi("You check riddle answers. Reply with only yes or no.", `Riddle: ${r0.r.q}\nExpected answer: ${r0.r.a.split("/").join(" or ")}\nPlayer said: ${JSON.stringify(said.slice(0, 120))}\nIs the player's answer right?`);
      if (round !== r0 || phase !== "check") return true;
      phase = "ask";
      if (/^\s*yes\b/i.test(v ?? "")) res = { result: "right" };
    }
    if (res.result === "right") after(p5.right(), true);
    else if (res.result === "reveal") after(`The answer is ${res.answer}.`, false);
    else if (res.result === "hint") (ctx.card({ hint: res.hint }), ctx.say(`Hint: ${res.hint}`, true), ctx.listen(res.hint));
    else {
      ctx.anim("shakeno", "sorry");
      const line = res.hint ? `Not quite. Here's a hint: ${res.hint}` : "Not quite, try again.";
      if (res.hint) ctx.card({ hint: res.hint });
      ctx.say(line, true);
      ctx.listen(line);
    }
    return true;
  };
  return {
    needs: {},
    hearAll: true,
    start() {
      ctx.card({ big: "Riddles", line: `${list.length} riddles. Say “hint” for a clue, or “I give up”.` });
      ctx.say("Riddle time! Say hint for a clue, or I give up.", true);
      waitUntil = performance.now() + 2500;
    },
    tick(now) {
      if (phase === "pause" && now >= waitUntil) next();
    },
    onCam() {},
    onSaid(text) {
      if (phase !== "ask") return false;
      void answer(text);
      return true;
    },
    stop() {
      phase = "done";
    },
  };
}
