// Camera games: copy me / mirror dance (he shows six moves for you to copy, then you lead and he mirrors you for 20
// seconds) and guess my face (charades, both ways: you act and he guesses, then he acts and you guess by saying it
// or making the same face; three turns each).
import { camId, type CamEvent } from "../camEvents";
import { COPY_MOVES, FACES, faceWord, guessFrom, guessMatches, MIRROR, moveSay } from "./mini";
import type { Expr } from "../face";
import type { Game, GameCtx } from "./host";
import { gameVoice } from "../gameFlags";
import { tune } from "../../companion/tune.ts";
import { gl, glAt } from "./lines.ts";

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
    const total = tune("game.copy.moves");
    if (i >= total) {
      phase = "mirror";
      mirrorAt = now;
      want = null;
      ctx.card({ big: "Mirror dance", line: gl("game.copy.mirrorCard", { secs: tune("game.copy.mirrorS") }), timer: 1 });
      ctx.say(gl("game.copy.mirror"), true);
      return;
    }
    want = pool[Math.floor(ctx.rnd() * pool.length) % pool.length];
    t0 = now;
    ctx.anim("copyme", "waving");
    window.setTimeout(() => want && ctx.anim(want.anim, want.fallback), tune("game.copy.showMs"));
    const say = moveSay(want);
    ctx.card({ big: say, line: gl("game.copy.step", { n: i + 1, total }), score: `${got} copied`, timer: 1 });
    ctx.say(gl("game.copy.prompt", { move: say }));
  };

  return {
    needs: { hands: true, mesh: true, pose },
    start() {
      ctx.card({ big: "Copy me", line: gl("game.copy.introCard") });
      ctx.say(gl("game.copy.intro"), true);
      waitUntil = performance.now() + tune("game.copy.startMs");
    },
    tick(now) {
      if (phase === "done") return;
      if (phase === "mirror") {
        const left = 1 - (now - mirrorAt) / (tune("game.copy.mirrorS") * 1000);
        ctx.card({ timer: Math.max(0, left) });
        if (left <= 0) {
          phase = "done";
          ctx.end({ game: "copy", result: "done", score: got }, gl("game.copy.final", { got, total: tune("game.copy.moves") }));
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
      const moveMs = tune("game.copy.moveMs");
      if (want && now - t0 > moveMs) {
        ctx.card({ line: gl("game.copy.slow") });
        want = null;
        waitUntil = now + tune("game.copy.pauseMs");
      } else if (want) ctx.card({ timer: Math.max(0, 1 - (now - t0) / moveMs) });
    },
    onCam(e: CamEvent) {
      const id = camId(e);
      if (phase === "mirror") {
        const m = MIRROR[id];
        if (m) ctx.anim(m.anim, m.fallback);
        return;
      }
      if (want && id === want.id && performance.now() - t0 > tune("game.copy.graceMs")) {
        got++;
        want = null;
        ctx.anim("happy", "happy");
        ctx.card({ line: gl("game.copy.gotCard"), score: `${got} copied` });
        ctx.say(glAt("game.copy.got", got));
        waitUntil = performance.now() + tune("game.copy.pauseMs");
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
    if (turn >= 2 * tune("game.charades.turns")) {
      phase = "done";
      setGuessing(false);
      ctx.end({ game: "charades", result: mine > his ? "win" : mine < his ? "lose" : "tie", me: mine, him: his, score: mine }, gl(mine > his ? "game.charades.win" : mine < his ? "game.charades.lose" : "game.charades.tie", { me: mine, him: his }));
      return;
    }
    t0 = now;
    if (turn % 2 === 0) {
      phase = "act";
      tops = [];
      ctx.anim("guessing", "thinking");
      ctx.card({ big: "Your turn", line: gl("game.charades.yourTurnCard"), score: score(), timer: 1 });
      ctx.say(gl("game.charades.yourTurn"), true);
    } else {
      phase = "guess";
      acting = FACES[Math.floor(ctx.rnd() * FACES.length) % FACES.length];
      ctx.anim(acting.anim, acting.fallback);
      window.setTimeout(() => phase === "guess" && acting && ctx.anim(acting.anim, acting.fallback), tune("game.charades.replayMs"));
      ctx.card({ big: "My turn", line: gl("game.charades.myTurnCard"), score: score(), timer: 1 });
      ctx.say(gl("game.charades.myTurn"), true);
      setGuessing(true);
    }
  };

  const answer = (yes: boolean) => {
    if (phase !== "confirm") return;
    if (yes) his++;
    ctx.anim(yes ? "windance" : "soreloser", yes ? "excited" : "sorry");
    ctx.card({ line: gl(yes ? "game.charades.rightCard" : "game.charades.wrongCard"), score: score() });
    ctx.say(gl(yes ? "game.charades.right" : "game.charades.wrong"));
    phase = "pause";
    turn++;
    setGuessing(false);
    waitUntil = performance.now() + tune("game.charades.pauseMs");
  };

  const youGuessed = (right: boolean) => {
    if (phase !== "guess" || !acting) return;
    if (right) mine++;
    const v = { face: faceWord(acting) };
    ctx.card({ line: gl(right ? "game.charades.youRightCard" : "game.charades.youWrongCard", v), score: score() });
    ctx.say(gl(right ? "game.charades.youRight" : "game.charades.youWrong", v));
    phase = "pause";
    turn++;
    setGuessing(false);
    waitUntil = performance.now() + tune("game.charades.pauseMs");
  };

  return {
    needs: { mesh: true, hands: true },
    start() {
      ctx.card({ big: "Guess my face", line: gl("game.charades.introCard") });
      ctx.say(gl("game.charades.intro"), true);
      waitUntil = performance.now() + tune("game.charades.startMs");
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
        const actMs = tune("game.charades.actMs");
        ctx.card({ timer: Math.max(0, 1 - (now - t0) / actMs) });
        if (now - t0 >= actMs) {
          guess = guessFrom(tops);
          const f = FACES.find((x) => x.e === guess);
          phase = "confirm";
          t0 = now;
          setGuessing(true);
          ctx.anim("drawguess", "thinking");
          const q = f ? gl("game.charades.ask", { face: faceWord(f) }) : gl("game.charades.unsure");
          if (!f) guess = "surprise";
          ctx.card({ big: q, line: gl("game.charades.askCard"), timer: undefined });
          ctx.say(q, true);
        }
      } else if (phase === "confirm" && now - t0 > tune("game.charades.confirmMs")) answer(false);
      else if (phase === "guess") {
        const guessMs = tune("game.charades.guessMs");
        ctx.card({ timer: Math.max(0, 1 - (now - t0) / guessMs) });
        if (now - t0 > guessMs) youGuessed(false);
      }
    },
    onCam(e: CamEvent) {
      const id = camId(e);
      if (phase === "confirm") {
        if (id === "head:nod" || id === "sign:thumbsUp" || id === "gesture:thumbsUp") answer(true);
        else if (id === "head:shake" || id === "sign:thumbsDown" || id === "gesture:thumbsDown") answer(false);
      } else if (phase === "guess" && acting && e.kind === "expr" && e.id === acting.e && performance.now() - t0 > tune("game.charades.graceMs")) youGuessed(true);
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
