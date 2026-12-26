// Camera games: the staring contest (the first to blink or look away loses; his eyes water after 12–40 s; with two
// players he referees and the first of you to blink loses) and peekaboo / hide and seek (hide your face behind your
// hands five times, then leave the picture while he counts and stay hidden as long as you can).
import type { CamEvent } from "../camEvents";
import { botBlinkAt, Peekaboo, seekScore, stareResult } from "./mini";
import type { Game, GameCtx } from "./host";

export function stareGame(ctx: GameCtx): Game {
  return ctx.id === "peek" ? peekGame(ctx) : stare(ctx);
}

function stare(ctx: GameCtx): Game {
  const two = ctx.players === 2;
  let t0 = -1;
  let startAt = 0;
  let botAt = 0;
  let over = false;
  let noFace = -1;
  let lastCard = 0;

  const finish = (loser: "you" | "him" | 1 | 2, now: number) => {
    over = true;
    const secs = Math.max(0, Math.round((now - t0) / 1000));
    if (two) {
      ctx.anim("windance", "excited");
      ctx.card({ big: `Player ${loser === 1 ? 2 : 1} wins!`, line: `Player ${loser} blinked after ${secs} s.` });
      ctx.end({ game: "stare", result: "done", score: secs }, `Player ${loser} blinked! Player ${loser === 1 ? 2 : 1} wins after ${secs} seconds.`);
      return;
    }
    if (loser === "him") {
      ctx.anim("wateryeyes", "dizzy");
      ctx.card({ big: "You win!", line: `My eyes! ${secs} seconds.` });
      ctx.end({ game: "stare", result: "win", score: secs }, `My eyes are watering! You win after ${secs} seconds.`);
    } else {
      ctx.anim("windance", "excited");
      ctx.card({ big: "I win!", line: `You blinked after ${secs} s.` });
      ctx.end({ game: "stare", result: "lose", score: secs }, `You blinked! I win after ${secs} seconds.`);
    }
  };

  return {
    needs: { mesh: true },
    start() {
      startAt = performance.now() + 3000;
      botAt = botBlinkAt(ctx.rnd);
      ctx.anim("staredown", "watch");
      ctx.card({ big: "3", line: two ? "Both of you look at my screen. First to blink loses!" : "Look into my screen. Don't blink, don't look away!" });
      ctx.say(two ? "Staring contest, two players! First to blink loses. Three, two, one, go!" : "Staring contest! Don't blink. Three, two, one, go!", true);
    },
    tick(now) {
      if (over) return;
      if (t0 < 0) {
        const left = Math.ceil((startAt - now) / 1000);
        if (left > 0) ctx.card({ big: String(left) });
        else {
          t0 = now;
          ctx.card({ big: "Go!" });
          ctx.anim("staredown", "watch");
        }
        return;
      }
      const live = ctx.live();
      if (now - lastCard > 1000) {
        lastCard = now;
        ctx.card({ big: `${Math.floor((now - t0) / 1000)} s`, line: "Staring…" });
      }
      // No face for 2 s: you looked away (one player).
      noFace = live.meshFaces ? -1 : noFace < 0 ? now : noFace;
      if (!two && ((noFace >= 0 && now - noFace > 2000) || live.away)) return finish("you", now);
      if (!two) {
        const r = stareResult({ youBlinkAt: null, botAt: t0 + botAt, awayAt: null });
        if (now >= r.at) finish("him", now);
      }
    },
    onCam(e: CamEvent) {
      if (over || t0 < 0 || performance.now() - t0 < 400 || e.kind !== "blink") return;
      if (two) {
        if (e.player) finish(e.player, performance.now());
      } else if (!e.player) finish("you", performance.now());
    },
    stop() {
      over = true;
    },
  };
}

function peekGame(ctx: GameCtx): Game {
  const pk = new Peekaboo();
  let phase: "peek" | "count" | "search" | "done" = "peek";
  let phaseAt = 0;
  let hiddenAt: number | null = null;
  let seen = -1;

  return {
    needs: { mesh: true, hands: true, presence: true },
    start() {
      ctx.anim("peeksearch", "pointing");
      ctx.card({ big: "Peekaboo!", line: "Hide your face behind your hands, then show me.", score: "0 / 5" });
      ctx.say("Peekaboo! Hide your face behind your hands, then show me.", true);
    },
    tick(now) {
      const live = ctx.live();
      const face = live.meshFaces > 0 || live.present;
      if (phase === "peek") {
        const ev = pk.update(live.covered, live.meshFaces > 0, now);
        if (ev === "hide") ctx.anim("peeksearch", "pointing");
        if (ev === "peek") {
          ctx.anim("peekfound", "surprised");
          ctx.card({ big: "Peekaboo!", score: `${pk.peeks} / 5` });
          ctx.say(["Peekaboo!", "There you are!", "Boo!", "Found you!", "Peekaboo!"][pk.peeks % 5]);
          if (pk.peeks >= 5) {
            phase = "count";
            phaseAt = now;
            ctx.card({ big: "Hide and seek", line: "Now hide! Leave the picture. I'll count to ten.", score: "" });
            ctx.say("Now hide and seek! Leave the picture, I'll count to ten.", true);
          }
        }
        return;
      }
      if (phase === "count") {
        const n = Math.floor((now - phaseAt) / 1000);
        ctx.card({ big: String(Math.min(10, n)), line: "Counting… hide!" });
        if (!face && hiddenAt === null) hiddenAt = now;
        if (face) hiddenAt = null;
        if (n >= 11) {
          phase = "search";
          phaseAt = now;
          ctx.anim("peeksearch", "pointing");
          ctx.say("Ready or not, here I come!", true);
        }
        return;
      }
      if (phase === "search") {
        ctx.card({ big: `${Math.round((now - phaseAt) / 1000)} s`, line: "Where are you?" });
        if (face) {
          seen = seen < 0 ? now : seen;
          if (now - seen > 600) {
            phase = "done";
            const secs = seekScore(hiddenAt ?? phaseAt, now, phaseAt);
            ctx.anim("peekfound", "surprised");
            ctx.end({ game: "peek", result: secs >= 10 ? "win" : "done", score: secs }, hiddenAt === null && secs < 2 ? "Found you! You didn't really hide." : `Found you! You stayed hidden ${secs} seconds.`);
          }
        } else seen = -1;
        if (now - phaseAt > 60000) {
          phase = "done";
          ctx.end({ game: "peek", result: "win", score: 60 }, "I give up! You win hide and seek.");
        }
      }
    },
    onCam() {},
    stop() {
      phase = "done";
    },
  };
}
