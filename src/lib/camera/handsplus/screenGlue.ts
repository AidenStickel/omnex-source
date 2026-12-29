// Hands on screen + the big update (main window; handscreen/run.ts loads it when hands on screen starts). Each frame:
// the pinch gate on the engine's inputs, the layer (layer.ts) for the new gestures, the hands it takes over kept away
// from the window engine until they open again, clicks checked by the click guard, the stop fist, the "hand lost"
// cue, and the hints panel and flash for the overlay.
import type { HandIn, Op } from "../handscreen/engine";
import type { TrackedHand } from "../handscreen/inputs";
import type { Pt } from "../mouse/pointer";
import { PalmFist } from "./onoff";
import { plusPose } from "./poses";
import { PinchReader } from "./pinchRead";
import { endPlus, layer, loadPlus, overlayX, plusCfg, runEvents, trouble } from "./plusRun";

export interface EngineLike {
  holding(id: number): boolean;
  forget(id: number): void;
  cfg: { closeAt: number; openAt: number; crush: boolean };
}

const reader = new PinchReader();
const excluded = new Set<number>();
const onoff = new PalmFist();
let lastSeen = -1;
let lost = false;
let altOpen = false;
let listening = false;
let zooming = false;
let hands = 0;
let holding = false;

export async function startPlus() {
  await loadPlus();
  reader.reset();
  excluded.clear();
  onoff.reset();
  lastSeen = -1;
}

export function stopPlus() {
  endPlus("screen");
  excluded.clear();
}

/** The word for a real-mouse drag start (a browser tab): it snaps onto the control when "snap on everything" is on. */
export const downWord = () => (plusCfg.snapAll ? "sdown" : "down");

/** Before the engine: returns the inputs it should see, and "off" when the stop fist was held. */
export function plusBefore(xs: { h: TrackedHand; in: HandIn }[], engine: EngineLike, now: number, aspect: number): { ins: HandIn[]; off: boolean } {
  const pts = { closeAt: engine.cfg.closeAt, openAt: engine.cfg.openAt };
  for (const x of xs) if (!x.in.predicted) x.in.pinch = reader.gated(x.in.id, x.in.pinch, now, pts, plusCfg.soft);
  const real = xs.filter((x) => !x.in.predicted);
  hands = real.length;
  if (real.length) lastSeen = now;
  lost = !real.length && lastSeen >= 0 && now - lastSeen >= 160;
  holding = xs.some((x) => engine.holding(x.in.id));
  const out = layer.step({
    mode: "screen",
    hands: xs.map((x) => ({ id: x.in.id, pts: x.h, predicted: x.in.predicted, pinch: x.in.pinch, at: x.in.aim ?? x.in.at, win: x.in.hover?.id, holding: engine.holding(x.in.id) })),
    now,
    aspect,
    ...pts,
  });
  ({ altOpen, listening, zooming } = out);
  const busy = new Set(out.busy);
  for (const id of busy)
    if (!excluded.has(id)) {
      excluded.add(id);
      engine.forget(id);
    }
  for (const id of [...excluded]) {
    const x = xs.find((y) => y.in.id === id);
    if (!busy.has(id) && (!x || x.in.pinch > pts.openAt)) excluded.delete(id);
  }
  runEvents(out.evs, "screen");
  // The stop fist: off a window (or anywhere with fist-crush off), held a second.
  let off = false;
  const main = real[0];
  if (plusCfg.fistOff && main && !busy.has(main.in.id)) {
    const pose = plusPose(main.h);
    off = onoff.update({ pose: pose === "fist" ? "fist" : "other", palm: main.in.palm, fistOk: !main.in.hover || !engine.cfg.crush }, true, now) === "off";
  } else onoff.update(null, true, now);
  return { ins: xs.map((x) => x.in).filter((x) => !excluded.has(x.id)), off };
}

/** The engine's ops: a click the guard refuses is dropped (and counted for coaching). */
export function plusOps(ops: Op[], now: number): Op[] {
  if (!plusCfg.guard) return ops;
  return ops.filter((op) => {
    if (op.op !== "click" || op.hand === undefined) return true;
    const why = layer.clickOk(op.hand, now);
    if (why === null) {
      layer.guard.clicked(now);
      return true;
    }
    if (why !== "quiet") trouble(why);
    return false;
  });
}

/** The overlay's extra part (hints and flash). */
export const plusOverlay = (crush: boolean, unit: (p: Pt) => Pt) => overlayX({ mode: "screen", holding, hands, altOpen, listening, zooming, lost, crush }, unit);
