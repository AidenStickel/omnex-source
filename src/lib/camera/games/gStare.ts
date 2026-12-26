// Camera games: the staring contest (the first to blink or look away loses; his eyes water after 12–40 s; with two
// players he referees and the first of you to blink loses) and peekaboo / hide and seek (hide your face behind your
// hands five times, then leave the picture while he counts and stay hidden as long as you can).
import type { CamEvent } from "../camEvents";
import { botBlinkAt, Peekaboo, seekScore, stareResult } from "./mini";
import type { Game, GameCtx } from "./host";
import { tune } from "../../companion/tune.ts";
import { gl, glAt, gt, numWord } from "./lines.ts";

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
      const v = { loser, winner: loser === 1 ? 2 : 1, secs };
      ctx.card({ big: `Player ${v.winner} wins!`, line: gl("game.stare.p2Card", v) });
      ctx.end({ game: "stare", result: "done", score: secs }, gl("game.stare.p2", v));
      return;
    }
    if (loser === "him") {
      ctx.anim("wateryeyes", "dizzy");
      ctx.card({ big: "You win!", line: gl("game.stare.botLostCard", { secs }) });
      ctx.end({ game: "stare", result: "win", score: secs }, gl("game.stare.botLost", { secs }));
    } else {
      ctx.anim("windance", "excited");
      ctx.card({ big: "I win!", line: gl("game.stare.youLostCard", { secs }) });
      ctx.end({ game: "stare", result: "lose", score: secs }, gl("game.stare.youLost", { secs }));
    }
  };

  return {
    needs: { mesh: true },
    start() {
      startAt = performance.now() + tune("game.stare.countMs");
      botAt = botBlinkAt(ctx.rnd);
      ctx.anim("staredown", "watch");
      ctx.card({ big: String(Math.ceil(tune("game.stare.countMs") / 1000)), line: gl(two ? "game.stare.introCard2" : "game.stare.introCard") });
      ctx.say(gl(two ? "game.stare.intro2" : "game.stare.intro"), true);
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
        ctx.card({ big: `${Math.floor((now - t0) / 1000)} s`, line: gt("game.stare.staring") });
      }
      // No face for 2 s (tunable): you looked away (one player).
      noFace = live.meshFaces ? -1 : noFace < 0 ? now : noFace;
      if (!two && ((noFace >= 0 && now - noFace > tune("game.stare.awayMs")) || live.away)) return finish("you", now);
      if (!two) {
        const r = stareResult({ youBlinkAt: null, botAt: t0 + botAt, awayAt: null });
        if (now >= r.at) finish("him", now);
      }
    },
    onCam(e: CamEvent) {
      if (over || t0 < 0 || performance.now() - t0 < tune("game.stare.graceMs") || e.kind !== "blink") return;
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
      ctx.card({ big: "Peekaboo!", line: gl("game.peek.introCard"), score: `0 / ${tune("game.peek.peeks")}` });
      ctx.say(gl("game.peek.intro"), true);
    },
    tick(now) {
      const live = ctx.live();
      const face = live.meshFaces > 0 || live.present;
      if (phase === "peek") {
        const ev = pk.update(live.covered, live.meshFaces > 0, now);
        if (ev === "hide") ctx.anim("peeksearch", "pointing");
        if (ev === "peek") {
          ctx.anim("peekfound", "surprised");
          const need = tune("game.peek.peeks");
          ctx.card({ big: "Peekaboo!", score: `${pk.peeks} / ${need}` });
          ctx.say(glAt("game.peek.peek", pk.peeks));
          if (pk.peeks >= need) {
            phase = "count";
            phaseAt = now;
            const v = { n: tune("game.peek.count"), nWord: numWord(tune("game.peek.count")) };
            ctx.card({ big: "Hide and seek", line: gl("game.peek.seekCard", v), score: "" });
            ctx.say(gl("game.peek.seek", v), true);
          }
        }
        return;
      }
      if (phase === "count") {
        const n = Math.floor((now - phaseAt) / 1000);
        const to = tune("game.peek.count");
        ctx.card({ big: String(Math.min(to, n)), line: gt("game.peek.counting") });
        if (!face && hiddenAt === null) hiddenAt = now;
        if (face) hiddenAt = null;
        if (n >= to + 1) {
          phase = "search";
          phaseAt = now;
          ctx.anim("peeksearch", "pointing");
          ctx.say(gl("game.peek.coming"), true);
        }
        return;
      }
      if (phase === "search") {
        ctx.card({ big: `${Math.round((now - phaseAt) / 1000)} s`, line: gt("game.peek.where") });
        if (face) {
          seen = seen < 0 ? now : seen;
          if (now - seen > tune("game.peek.foundMs")) {
            phase = "done";
            const secs = seekScore(hiddenAt ?? phaseAt, now, phaseAt);
            ctx.anim("peekfound", "surprised");
            ctx.end({ game: "peek", result: secs >= tune("game.peek.winS") ? "win" : "done", score: secs }, hiddenAt === null && secs < tune("game.peek.notHiddenS") ? gl("game.peek.noHide") : gl("game.peek.found", { secs }));
          }
        } else seen = -1;
        if (now - phaseAt > tune("game.peek.giveUpS") * 1000) {
          phase = "done";
          ctx.end({ game: "peek", result: "win", score: tune("game.peek.giveUpS") }, gl("game.peek.giveUp"));
        }
      }
    },
    onCam() {},
    stop() {
      phase = "done";
    },
  };
}
