// Camera: the hands-free mouse, running (main window; loaded by the vision loop and the Camera page). It turns on
// only on purpose (safety.ts): the hold gesture, a voice phrase, a button or a gesture given the "Mouse mode"
// action; it turns off the same ways, when the camera is forced off, and after a few seconds without your hand or
// face (a watchdog also catches the camera stopping). While it's on, the cursor ring follows the cursor, every other
// gesture pauses (a gate in gestureRun.ts) and camera games ignore it. Rust (camera/mouse.rs) moves and clicks.
import { invoke } from "@tauri-apps/api/core";
import { boxFor, decodeMouse, DEFAULT_MOUSE, MODE_LABEL, CLICK_LABEL, snapPayload, type MouseCfg, type MouseMode } from "./mouseCfg";
import { Pointer, type Pt } from "./pointer";
import { FingerClicks, fingerPoint, handInput, HeadClicks, type MouseEv } from "./clicks";
import { cantStart, HoldToggle, MouseSafety, undoPause, type OffReason, type Source } from "./safety";
import { lastRan, setGate, tryOn } from "../gestureRun";
import type { HandPose, P3 } from "../gestures";
import { buzzForMouse } from "../../gloves/hook";
import { palmFistOn } from "../handscreen/activate";
import { hsFlag } from "../handscreen/flag";

/** The hands on update for the finger mouse (../handsplus/mouseGlue.ts), loaded when mouse mode starts. */
let px: typeof import("../handsplus/mouseGlue") | null = null;

export interface MouseView {
  on: boolean;
  mode: MouseMode;
  /** null until checked. */
  supported: boolean | null;
  msg: string;
  /** The ring's look ("pinch", "drag", "scroll", "click" or ""). */
  look: string;
  /** Seconds before it turns off by itself (shown when the hand or face is gone). */
  left: number;
  /** How far the hold gesture is (0..1). */
  hold: number;
  calibrating: boolean;
}

export interface MouseIn {
  hand: P3[] | null;
  pose: HandPose | null;
  nose: P3 | null;
  eyes: number | null;
  mouth: number | null;
  game: boolean;
  /** Guest mode or an unknown person (face recognition): nothing may steer. */
  blocked: boolean;
  gesturesOn: boolean;
  now: number;
}

let cfg: MouseCfg = DEFAULT_MOUSE;
const safety = new MouseSafety();
const pointer = new Pointer(cfg);
const finger = new FingerClicks();
const head = new HeadClicks(cfg.click);
const hold = new HoldToggle();
let view: MouseView = { on: false, mode: cfg.mode, supported: null, msg: "", look: "", left: 0, hold: 0, calibrating: false };
const subs = new Set<(v: MouseView) => void>();
let lastTick = 0;
let watchdog = 0;
let inflight = false;
let pending: Pt | null = null;
let lastTip: Pt | null = null;
let pinchOff: Pt | null = null;
let ringLook = "\u0000";
let cal: { mode: MouseMode; cb: (p: Pt | null) => void } | null = null;
let toggling = false;
let snapSent = "";

export const mouseView = () => view;
export function onMouse(f: (v: MouseView) => void): () => void {
  subs.add(f);
  f(view);
  return () => void subs.delete(f);
}
function publish(p: Partial<MouseView>) {
  const next = { ...view, ...p };
  if (Object.keys(p).every((k) => view[k as keyof MouseView] === next[k as keyof MouseView])) return;
  view = next;
  subs.forEach((f) => f(view));
}

export function applyMouse(raw: Record<string, string | undefined>) {
  cfg = decodeMouse(raw);
  pointer.set(cfg);
  head.trigger = cfg.click;
  finger.scrollSpeed = cfg.scrollSpeed;
  if (!safety.on) publish({ mode: cfg.mode });
  // Snap to buttons runs in Rust (camera/snap_live.rs): send its settings when they change.
  const snap = JSON.stringify(snapPayload(cfg));
  if (snap !== snapSent) {
    snapSent = snap;
    void invoke("mouse_snap", { cfg: JSON.parse(snap) }).catch(() => (snapSent = ""));
  }
}
/** Snapping eases the cursor over a few frames: a still hand (inside the dead zone) re-sends its place so it gets there. */
const easing = () => cfg.snap && cfg.snapPull !== "off";
export const mouseCfg = () => cfg;
export const mouseOn = () => safety.on;
/** What the loop must run for a mode: hands for the finger mouse (and the hold gesture that turns it off), the face
 *  mesh for the head mouse. */
