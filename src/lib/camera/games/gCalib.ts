// Camera Part 4: "Teach me your hand", about 30 seconds: show each sign (which also teaches the finger counts), then
// draw a few shapes. Runs once, the first time a hand game starts (then that game starts), and any time from the
// Calibrate buttons (Camera settings → Tracking, the Games panel) or by voice. What it sees becomes your own
// examples (source "cal"); then the auto-improver retunes. Stop skips it (it won't ask again on its own).
import type { Live } from "../loop";
import type { Hand } from "../track/handTrack";
import { features } from "../track/handFeat";
import { learnHand, learnStroke, markCalibrated, penParams, retuneNow, trackSettings } from "../track/learn";
import { tune } from "../../companion/tune";
import { packStrokes } from "./card";
import { AirPen } from "./airPen";
import type { Game, GameCtx } from "./host";

type Step = { kind: "sign"; l: string | null; count: number | null; say: string } | { kind: "draw"; l: string; say: string };

const STEPS: Step[] = [
  { kind: "sign", l: "palm", count: 5, say: "an open hand, all five fingers" },
  { kind: "sign", l: "fist", count: 0, say: "a fist" },
  { kind: "sign", l: "point", count: 1, say: "one finger up" },
  { kind: "sign", l: "peace", count: 2, say: "two fingers, a peace sign" },
  { kind: "sign", l: "three", count: 3, say: "three fingers" },
  { kind: "sign", l: null, count: 4, say: "four fingers, thumb tucked in" },
  { kind: "sign", l: "thumbsUp", count: null, say: "a thumbs up" },
  { kind: "sign", l: "ok", count: null, say: "an OK sign" },
  { kind: "sign", l: "rockOn", count: null, say: "rock on: index and pinky up" },
  { kind: "draw", l: "circle", say: "a circle" },
  { kind: "draw", l: "square", say: "a square" },
  { kind: "draw", l: "triangle", say: "a triangle" },
];

export function calibGame(ctx: GameCtx): Game {
  const ts = trackSettings();
  const steps: Step[] = ts.pen === "pinch" ? [...STEPS.slice(0, 9), { kind: "sign", l: "pinch", count: null, say: "a pinch: thumb and index tips together" }, ...STEPS.slice(9)] : STEPS;
  const pen = new AirPen(ts.pen, penParams(), ts.doneMs);
  let i = -1;
  let phase: "wait" | "watch" | "draw" | "pause" | "done" = "pause";
  let t0 = 0;
  let waitUntil = 0;
  let got: number[][] = [];
  let finished = false;
  let lastCard = 0;

  const next = (now: number) => {
    i++;
    got = [];
    pen.reset();
    if (i >= steps.length) return void finish();
    const s = steps[i];
    phase = s.kind === "draw" ? "draw" : "wait";
    t0 = now;
    const what = s.kind === "draw" ? `Draw ${s.say} in the air` : `Show me ${s.say}`;
    ctx.card({ big: what, line: `Step ${i + 1} of ${steps.length}`, timer: 1, teach: { what: s.l ?? "four", done: i / steps.length }, strokes: [], cursor: null, hint: s.kind === "draw" ? (ts.pen === "pinch" ? "Pinch to draw, open your fingers to lift the pen." : "Index finger up to draw, curl it to lift the pen.") : "Hold it still for a moment." });
    ctx.say(`${what}.`);
  };

  const finish = async () => {
    phase = "done";
    finished = true;
    markCalibrated(false);
    ctx.card({ big: "Thanks!", line: "I know your hand now. Tuning…", timer: undefined, teach: undefined, cursor: null });
    await retuneNow().catch(() => null);
    const after = ctx.arg ? ctx.arg : "";
    ctx.say("Thanks! I learned your hand.", true);
    if (after) window.setTimeout(() => ctx.next?.(after), 1200);
    else ctx.end(null, "All set. Your hand games will read you better now.");
  };

  const signFrame = (h: Hand | null, now: number) => {
    const s = steps[i];
    if (s.kind !== "sign") return;
    if (phase === "wait") {
      if (h && !h.predicted) {
        phase = "watch";
        t0 = now;
      } else if (now - t0 > tune("track.calib.stepS") * 1000) {
        ctx.card({ line: "I couldn't see your hand. Skipping this one." });
        phase = "pause";
        waitUntil = now + 900;
      }
      return;
    }
    if (phase !== "watch") return;
    if (h && !h.predicted) got.push(features(h, h.world ?? null));
    const ms = tune("track.calib.signMs");
    ctx.card({ timer: Math.max(0, 1 - (now - t0) / ms) });
    if (now - t0 >= ms) {
      // Up to six pictures spread over the hold (the first fifth is still settling).
      const use = got.slice(Math.floor(got.length / 5));
      const pick = use.length <= 6 ? use : Array.from({ length: 6 }, (_, k) => use[Math.floor((k * (use.length - 1)) / 5)]);
      for (const f of pick) learnHand(s.l, s.count, f, "cal");
      ctx.anim("happy", "happy");
      ctx.card({ line: pick.length ? "Got it!" : "I didn't get a clear look. Moving on." });
      phase = "pause";
      waitUntil = now + 700;
    }
  };

  const drawFrame = (h: Hand | null, now: number) => {
    const s = steps[i];
    if (s.kind !== "draw") return;
    const r = pen.frame(h, now);
    if (now - lastCard > 90) {
      lastCard = now;
      ctx.card({ cursor: r.cursor, strokes: packStrokes(pen.pen.strokes) });
    }
    if (r.done) {
      const d = pen.take();
      learnStroke(s.l, d.strokes, d.raw, "cal");
      ctx.anim("happy", "happy");
      ctx.card({ line: "Nice!", cursor: null });
      phase = "pause";
      waitUntil = now + 900;
    } else if (now - t0 > 12000) {
      ctx.card({ line: "Let's move on.", cursor: null });
      phase = "pause";
      waitUntil = now + 700;
    }
  };

  return {
    needs: { hands: true },
    start() {
      ctx.card({ big: "Teach me your hand", line: "About 30 seconds: a few signs, then a few shapes. Press × to skip." });
      ctx.say("Let me learn your hand! Show me a few signs, then draw a few shapes. It takes about 30 seconds.", true);
      waitUntil = performance.now() + 3000;
    },
    tick(now) {
      if (phase === "pause" && now >= waitUntil) next(now);
    },
    frame(l: Live, now: number) {
      if (phase === "done" || phase === "pause" || i < 0 || i >= steps.length) return;
      const h = (l.hands?.[0] as Hand | undefined) ?? null;
      if (steps[i].kind === "sign") signFrame(h, now);
      else drawFrame(h, now);
    },
    onCam() {},
    stop() {
      if (!finished) markCalibrated(true);
      phase = "done";
    },
  };
}
