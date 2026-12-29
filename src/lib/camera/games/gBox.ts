// Companion game Part 5: boxing and dodge (the pose model). Targets pop up over your picture: punch them fast. Now
// and then he winds up and throws a pixel at one side or high: lean away or duck. Faster targets and more throws
// when he's stronger. Each landed punch and clean dodge scores a point.
import { dodge, ownThresholds, punchHit, targetAt, type Frame, type Lane, type Target } from "./body";
import { bodyTune } from "../track/bodyTune";
import { beep } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

type Mark = { x: number; y: number; r: number; kind: "target" | "throw" | "hit" };

export function boxGame(ctx: GameCtx): Game {
  const poseOn = ctx.plus.poseRun !== "off";
  const rounds = tune("game.box.rounds");
  const frames: Frame[] = [];
  let over = false;
  let n = 0;
  let punches = 0;
  let dodges = 0;
  let phase: "intro" | "target" | "throw" | "rest" = "intro";
  let t0 = 0;
  let until = 0;
  let target: Target | null = null;
  let lane: Lane = "left";
  let impact = 0;
  const s = ctx.strength();
  const windowMs = () => tune("game.box.windowMs") * (1.25 - 0.5 * s);
  // Calibration limits fix 12: your own punch speed and dodge distance from Chapter 11, when that's on.
  const bt = bodyTune();
  const own = () => ownThresholds({ speed: tune("game.box.speed"), dodgeShift: tune("game.box.dodgeShift") }, { speed: bt.punchSpeed, dodgeShift: bt.dodgeShift }, tune("game.body.useLearned"));
  /** Marks are drawn as you see yourself (mirrored): x on screen is 1 − x in the picture. */
  const mark = (m: Mark[]) => ctx.card({ marks: m, score: `${punches} punches · ${dodges} dodges` });

  const next = (now: number) => {
    if (n >= rounds) return finish();
    n++;
    const throwing = ctx.rnd() < tune("game.box.throwOdds") * (0.7 + 0.6 * s);
    t0 = now;
    if (throwing) {
      phase = "throw";
      // The side you see it come from; in the raw picture that's the other side.
      const screen = (["left", "right", "duck"] as const)[Math.floor(ctx.rnd() * 3) % 3];
      lane = screen === "duck" ? "duck" : screen === "left" ? "right" : "left";
      impact = now + 1300 - 300 * s;
      ctx.anim("laser", "pointing");
      const where = screen === "duck" ? { x: 0.5, y: 0.25 } : { x: screen === "left" ? 0.12 : 0.88, y: 0.35 };
      mark([{ ...where, r: 0.07, kind: "throw" }]);
      ctx.card({ big: screen === "duck" ? "Duck!" : `Dodge ${screen === "left" ? "right" : "left"}!`, line: `Round ${n} of ${rounds}` });
      return;
    }
    phase = "target";
    target = targetAt(0.2, ctx.rnd);
    until = now + windowMs();
    mark([{ x: 1 - target.x, y: target.y, r: target.r, kind: "target" }]);
    ctx.card({ big: "Punch!", line: `Round ${n} of ${rounds}` });
  };

  const rest = (now: number, ms = 600) => {
    phase = "rest";
    until = now + ms;
  };

  const finish = () => {
    over = true;
    ctx.card({ marks: [], big: "Ding ding!" });
    const pts = punches + dodges;
    ctx.anim(pts >= rounds * 0.7 ? "trophy" : "thumbsup", "happy");
    ctx.end({ game: "box", result: pts >= rounds * 0.6 ? "win" : "done", score: pts, margin: Math.max(-1, Math.min(1, (pts / rounds - 0.6) * 2.5)) }, `${punches} punches landed and ${dodges} dodges. ${pts >= rounds * 0.7 ? "Champion!" : "Good workout!"}`);
  };

  return {
    needs: { pose: true, hands: true },
    start() {
      if (!poseOn) {
        over = true;
        return ctx.end(null, "Boxing needs the body model. Turn it on in Camera, Settings (body and pose).");
      }
      ctx.card({ big: "Boxing", line: "Punch the targets fast. Dodge my throws!", marks: [] });
      ctx.say("Boxing! Punch the targets, and dodge my pixels!", true);
      ctx.anim("countdown", "excited");
      rest(performance.now(), 3500);
    },
    tick(now) {
      if (over) return;
      if (phase === "rest" && now >= until) return next(now);
      if (phase === "target" && target) {
        const r = punchHit(frames, target, t0, now, own().speed);
        if (r.hit) {
          punches++;
          beep(220, 90, 0.12, "square");
          mark([{ x: 1 - target.x, y: target.y, r: target.r * 1.3, kind: "hit" }]);
          ctx.anim("excited", "happy");
          target = null;
          return rest(now, 500);
        }
        if (now >= until) {
          target = null;
          mark([]);
          return rest(now, 400);
        }
      }
      if (phase === "throw" && now >= impact + 250) {
        const d = dodge(frames, lane, t0, impact, own().dodgeShift);
        if (d.dodged) {
          dodges++;
          ctx.card({ line: "Dodged!" });
        } else {
          beep(110, 200, 0.12, "sawtooth");
          ctx.anim("laughback", "happy");
          ctx.card({ line: "Bonk! Got you." });
        }
        mark([]);
        rest(now, 800);
      }
    },
    frame(l, now) {
      frames.push({ t: now, p: l.body });
      while (frames.length && frames[0].t < now - 5000) frames.shift();
    },
    onCam() {},
    stop() {
      over = true;
    },
  };
}
