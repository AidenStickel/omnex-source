// Camera games: copy me / mirror dance (he shows six moves for you to copy, then you lead and he mirrors you for 20
// seconds) and guess my face (charades, both ways: you act and he guesses, then he acts and you guess by saying it
// or making the same face; three turns each).
import { camId, type CamEvent } from "../camEvents";
import { COPY_MOVES, FACES, guessFrom, guessMatches, MIRROR } from "./mini";
import type { Expr } from "../face";
import type { Game, GameCtx } from "./host";
import { learnConfirmed } from "./gameLearn";
import { gameVoice } from "../gameFlags";

export function copyGame(ctx: GameCtx): Game {
  return ctx.id === "charades" ? charades(ctx) : copy(ctx);
}

function copy(ctx: GameCtx): Game {
  const pose = ctx.plus.poseRun !== "off";
  const pool = COPY_MOVES.filter((m) => pose || !m.id.startsWith("pose:"));
  let i = -1;
  let want: (typeof COPY_MOVES)[number] | null = null;
  let t0 = 0;
  let got = 0;
  let phase: "copy" | "mirror" | "done" = "copy";
  let mirrorAt = 0;
  let waitUntil = 0;

  const next = (now: number) => {
    i++;
    if (i >= 6) {
      phase = "mirror";
      mirrorAt = now;
      want = null;
      ctx.card({ big: "Mirror dance", line: "Now you lead! I'll copy you for 20 seconds.", timer: 1 });
      ctx.say("Now you lead! Dance, clap, nod, and I'll copy you.", true);
      return;
    }
    want = pool[Math.floor(ctx.rnd() * pool.length) % pool.length];
    t0 = now;
    ctx.anim("copyme", "waving");
    window.setTimeout(() => want && ctx.anim(want.anim, want.fallback), 700);
    ctx.card({ big: want.say, line: `Copy me! (${i + 1} of 6)`, score: `${got} copied`, timer: 1 });
    ctx.say(`Copy me: ${want.say}`);
  };

  return {
    needs: { hands: true, mesh: true, pose },
    start() {
      ctx.card({ big: "Copy me", line: "Do what I do!" });
      ctx.say("Copy me! Do what I do.", true);
      waitUntil = performance.now() + 2200;
    },
    tick(now) {
      if (phase === "done") return;
      if (phase === "mirror") {
        const left = 1 - (now - mirrorAt) / 20000;
        ctx.card({ timer: Math.max(0, left) });
        if (left <= 0) {
          phase = "done";
          ctx.end({ game: "copy", result: "done", score: got }, `Great dancing! You copied ${got} of my 6 moves.`);
        }
        return;
      }
      if (waitUntil) {
        if (now >= waitUntil) {
          waitUntil = 0;
          next(now);
        }
        return;
      }
      // Part 4: a sign you're already holding counts (its event fired before the move was asked for).
      const ls = ctx.live().sign;
      if (want && ls && want.id === `sign:${ls}` && now - t0 > 400) {
        // The copied sign was confirmed: it teaches the reader (calibration limits fix 9).
        learnConfirmed(ctx.live(), { sign: ls });
        got++;
        want = null;
        ctx.anim("happy", "happy");
        ctx.card({ line: "You got it!", score: `${got} copied` });
        ctx.say(["Yes!", "Nailed it!", "Perfect copy!"][got % 3]);
        waitUntil = now + 1200;
        return;
      }
      if (want && now - t0 > 6000) {
        ctx.card({ line: "Too slow! Next one." });
        want = null;
        waitUntil = now + 1200;
      } else if (want) ctx.card({ timer: Math.max(0, 1 - (now - t0) / 6000) });
    },
    onCam(e: CamEvent) {
      const id = camId(e);
      if (phase === "mirror") {
        const m = MIRROR[id];
        if (m) ctx.anim(m.anim, m.fallback);
        return;
      }
      if (want && id === want.id && performance.now() - t0 > 400) {
        got++;
        want = null;
        ctx.anim("happy", "happy");
        ctx.card({ line: "You got it!", score: `${got} copied` });
        ctx.say(["Yes!", "Nailed it!", "Perfect copy!"][got % 3]);
        waitUntil = performance.now() + 1200;
      }
    },
    stop() {
      phase = "done";
    },
  };
}

