// Mouse mode + the big update (main window; mouse/control.ts loads it when mouse mode starts). Each frame: the pinch
// read like hands on screen's (3D, filtered, the light-pinch gate), a short loss of the hand held (the cursor glides
// then waits, a drag stays down, nothing clicks, no jump when it's back), the layer's new gestures with every hand in
// view (right-click, scroll, air tap, the second hand, zoom, Alt-Tab, desktops, media, moves, dictation), clicks checked
// by the click guard, the stop fist, where the cursor points (for "click that"), and the hints panel and flashes on
// the hands overlay (no hand outlines in mouse mode).
import { invoke } from "@tauri-apps/api/core";
import type { P3 } from "../gestures";
import type { HandIn } from "../mouse/clicks";
import type { Pt } from "../mouse/pointer";
import { notePoint } from "../handscreen/pointed";
import { LostHold } from "./lost";
import { PalmFist } from "./onoff";
import { DEFAULT_PINCH, PinchReader } from "./pinchRead";
import { palmOf, plusPose } from "./poses";
import { endPlus, layer, loadPlus, overlayX, plusCfg, runEvents, trouble } from "./plusRun";

type Hand = P3[] & { id?: number; predicted?: boolean; world?: P3[] | null };
type Rect = { x: number; y: number; w: number; h: number };

const reader = new PinchReader();
const lost = new LostHold();
const onoff = new PalmFist();
let loopMod: typeof import("../loop") | null = null;
let desk: Rect | null = null;
/** The main monitor's top right (desk pixels): the hints panel's corner. */
let corner: Pt = { x: 0, y: 0 };
let mainId = 0;
let st = { altOpen: false, listening: false, zooming: false, lost: false, hands: 0, holding: false };
let overlay = false;
let lastJson = "";
let lastSent = 0;

export async function startMousePlus() {
  await loadPlus();
  reader.reset();
  lost.reset();
  onoff.reset();
  loopMod ??= await import("../loop");
  const info = await invoke<{ desk: Rect | null; screens?: Rect[] }>("mouse_info").catch(() => null);
  desk = info?.desk ?? null;
  const main = info?.screens?.find((s) => s.x <= 0 && s.y <= 0 && s.x + s.w > 0 && s.y + s.h > 0) ?? desk;
  corner = main ? { x: main.x + main.w, y: main.y } : corner;
  overlay = plusCfg.hints || plusCfg.flashes;
  lastJson = "";
  if (overlay) await invoke("handscreen_overlay", { show: true }).catch(() => (overlay = false));
}

export function stopMousePlus() {
  endPlus("mouse");
  if (overlay) void invoke("handscreen_overlay", { show: false }).catch(() => {});
  overlay = false;
}

export interface MouseStep {
  /** What the finger mouse's clicks get: a reading, "skip" (hold everything as it is), or null (really gone). */
  fin: HandIn | "skip" | null;
  /** Where to steer (camera picture), null: leave the cursor. */
  steer: Pt | null;
  freeze: boolean;
  /** The layer took the main hand over (a right-click, scrolling, Alt-Tab…): a pinch just starting is dropped. */
  busy?: boolean;
  /** The stop fist was held. */
  off: boolean;
}

/** Where a hand's index tip is as you see it (the picture mirrored back), in rough pixels: the two-hand zoom's
 *  distance and turn. Clicks in mouse mode go where the cursor is. */
const seen = (h: Hand): Pt => ({ x: (1 - h[8].x) * 1920, y: h[8].y * 1080 });

export function mouseStep(hand: Hand | null, steerAt: Pt | null, dragging: boolean, now: number): MouseStep {
  const all = ((loopMod?.liveView().hands ?? []) as Hand[]).filter((h) => h.length >= 21);
  const v = loopMod?.liveVideo();
  const aspect = v && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9;
  const l = plusCfg.keep ? lost.update(hand ? steerAt : null, now) : null;
  st.lost = !!l?.cue;
  if (!hand) {
    st.hands = 0;
    if (!l || l.state === "gone") return { fin: null, steer: null, freeze: true, off: false };
    return { fin: "skip", steer: l.state === "coast" ? l.at : null, freeze: false, off: false };
  }
  mainId = hand.id ?? 0;
  const pts = DEFAULT_PINCH;
  const read = (h: Hand) => reader.read(h.id ?? 0, h, aspect, now, pts, plusCfg.soft, !!h.predicted);
  const hands = all.length ? all : [hand];
  const pinches = new Map(hands.map((h) => [h.id ?? 0, read(h)]));
  const pinch = pinches.get(mainId) ?? read(hand);
  st.hands = hands.filter((h) => !h.predicted).length;
  st.holding = dragging;
  const out = layer.step({ mode: "mouse", hands: hands.map((h) => ({ id: h.id ?? 0, pts: h, predicted: !!h.predicted, pinch: pinches.get(h.id ?? 0) ?? NaN, at: seen(h), holding: (h.id ?? 0) === mainId && dragging })), now, aspect, ...pts });
  ({ altOpen: st.altOpen, listening: st.listening, zooming: st.zooming } = out);
  runEvents(out.evs, "mouse");
  const busy = out.busy.includes(mainId);
  let off = false;
  if (plusCfg.fistOff && !hand.predicted) off = onoff.update({ pose: plusPose(hand) === "fist" ? "fist" : "other", palm: palmOf(hand), fistOk: true }, true, now) === "off";
  const fin: HandIn = { pinch: busy ? Infinity : pinch, midPinch: Infinity, two: false, twoY: 0 };
  return { fin, steer: steerAt, freeze: out.freeze || busy, busy, off };
}

/** A pinch click from the finger mouse: may it happen now? (A refusal is counted for coaching.) */
export function clickOk(now: number): boolean {
  if (!plusCfg.guard) return true;
  const why = layer.clickOk(mainId, now);
  if (why === null) {
    layer.guard.clicked(now);
    return true;
  }
  if (why !== "quiet") trouble(why);
  return false;
}

/** Where the cursor is (0..1 of the desk), for "click that" / "close those two". */
export function notePos(p: Pt, now: number) {
  if (desk) notePoint(desk.x + p.x * desk.w, desk.y + p.y * desk.h, now);
}

/** The hints panel and flashes on the overlay (only when they change, at most 10 a second). */
export function mouseOverlay(now: number) {
  if (!overlay || !desk) return;
  const d = desk;
  const unit = (p: Pt) => ({ x: (p.x - d.x) / d.w, y: (p.y - d.y) / d.h });
  const x = { ...overlayX({ mode: "mouse", crush: false, ...st }, unit), a: unit(corner) };
  const json = JSON.stringify(x);
  if (json === lastJson || now - lastSent < 100) return;
  lastJson = json;
  lastSent = now;
  void invoke("handscreen_frame", { state: { h: [], w: [], p: [], c: null, n: 0, m: null, x } }).catch(() => {});
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "Drag this there" in mouse mode: the cursor to where the hand rested, button down, over to where it points now,
 *  button up (desk pixels in). */
export async function dragTo(from: Pt, to: Pt) {
  if (!desk) return;
  const d = desk;
  const norm = (p: Pt) => ({ x: (p.x - d.x) / d.w, y: (p.y - d.y) / d.h });
  await invoke("mouse_move", norm(from));
  await pause(40);
  await invoke("mouse_button", { button: "left", op: "down" });
  for (const k of [0.33, 0.66, 1]) {
    await pause(40);
    await invoke("mouse_move", norm({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }));
  }
  await pause(40);
  await invoke("mouse_button", { button: "left", op: "up" });
}
