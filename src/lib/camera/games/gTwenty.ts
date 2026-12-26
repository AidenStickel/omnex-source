// Companion game Part 5: 20 questions, both ways. "twenty:him": he thinks of something and you ask yes/no questions
// (answered from his table; the home AI may answer one his table doesn't cover). "twenty:you": you think of
// something and he asks, then guesses; when he loses he asks what it was and remembers it for next time (this PC).
import { BotAsks, BotThinks, parseYesNo, THINGS, type AskStep, type Thing } from "./twenty";
import { norm } from "./fuzzy";
import { askAi, opNum, p5 } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

const LEARNED = "omnex.games.twentyLearned";
const learned = (): Thing[] => {
  try {
    const a = JSON.parse(localStorage.getItem(LEARNED) ?? "[]");
    return Array.isArray(a) ? a.filter((t) => t && typeof t.name === "string" && Array.isArray(t.yes)) : [];
  } catch {
    return [];
  }
};
const GIVE_UP = /\b(give up|i give up|tell me|what is it|reveal)\b/;

export function twentyGame(ctx: GameCtx): Game {
  const max = tune("game.twenty.max");
  const mode = ctx.arg === "you" || ctx.arg === "him" ? ctx.arg : tune("game.twenty.who");
  return mode === "you" ? heAsks(ctx, max) : heThinks(ctx, max);
}

function heThinks(ctx: GameCtx, max: number): Game {
  const pool = [...THINGS, ...learned()];
  const thing = pool[Math.floor(ctx.rnd() * pool.length) % pool.length];
  const g = new BotThinks(thing, max);
  let over = false;
  const left = () => `${max - g.asked} left`;
  const done = (won: boolean, line: string) => {
    over = true;
    ctx.anim(won ? "windance" : "victory", won ? "excited" : "happy");
    ctx.card({ big: thing.name, line, input: undefined, score: left() });
    ctx.end({ game: "twenty", result: won ? "win" : "lose", score: won ? max - g.asked + 1 : 0, margin: won ? (max - g.asked) / max : -1 }, line);
  };
  const say = (line: string) => {
    ctx.card({ line, score: left() });
    ctx.say(line, true);
    ctx.listen(line);
  };
  const ask = async (text: string) => {
    if (over) return false;
    if (GIVE_UP.test(norm(text))) return done(false, `It was ${/^[aeiou]/.test(thing.name) ? "an" : "a"} ${thing.name}! ${p5.iWin()}`), true;
    const s = g.ask(text);
    if (s.kind === "answer") say(`${s.answer === "yes" ? "Yes." : "No."} ${max - g.asked} questions left.`);
    else if (s.kind === "wrong") (ctx.anim("shakeno", "sorry"), say(`No, it's not that. ${max - g.asked} left.`));
    else if (s.kind === "right") done(true, `Yes! It's ${/^[aeiou]/.test(thing.name) ? "an" : "a"} ${thing.name}! ${p5.youWin()}`);
    else if (s.kind === "over") done(false, `Out of questions! It was ${/^[aeiou]/.test(thing.name) ? "an" : "a"} ${thing.name}.`);
    else {
      const v = await askAi("You play 20 questions. Reply with only yes, no or unsure.", `The secret thing is: ${thing.name}. Question: ${JSON.stringify(text.slice(0, 160))}`);
      if (over) return true;
      const a = (v ?? "").trim().toLowerCase();
      if (/^(yes|no)\b/.test(a)) {
        g.asked++;
        say(`${a.startsWith("yes") ? "Yes." : "No."} ${max - g.asked} left.`);
        if (g.asked >= max) done(false, `Out of questions! It was a ${thing.name}.`);
      } else say("I'm not sure about that one. Try another yes or no question.");
    }
    return true;
  };
  return {
    needs: {},
    hearAll: true,
    start() {
      ctx.anim("thinking", "thinking");
      const line = `I'm thinking of something. Ask me up to ${max} yes or no questions, then guess!`;
      ctx.card({ big: "20 questions", line, score: left(), input: "Ask a yes/no question or guess" });
      ctx.say(line, true);
      ctx.listen(line);
    },
    tick() {},
    onCam() {},
    onSaid(text) {
      if (over) return false;
      void ask(text);
      return true;
    },
    stop() {
      over = true;
    },
  };
}

function heAsks(ctx: GameCtx, max: number): Game {
  const known = learned();
  const b = new BotAsks([...known, ...THINGS.filter((t) => !known.some((k) => k.name === t.name))], max);
  let step: AskStep | null = null;
  let phase: "intro" | "play" | "name" | "done" = "intro";
  let waitUntil = 0;
  const BTN = ["Yes", "No", "Maybe"];

  const show = (s: AskStep) => {
    step = s;
    if (s.kind === "lost") {
      phase = "name";
      ctx.anim("soreloser", "sorry");
      const line = "You win! What were you thinking of?";
      ctx.card({ big: "You win!", line, choices: undefined, input: "What was it?" });
      ctx.say(line, true);
      ctx.listen(line);
      return;
    }
    const line = s.kind === "ask" ? s.text : `Is it ${/^[aeiou]/.test(s.name) ? "an" : "a"} ${s.name}?`;
    ctx.anim(s.kind === "guess" ? "guessing" : "thinking", "thinking");
    ctx.card({ big: s.kind === "guess" ? "My guess" : `Question ${b.asked + 1}`, line, choices: BTN, score: `${max - b.asked} left`, input: undefined });
    ctx.say(line, true);
    ctx.listen(line);
  };

  const reply = (text: string) => {
    if (phase === "name") {
      const name = norm(text).replace(/^(?:it was |i was thinking of |a |an |the )+/, "").trim();
      if (!name) return false;
      const all = [...learned().filter((t) => t.name !== name), b.learn(name)];
      try {
        localStorage.setItem(LEARNED, JSON.stringify(all.slice(-200)));
      } catch {
        // private mode
      }
      phase = "done";
      ctx.card({ line: `A ${name}! I'll remember that.`, input: undefined });
      ctx.end({ game: "twenty", result: "win", score: 1, margin: 1 }, `A ${name}! Good one. I'll remember that for next time.`);
      return true;
    }
    if (phase !== "play" || !step) return false;
    const a = parseYesNo(text);
    if (!a) return false;
    if (step.kind === "guess") {
      if (a === "yes") {
        phase = "done";
        ctx.anim("victory", "excited");
        ctx.card({ choices: undefined, line: `Got it in ${b.asked + 1}!` });
        return ctx.end({ game: "twenty", result: "lose", score: 0, margin: -1 }, `Yes! I got it in ${b.asked + 1} questions.`), true;
      }
      show(b.wrongGuess());
      return true;
    }
    show(b.answer(a));
    return true;
  };

  return {
    needs: {},
    hearAll: true,
    start() {
      const line = "Think of something: an animal, a food, a thing or a place. I'll guess it in 20 questions!";
      ctx.card({ big: "20 questions", line, choices: undefined });
      ctx.say(line, true);
      waitUntil = performance.now() + 5000;
    },
    tick(now) {
      if (phase === "intro" && now >= waitUntil) {
        phase = "play";
        show(b.next());
      }
    },
    onCam() {},
    onSaid: (text) => reply(text),
    async command(op) {
      const i = opNum(op, "pick");
      if (i !== null && BTN[i]) reply(BTN[i]);
      return "";
    },
    stop() {
      phase = "done";
    },
  };
}