function charades(ctx: GameCtx): Game {
  let turn = 0;
  let phase: "act" | "confirm" | "guess" | "pause" | "done" = "pause";
  let t0 = 0;
  let tops: (Expr | null)[] = [];
  let guess: Expr | null = null;
  let acting: (typeof FACES)[number] | null = null;
  let mine = 0;
  let his = 0;
  let waitUntil = 0;
  const score = () => `You ${mine} : ${his} Bot`;
  const setGuessing = (on: boolean) => (gameVoice.guessing = on);

  const begin = (now: number) => {
    if (turn >= 6) {
      phase = "done";
      setGuessing(false);
      ctx.end({ game: "charades", result: mine > his ? "win" : mine < his ? "lose" : "tie", me: mine, him: his, score: mine }, mine > his ? `You win, ${mine} to ${his}! Great face reading.` : mine < his ? `I win, ${his} to ${mine}!` : `A tie, ${mine} all!`);
      return;
    }
    t0 = now;
    if (turn % 2 === 0) {
      phase = "act";
      tops = [];
      ctx.anim("guessing", "thinking");
      ctx.card({ big: "Your turn", line: "Make a face. I'll guess!", score: score(), timer: 1 });
      ctx.say("Your turn! Make a face and hold it.", true);
    } else {
      phase = "guess";
      acting = FACES[Math.floor(ctx.rnd() * FACES.length) % FACES.length];
      ctx.anim(acting.anim, acting.fallback);
      window.setTimeout(() => phase === "guess" && acting && ctx.anim(acting.anim, acting.fallback), 2200);
      ctx.card({ big: "My turn", line: "Guess my face! Say it, or make the same face.", score: score(), timer: 1 });
      ctx.say("My turn! What face am I making?", true);
      setGuessing(true);
    }
  };

  const answer = (yes: boolean) => {
    if (phase !== "confirm") return;
    if (yes) his++;
    ctx.anim(yes ? "windance" : "soreloser", yes ? "excited" : "sorry");
    ctx.card({ line: yes ? "I got it!" : "Aw, I'll get the next one.", score: score() });
    ctx.say(yes ? "Yes! I'm good at this." : "Hmm, I'll get the next one.");
    phase = "pause";
    turn++;
    setGuessing(false);
    waitUntil = performance.now() + 2000;
  };

  const youGuessed = (right: boolean) => {
    if (phase !== "guess" || !acting) return;
    if (right) mine++;
    ctx.card({ line: right ? `Yes, ${acting.word}!` : `It was ${acting.word}!`, score: score() });
    ctx.say(right ? `Yes! I was ${acting.word}.` : `I was ${acting.word}!`);
    phase = "pause";
    turn++;
    setGuessing(false);
    waitUntil = performance.now() + 2000;
  };

  return {
    needs: { mesh: true, hands: true },
    start() {
      ctx.card({ big: "Guess my face", line: "We take turns: you act, I guess, then I act." });
      ctx.say("Guess my face! We take turns.", true);
      waitUntil = performance.now() + 2500;
    },
    tick(now) {
      if (phase === "done") return;
      if (phase === "pause") {
        if (waitUntil && now >= waitUntil) {
          waitUntil = 0;
          begin(now);
        }
        return;
      }
      if (phase === "act") {
        tops.push(ctx.live().top ?? null);
        ctx.card({ timer: Math.max(0, 1 - (now - t0) / 5000) });
        if (now - t0 >= 5000) {
          guess = guessFrom(tops);
          const f = FACES.find((x) => x.e === guess);
          phase = "confirm";
          t0 = now;
          setGuessing(true);
          ctx.anim("drawguess", "thinking");
          const q = f ? `Are you ${f.word}?` : "Hmm, I couldn't tell. Was it a surprised face?";
          if (!f) guess = "surprise";
          ctx.card({ big: q, line: "Nod or thumbs up for yes, shake for no.", timer: undefined });
          ctx.say(q, true);
        }
      } else if (phase === "confirm" && now - t0 > 8000) answer(false);
      else if (phase === "guess") {
        ctx.card({ timer: Math.max(0, 1 - (now - t0) / 12000) });
        if (now - t0 > 12000) youGuessed(false);
      }
    },
    onCam(e: CamEvent) {
      const id = camId(e);
      if (phase === "confirm") {
        if (id === "head:nod" || id === "sign:thumbsUp" || id === "gesture:thumbsUp") answer(true);
        else if (id === "head:shake" || id === "sign:thumbsDown" || id === "gesture:thumbsDown") answer(false);
      } else if (phase === "guess" && acting && e.kind === "expr" && e.id === acting.e && performance.now() - t0 > 800) youGuessed(true);
    },
    onSaid(text) {
      const t = text.toLowerCase();
      if (phase === "confirm") {
        if (/^(yes|yeah|yep|right|correct)\b/.test(t)) return answer(true), true;
        if (/^(no|nope|wrong)\b/.test(t)) return answer(false), true;
        return false;
      }
      if (phase === "guess" && acting) {
        youGuessed(guessMatches(t, acting.e));
        return true;
      }
      return false;
    },
    stop() {
      phase = "done";
      setGuessing(false);
    },
  };
}
