// Spotify with your hands, the glue (loaded by hands on screen when it starts: camera/handscreen/run.ts). Each camera
// frame: the fingers come from the gloves when paired (gloves/hands.ts handState), the roll and the palm from the
// camera; handsGest.ts decides. Volume steps are gathered and sent every 400 ms (Spotify's own volume when connected,
// else its mixer level on this PC); a glove buzzes on each step and on a skip. Only while Spotify plays and the
// "Hands and gloves" setting is on.
import { spCfg } from "./api";
import { HandMusic, rollOf, type HandOut } from "./handsGest";
import { spLive } from "./runtime";

type Pts = { x: number; y: number }[];
const SIDES = ["L", "R"] as const;
const det = { L: new HandMusic(), R: new HandMusic() };
let pending = 0;
let flushAt = 0;
let gloves: typeof import("../gloves/hands") | null = null;
let camHand: ((side: "L" | "R", hands: unknown[]) => Pts | null) | null = null;
void import("../gloves/hands").then((m) => (gloves = m)).catch(() => {});
void import("../gloves/runtime").then((m) => (camHand = m.cameraHandFor)).catch(() => {});

async function run(out: HandOut, side: "L" | "R") {
  if (!out) return;
  const { runSpotifyOp } = await import("./ops");
  if (out.kind === "skip") {
    void gloves?.buzz(side, "ok");
    await runSpotifyOp(out.dir, {});
    return;
  }
  pending += out.steps;
  void gloves?.buzz(side, "click");
}

async function flush(now: number) {
  if (!pending || now < flushAt) return;
  flushAt = now + 400;
  const steps = pending;
  pending = 0;
  const { runSpotifyOp } = await import("./ops");
  await runSpotifyOp("volume", { how: steps > 0 ? "up" : "down", n: Math.abs(steps) * 5 });
}

/** One camera frame of hands (21 points each). */
export function handsTick(hands: Pts[], now: number) {
  if (!spCfg.s.hands || !spLive.track?.playing || !gloves) return;
  for (const side of SIDES) {
    const st = gloves.handState(side, hands); // the gloves' own clock
    const camPts = camHand?.(side, hands) ?? null;
    const out = det[side].step({
      now,
      turnPinch: !!st.pinches?.[1],
      grab: st.pinch,
      open: st.open,
      angle: camPts && camPts.length >= 21 ? rollOf(camPts) : 0,
      x: st.pos?.x ?? null,
    });
    void run(out, side).catch(() => {});
  }
  void flush(now).catch(() => {});
}