export const needsFor = (m: MouseMode) => ({ hands: true, mesh: m === "head" });

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
const loop = () => import("../loop");

export async function checkSupport(): Promise<boolean> {
  if (view.supported === null) {
    const i = await invoke<{ supported: boolean; message: string }>("mouse_info").catch(() => ({ supported: false, message: "" }));
    publish({ supported: !!i.supported });
  }
  return !!view.supported;
}

function say(text: string) {
  void import("../botKit").then((b) => b.botLine(text, "bubble")).catch(() => {});
}

function ring(show: boolean, look = "") {
  if (show && look === ringLook) return;
  ringLook = show ? look : "\u0000";
  void invoke("mouse_ring", { show, state: show ? { ring: { mode: safety.mode, look } } : null }).catch(() => {});
}

/** How to use the mode now, in a line. */
export function howTo(m: MouseMode, c: MouseCfg = cfg): string {
  const off = c.activate === "none" ? "say “mouse mode off”" : `hold ${c.activate === "palm" ? "an open palm" : "a fist"} 2 seconds or say “mouse mode off”`;
  if (m === "finger") return `Point to move, pinch or air tap to click, pinch and hold to drag, thumb to middle finger to right-click, two fingers up to scroll. To stop, ${palmFistOn() ? "hold a fist for a second or say “mouse mode off”" : off}.`;
  const click = c.click === "dwell" ? "hold still to click" : `${CLICK_LABEL[c.click].toLowerCase()} to click, a little longer to right-click`;
  return `Move your head to move the cursor; ${click}. To stop, ${off}.`;
}

/** Turns mouse mode on (`mode` or the setting's). Returns what to tell you. */
export async function startMouse(mode: MouseMode | undefined, source: Source): Promise<string> {
  const m = mode ?? cfg.mode;
  if (safety.on && safety.mode === m) return `${MODE_LABEL[m]} is already on.`;
  const [{ forcedOff, loadCameraSettings }, lp] = await Promise.all([import("../stream"), loop()]);
  const s = await loadCameraSettings();
  const ctx = { forcedOff: forcedOff(), game: !!lp.loopSettings()?.f.game, supported: await checkSupport(), cameraOk: s.when.gestures !== "off" };
  if (safety.on) await stopMouse("button", true);
  if (!safety.turnOn(m, source, Date.now(), ctx)) {
    const why = cantStart(ctx, m);
    publish({ msg: why });
    return why;
  }
  try {
    await invoke("mouse_arm", { on: true });
  } catch (e) {
    safety.turnOff();
    publish({ msg: errText(e) });
    return errText(e);
  }
  pointer.reset();
  finger.reset();
  head.reset();
  lastTick = Date.now();
  hsFlag.mouse = true;
  // The hands on update: the finger mouse reads the pinch like hands on screen (the same points).
  px = m === "finger" ? await import("../handsplus/mouseGlue").catch(() => null) : null;
  await px?.startMousePlus();
  if (px) [finger.closeAt, finger.openAt] = [0.24, 0.4];
  setGate("mouse", (_id, action) => action === "mouseMode");
  await lp.want("mouse", true, needsFor(m));
  ring(true, "");
  window.clearInterval(watchdog);
  // The camera may stop (forced off, an error): without frames, the auto-off still happens.
  watchdog = window.setInterval(() => {
    if (safety.on && Date.now() - lastTick > cfg.autoOffSecs * 1000) void stopMouse("auto");
  }, 1000);
  const msg = `${MODE_LABEL[m]} on.`;
  publish({ on: true, mode: m, msg: `${msg} ${howTo(m)}`, look: "", left: cfg.autoOffSecs });
  say(`${msg} ${source === "voice" ? "" : "Say “mouse mode off” to stop."}`.trim());
  return `${msg} ${howTo(m)}`;
}

