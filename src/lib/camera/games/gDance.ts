// Companion games Part 5: dance battle and freeze dance (the pose model; moves you can do sitting). Dance battle: he
// shows a move, you copy it on the beat (perfect, good or miss); faster when he's stronger. Freeze dance ("dance:
// freeze"): dance while the music plays, freeze when it stops; he pauses and resumes the music you're playing when
// "Freeze: pause my music" is on, else he plays his own beat. Three wobbles and you're out.
import { DANCE_MOVES, judgeDance, judgeFreeze, motion, MOVE_ANIM, MOVE_LABEL, ownThresholds, type DanceMove, type Frame } from "./body";
import { bodyTune } from "../track/bodyTune";
import { beep } from "./kit";
import { nowPlaying } from "../botKit";
import { invoke } from "@tauri-apps/api/core";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

const media = (op: string) => invoke("pc_action", { kind: "media", args: { op }, confirmed: true }).catch(() => {});

export function danceGame(ctx: GameCtx): Game {
  const freeze = ctx.arg === "freeze";
  const poseOn = ctx.plus.poseRun !== "off";
  const frames: Frame[] = [];
  let over = false;
  const push = (t: number, p: Frame["p"]) => {
    frames.push({ t, p });
    while (frames.length && frames[0].t < t - 8000) frames.shift();
  };

  // ---------- dance battle ----------
  const rounds = tune("game.dance.rounds");
  let bpm = tune("game.dance.bpm");
  let beatMs = 60000 / bpm;
  let nextBeat = 0;
  let beatNo = 0;
  let round = 0;
  let move: DanceMove | null = null;
  let target = 0;
  let hits = 0;
  let perfect = 0;
  let lastMove: DanceMove | null = null;

  const battleBeat = (now: number) => {
    beatNo++;
    beep(beatNo % 4 === 1 ? 660 : 440, 60, 0.05, "triangle");
    const per = tune("game.dance.beatsPerMove");
    if (beatNo % per !== 1) return;
    if (round >= rounds) return endBattle();
    round++;
    const opts = DANCE_MOVES.filter((m) => m !== lastMove);
    move = opts[Math.floor(ctx.rnd() * opts.length) % opts.length];
    lastMove = move;
    target = now + beatMs * Math.max(1, Math.floor(per / 2));
    const [a, fb] = MOVE_ANIM[move];
    ctx.anim(a, fb);
    ctx.card({ big: MOVE_LABEL[move], line: `Move ${round} of ${rounds}: copy me on the beat!`, score: `${hits} hit · ${perfect} perfect`, timer: 1 });
    if (ctx.voice || round <= 2) ctx.say(MOVE_LABEL[move]);
  };
  const judgeNow = (now: number) => {
    if (!move || now < target + tune("game.dance.lateMs")) return;
    const r = judgeDance(frames, move, target, { early: tune("game.dance.earlyMs"), late: tune("game.dance.lateMs"), perfectMs: tune("game.dance.perfectMs") });
    move = null;
    if (r.grade !== "miss") hits++;
    if (r.grade === "perfect") perfect++;
    ctx.card({ line: r.grade === "perfect" ? "Perfect!" : r.grade === "good" ? "Good!" : "Missed!", score: `${hits} hit · ${perfect} perfect`, timer: undefined });
    if (r.grade === "perfect") beep(1046, 120, 0.07);
  };
  const endBattle = () => {
    over = true;
    const share = hits / Math.max(1, rounds);
    ctx.anim(share >= 0.7 ? "windance" : "dancealong", "happy");
    ctx.end({ game: "dance", result: share >= 0.6 ? "win" : "done", score: hits, margin: Math.max(-1, Math.min(1, (share - 0.6) * 2.5)) }, `You hit ${hits} of ${rounds} moves, ${perfect} perfect!`);
  };

  // ---------- freeze dance ----------
  let lives = 3;
  let survived = 0;
  let phase: "intro" | "dance" | "freeze" | "done" = "intro";
  let phaseEnd = 0;
  let freezeAt = 0;
  let danceAt = 0;
  let ownMusic = false;
  let paused = false;

  const startDance = (now: number) => {
    phase = "dance";
    danceAt = now;
    phaseEnd = now + 4000 + ctx.rnd() * 6000 * (1.2 - ctx.strength() * 0.4);
    if (ownMusic && paused) (void media("play"), (paused = false));
    ctx.anim("dancealong", "excited");
    ctx.card({ big: "Dance!", line: `Freezes survived: ${survived}`, score: `${"♥".repeat(lives)}`, timer: undefined });
  };
  const startFreeze = (now: number) => {
    phase = "freeze";
    freezeAt = now;
    phaseEnd = now + tune("game.dance.freezeMs");
    if (ownMusic) (void media("pause"), (paused = true));
    ctx.anim("staredown", "surprised");
    ctx.card({ big: "FREEZE!", line: "Don't move…" });
    ctx.say("Freeze!", true);
  };
  const judgeFreezeNow = (now: number) => {
    // Calibration limits fix 12: your own stillness from Chapter 11's freeze, when that's on.
    const max = ownThresholds({ freezeMax: tune("game.dance.freezeMax") }, { freezeMax: bodyTune().freezeMax }, tune("game.body.useLearned")).freezeMax;
    const r = judgeFreeze(frames, freezeAt + 400, now, max);
    if (!r.seen) ctx.card({ line: "I can't see you!" });
    else if (r.frozen) {
      survived++;
      ctx.say(["Statue!", "Not a twitch!", "Frozen solid!"][survived % 3]);
    } else {
      lives--;
      ctx.anim("gasp", "surprised");
      ctx.say(lives > 0 ? "I saw you move!" : "You moved! Out!", true);
    }
    if (lives <= 0) {
      phase = "done";
      over = true;
      if (paused) void media("play");
      return ctx.end({ game: "dance", result: survived >= 5 ? "win" : "done", score: survived, margin: Math.max(-1, Math.min(1, (survived - 5) / 5)) }, `You survived ${survived} freezes!`);
    }
    startDance(now);
  };

  return {
    needs: { pose: true },
    start() {
      if (!poseOn) {
        over = true;
        return ctx.end(null, "Dancing needs the body model. Turn it on in Camera, Settings (body and pose).");
      }
      void nowPlaying().then((t) => {
        if (t && tune("game.dance.music")) {
          ownMusic = freeze;
          if (!freeze) bpm = tune("music.bpm");
        }
        bpm *= 0.85 + 0.3 * ctx.strength();
        beatMs = 60000 / bpm;
      });
      ctx.card({ big: freeze ? "Freeze dance" : "Dance battle", line: freeze ? "Dance while the music plays. Freeze when it stops!" : "Copy my moves on the beat. Stand back so I can see your arms." });
      ctx.say(freeze ? "Freeze dance! Dance while the music plays, and freeze when it stops!" : "Dance battle! Copy my moves on the beat.", true);
      ctx.anim("countdown", "excited");
      nextBeat = performance.now() + 3500;
      phaseEnd = nextBeat;
    },
    tick(now) {
      if (over) return;
      if (!freeze) {
        if (now >= nextBeat) {
          nextBeat += beatMs;
          battleBeat(now);
        }
        return judgeNow(now);
      }
      if (phase === "intro" && now >= phaseEnd) return startDance(now);
      if (phase === "dance") {
        if (!ownMusic && now >= nextBeat) (beep(Math.floor(now / beatMs) % 2 ? 392 : 523, 80, 0.05, "triangle"), (nextBeat = now + beatMs));
        if (now >= phaseEnd) startFreeze(now);
        else if (now - danceAt > 2000 && motion(frames, now - 1500, now) < 0.3) ctx.card({ line: "Keep dancing!" });
      } else if (phase === "freeze" && now >= phaseEnd) judgeFreezeNow(now);
    },
    frame(l, now) {
      push(now, l.body);
    },
    onCam() {},
    stop() {
      over = true;
      if (paused) void media("play");
    },
  };
}