/** Turns it off (any held button is let go). */
export async function stopMouse(reason: OffReason, quiet = false): Promise<string> {
  const was = safety.turnOff();
  window.clearInterval(watchdog);
  hsFlag.mouse = false;
  px?.stopMousePlus();
  px = null;
  sendEvs(finger.reset());
  setGate("mouse", null);
  ring(false);
  pending = null;
  pinchOff = null;
  await invoke("mouse_arm", { on: false }).catch(() => {});
  await loop().then((l) => l.want("mouse", false)).catch(() => {});
  const msg = !was ? "Mouse mode is already off." : reason === "auto" ? "Mouse mode off: I couldn't see you for a while." : reason === "forced" ? "Mouse mode off: the camera was turned off." : "Mouse mode off.";
  publish({ on: false, msg: was || !quiet ? msg : view.msg, look: "", left: 0 });
  if (was && !quiet) say(msg);
  return msg;
}

export async function toggleMouse(source: Source, mode?: MouseMode): Promise<string> {
  if (toggling) return "";
  toggling = true;
  try {
    return safety.on && (!mode || mode === safety.mode) ? await stopMouse(source) : await startMouse(mode, source);
  } finally {
    toggling = false;
  }
}

/** The corner calibration listens to the raw point (fingertip or nose) and nothing steers or runs meanwhile.
 *  Returns the function that ends it. */
export async function calibrateFeed(mode: MouseMode, cb: (p: Pt | null) => void): Promise<() => void> {
  if (safety.on) await stopMouse("button", true);
  cal = { mode, cb };
  setGate("mouseCal", () => false);
  publish({ calibrating: true });
  await (await loop()).want("mouseCal", true, needsFor(mode));
  return () => {
    cal = null;
    setGate("mouseCal", null);
    publish({ calibrating: false });
    void loop().then((l) => l.want("mouseCal", false));
  };
}

function move(p: Pt) {
  if (inflight) return void (pending = p);
  inflight = true;
  void invoke<boolean>("mouse_move", { x: p.x, y: p.y })
    .catch((e) => (safety.on ? void stopMouse("error").then(() => publish({ msg: errText(e) })) : undefined))
    .finally(() => {
      inflight = false;
      const n = pending;
      pending = null;
      if (n && safety.on) move(n);
    });
}

function sendEvs(evs: MouseEv[]) {
  for (const e of evs) {
    if (e.kind === "scroll") void invoke("mouse_scroll", { lines: e.lines }).catch(() => {});
    else if (e.kind === "click" || e.kind === "rightClick") void invoke("mouse_button", { button: e.kind === "click" ? "left" : "right", op: "click" }).catch(() => {});
    else void invoke("mouse_button", { button: "left", op: e.kind }).catch(() => {});
  }
}

const mid = (a: P3, b: P3): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The finger mouse steers with the fingertip; while pinched, with the pinch's middle plus where the fingertip was
 *  when the pinch began (the cursor doesn't drop toward the thumb on a click). */
function fingerSteer(h: P3[]): Pt {
  const pinched = finger.state === "pinch" || finger.state === "drag";
  if (!pinched) {
    pinchOff = null;
    lastTip = fingerPoint(h);
    return lastTip;
  }
  const m = mid(h[4], h[8]);
  pinchOff ??= lastTip ? { x: lastTip.x - m.x, y: lastTip.y - m.y } : { x: 0, y: 0 };
  return { x: m.x + pinchOff.x, y: m.y + pinchOff.y };
}

/** One camera frame (the vision loop calls this whenever hands or the face mesh ran). */
export function mouseTick(i: MouseIn) {
  lastTick = i.now;
  if (cal) {
    cal.cb(cal.mode === "finger" ? (i.hand ? fingerPoint(i.hand) : null) : i.nose ? { x: i.nose.x, y: i.nose.y } : null);
    return;
  }
  // The hold gesture (on and off): only while gestures may run, not in games, Try-it, or for a guest / stranger.
  // (Not with the hands on update's palm on / fist off: activate.ts and the finger mouse's own step do that.)
  if (cfg.activate !== "none" && !palmFistOn() && i.gesturesOn && !i.game && !i.blocked && !tryOn()) {
    const want: HandPose = cfg.activate === "palm" ? "palm" : "fist";
    if (hold.update(want, i.pose, i.hand, i.now)) {
      const turningOn = !safety.on;
      // The palm already paused the music on its way to 2 s: put it back the way it was.
      if (turningOn && undoPause(lastRan(), i.now)) void invoke("pc_action", { kind: "media", args: { op: "pause" }, confirmed: true }).catch(() => {});
      void toggleMouse("gesture");
    }
    publish({ hold: Math.round(hold.progress(i.now) * 10) / 10 });
  }
  if (!safety.on) return;
  const mode = safety.mode;
  const seen = mode === "finger" ? !!i.hand : !!i.nose;
  if (safety.tick(seen && !i.blocked, i.now, cfg.autoOffSecs * 1000, i.game)) return void stopMouse("auto");
  publish({ left: seen ? cfg.autoOffSecs : safety.left(i.now, cfg.autoOffSecs * 1000) });
  if (i.game || i.blocked) {
    sendEvs(finger.reset());
    return ring(true, "");
  }
  if (mode === "finger" && px) return fingerPlus(i, px);
  if (mode === "finger") {
    if (!i.hand) {
      sendEvs(finger.update(null, i.now).evs);
      pointer.reset();
      return ring(true, "");
    }
    // The hold gesture's own shape doesn't steer (holding it to turn mouse mode off leaves the cursor alone).
    const holding = cfg.activate !== "none" && i.pose === (cfg.activate === "palm" ? "palm" : "fist");
    const out = finger.update(handInput(i.hand), i.now);
    const at = fingerSteer(i.hand);
    if (!out.freeze && !holding) {
      const p = pointer.update(at, boxFor(cfg, "finger"), i.now) ?? (easing() ? pointer.pos : null);
      if (p) move(p);
    }
    sendEvs(out.evs);
    buzzForMouse(out.evs, i.hand); // smart gloves: click, grab and drop buzz (nothing without a glove)
    return ring(true, out.look);
  }
  if (!i.nose) {
    head.reset();
    pointer.reset();
    return ring(true, "");
  }
  const out = head.update(i.eyes === null || i.mouth === null ? null : { eyes: i.eyes, mouth: i.mouth }, pointer.pos, i.now);
  if (!out.freeze) {
    const p = pointer.update({ x: i.nose.x, y: i.nose.y }, boxFor(cfg, "head"), i.now) ?? (easing() ? pointer.pos : null);
    if (p) move(p);
  }
  sendEvs(out.evs);
  ring(true, out.look);
}

/** The finger mouse with the hands on update: a short loss held, the new gestures, guarded clicks, the stop fist. */
function fingerPlus(i: MouseIn, g: NonNullable<typeof px>) {
  const r = g.mouseStep(i.hand, i.hand ? fingerSteer(i.hand) : null, finger.state === "drag", i.now);
  g.mouseOverlay(i.now);
  if (r.off) return void stopMouse("gesture");
  if (r.fin === null) {
    sendEvs(finger.update(null, i.now).evs);
    pointer.reset();
    return ring(true, "");
  }
  // Taken over mid-pinch (a right-click, a fist…): that pinch never becomes a click.
  if (r.busy && finger.state === "pinch") finger.reset();
  const out = r.fin === "skip" ? { evs: [], freeze: false, look: finger.state === "drag" ? "drag" : "" } : finger.update(r.fin, i.now);
  if (r.steer && !out.freeze && !r.freeze) {
    const p = pointer.update(r.steer, boxFor(cfg, "finger"), i.now) ?? (easing() ? pointer.pos : null);
    if (p) (move(p), g.notePos(p, i.now));
  }
  const evs = out.evs.filter((e) => e.kind !== "click" || g.clickOk(i.now));
  sendEvs(evs);
  if (i.hand) buzzForMouse(evs, i.hand);
  return ring(true, out.look);
}

// Force camera off: mouse mode stops at once.
if (typeof window !== "undefined")
  void import("../stream").then((m) => window.addEventListener(m.FORCE_OFF_EVENT, () => void (safety.on && stopMouse("forced")))).catch(() => {});
