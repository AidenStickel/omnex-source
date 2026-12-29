// Hands on screen, running (main window; loaded on "hands on" or the both-hands gesture, never at start-up). The
// vision loop hands every frame to handTick while it's on: each hand is mapped onto the monitors (geo.ts), the
// engine (engine.ts) decides taps, grabs, resizes, flicks, edge drops and crushes, Rust moves, snaps and closes the
// windows (snapRun.ts for the snaps)
// (src-tauri/src/camera/handscreen.rs) and the click-through overlay that covers every monitor draws the glowing
// hand skeletons (public/hand-screen-overlay.html). While it's on, camera gestures and the finger mouse pause
// (activate.ts). Off: "hands off", no hands for a few seconds, the camera forced off, or a camera game starting.
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import type { P3 } from "../gestures";
import { boxFor, decodeMouse, DEFAULT_MOUSE, type MouseCfg } from "../mouse/mouseCfg";
import { undoPause } from "../mouse/safety";
import { anchorOf, FOUR_DESK, FOUR_MONITORS, HandMapper, skeleton, toUnit, type Rect } from "./geo";
import { CALM } from "./adapt";
import { handInputs, type TrackedHand } from "./inputs";
import { PinchFilter } from "./pinch";
import { Speeds } from "./sticky";
import { restoreCalls, UndoList } from "./undo";
import { clearPersonal, HandSetup, loadPersonal, savePersonal, type Personal } from "./setup";
import { Meter, meterText, saveSession } from "./meter";
import { tune } from "../../companion/tune";
import { DEFAULT_ENGINE, HandScreenEngine, type HandIn, type HandView, type Op, type Win } from "./engine";
import { AutoOff, bindRun, decodeHandScreen, DEFAULT_HANDSCREEN, PALM_PX, pauseOthers, restoreOthers, type HandScreenCfg, type PauseDeps, type Paused } from "./activate";
import { askText, UnsavedAsk } from "./ask";
import { hsFlag } from "./flag";
import { dragCfg, lastPlan } from "./speed";
import { FpsGovernor, fpsLine, fpsNote, setHsFpsCap, FPS_HIGH } from "./fps60";
import type { Pt } from "../mouse/pointer";
import { notePoint } from "./pointed";
import { FLICK_SENS } from "./flick";
import type { SnapKind } from "./snapzone";
import { overlayParts, runMinimize, runSnap, snapHeld, track } from "./snapRun";

export type HsSource = "voice" | "gesture" | "button";
export type HsOff = HsSource | "auto" | "forced" | "game";
export interface HsView {
  on: boolean;
  msg: string;
  /** Seconds before it turns off by itself (no hands in view). */
  left: number;
  /** Hands in view now. */
  hands: number;
  /** The camera's real frame rate, the checks a second and the cap now (60, or 30 after a drop): one line. */
  fps: string;
}

export interface TickIn {
  hands: P3[][];
  aspect: number;
  now: number;
  game: boolean;
  /** Guest mode or an unknown person: nothing may steer. */
  blocked: boolean;
}

let on = false;
let starting = false;
let cfg: HandScreenCfg = DEFAULT_HANDSCREEN;
let mouse: MouseCfg = DEFAULT_MOUSE;
let desk: Rect = FOUR_DESK;
let screens: Rect[] = FOUR_MONITORS;
/** The screens' work areas (the taskbar left out): edge drops fill these. */
let work: Rect[] = [];
let engine: HandScreenEngine | null = null;
let mapper: HandMapper | null = null;
const pinches = new PinchFilter();
const speeds = new Speeds();
/** Where windows were, for "put it back" (kept after hands off). */
const undos = new UndoList();
/** This person's own pinch points and reach (setup.ts), and the setup under way. */
let personal: Personal | null = null;
let setup: { run: HandSetup; step: number; spoken: boolean } | null = null;
let paused: Paused | null = null;
let deps: PauseDeps | null = null;
const auto = new AutoOff();
/** The speed meter of the session under way (meter.ts). */
let meter: Meter | null = null;
let meterLine = "";
let meterAt = 0;
let stopFrames: (() => void) | null = null;
/** The camera settings' graphics choice ("camera first" puts every model on the graphics card). */
let gpuFirst = false;
let watchdog = 0;
let lastTick = 0;
let ask: { win: Win; a: UnsavedAsk } | null = null;
let card: { text: string; at: Pt; until: number } | null = null;
let view: HsView = { on: false, msg: "", left: 0, hands: 0, fps: "" };
const gov = new FpsGovernor();
/** The camera was asked for 50 fps or more (Frame rate 60). */
let want60 = false;
let fpsAt = 0;
const subs = new Set<(v: HsView) => void>();
/** Spotify with your hands (pinch-and-turn volume, flick to skip): loaded when hands on screen starts. */
let music: typeof import("../../spotify/handsRt") | null = null;
/** The hands on update (right-click, scroll, air tap, zoom, shortcuts, desktops, Alt-Tab, media, moves, dictation,
 *  the click guard, the stop fist, hints): ../handsplus/screenGlue.ts, loaded when it starts. */
let plus: typeof import("../handsplus/screenGlue") | null = null;

export const handScreenOn = () => on;
export const handScreenView = () => view;
export function onHandScreen(f: (v: HsView) => void): () => void {
  subs.add(f);
  f(view);
  return () => void subs.delete(f);
}
function publish(p: Partial<HsView>) {
  const next = { ...view, ...p };
  if (Object.keys(p).every((k) => view[k as keyof HsView] === next[k as keyof HsView])) return;
  view = next;
  subs.forEach((f) => f(view));
}

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
const say = (text: string, mode: "voice" | "bubble" = "bubble") => void import("../botKit").then((b) => b.botLine(text, mode)).catch(() => {});
const short = (t: string) => (t.length > 40 ? `${t.slice(0, 39)}…` : t) || "That window";
const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
/** The main monitor's middle (the one holding 0, 0), for messages without a window. */
const mainMid = (): Pt => center(screens.find((s) => s.x <= 0 && s.y <= 0 && s.x + s.w > 0 && s.y + s.h > 0) ?? desk);
function note(text: string, at: Pt = mainMid(), ms = 2500) {
  card = { text, at, until: performance.now() + ms };
  publish({ msg: text });
}

// ---------- "put it back": how recent ----------

function handChanged() {
  hsFlag.undo = undos.size > 0;
  hsFlag.handAt = Date.now();
}

let watching = false;
/** Notes when voice control does something it can undo itself: that is then what "put it back" means. */
async function watchVoice() {
  if (watching) return;
  watching = true;
  const c = (await import("../../../components/VoiceControl")).voiceController();
  const top = (log: { id: number }[]) => log.reduce((m, e) => Math.max(m, e.id), 0);
  let last = top(c.ui.log);
  c.subscribe((u) => {
    if (top(u.log) <= last) return;
    last = top(u.log);
    hsFlag.voiceAt = Date.now();
  });
}

// ---------- hover lookups (about 10 a second per hand, never while it holds something) ----------

/** Hands that held a window at the last check. */
const held = new Set<number>();
const hover = new Map<number, { win: Win | null; at: number; busy: boolean }>();
function hoverFor(id: number, p: Pt, now: number): Win | null {
  let h = hover.get(id);
  if (!h) hover.set(id, (h = { win: null, at: -Infinity, busy: false }));
  if (!h.busy && now - h.at >= 100 && !engine?.holding(id)) {
    h.busy = true;
    h.at = now;
    const e = h;
    void invoke<Win | null>("handscreen_at", { x: Math.round(p.x), y: Math.round(p.y) })
      .then((w) => void (e.win = w ?? null))
      .catch(() => void (e.win = null))
      .finally(() => void (e.busy = false));
  }
  return h.win;
}

// ---------- doing what the engine says ----------

const placing = new Map<number, { busy: boolean; next: { rect: Rect; size: boolean } | null }>();
/** Each window's grab or move still on its way: a snap or minimize waits for it (and drops a waiting move). */
const inflight = new Map<number, Promise<unknown>>();
function settled(id: number): Promise<unknown> {
  const p = placing.get(id);
  if (p) p.next = null;
  return inflight.get(id) ?? Promise.resolve();
}
const waitGrab = new Set<number>();
const refused = new Set<number>();

function place(id: number, rect: Rect, size: boolean) {
  if (waitGrab.has(id) || refused.has(id)) return;
  let p = placing.get(id);
  if (!p) placing.set(id, (p = { busy: false, next: null }));
  if (p.busy) return void (p.next = { rect, size });
  p.busy = true;
  const q = p;
  const pr = invoke("handscreen_place", { id, x: rect.x, y: rect.y, w: rect.w, h: rect.h, size })
    .catch((e) => {
      refused.add(id);
      note(errText(e));
    })
    .finally(() => {
      q.busy = false;
      const n = q.next;
      q.next = null;
      if (n && on) place(id, n.rect, n.size);
    });
  inflight.set(id, pr);
}

/** Real-mouse steps (tap, tab drags) run one after another; a waiting drag is replaced by a newer one. */
const inputs: { op: string; at: Pt }[] = [];
let inputBusy = false;
function input(op: string, at: Pt) {
  const last = inputs[inputs.length - 1];
  if (op === "drag" && last?.op === "drag") last.at = at;
  else inputs.push({ op, at });
  if (!inputBusy) void pump();
}
async function pump() {
  inputBusy = true;
  while (inputs.length) {
    const s = inputs.shift()!;
    await invoke("handscreen_input", { op: s.op === "drag" ? "move" : s.op, x: Math.round(s.at.x), y: Math.round(s.at.y) }).catch(() => {});
  }
  inputBusy = false;
}

async function closeWin(win: Win, mode: "close" | "save") {
  const r = await invoke<{ closed: number; asking: string[] }>("voice3_close", { ids: [win.id], mode }).catch((e) => {
    note(errText(e), center(win));
    return null;
  });
  if (!r) return;
  if (r.closed) {
    undos.closed(win);
    handChanged();
  }
  note(r.closed ? `Closed ${short(win.title)}.` : r.asking.length ? `${short(win.title)} is asking whether to save.` : "That window didn't close.", center(win), 2200);
}

/** Lets go of anything held (a guest, the camera stalled, a question on screen). */
function letGo(now: number) {
  for (const op of engine?.release() ?? []) runOp(op, now);
}

function crush(win: Win, now: number) {
  if (win.unsaved) {
    // The engine waits during the question: nothing may stay held.
    letGo(now);
    ask = { win, a: new UnsavedAsk(now) };
    const t = askText(win.title);
    note(t, center(win), 9000);
    say(t, "voice");
    return;
  }
  void closeWin(win, "close");
}

function runOp(op: Op, now: number) {
  undos.note(op);
  track(op);
  hsFlag.undo = undos.size > 0;
  if (op.op === "place" || op.op === "minimize" || op.op === "snap") handChanged();
  switch (op.op) {
    case "place":
      return place(op.id, op.rect, op.size);
    case "grab":
      waitGrab.add(op.id);
      refused.delete(op.id);
      inflight.set(op.id, invoke<Rect | null>("handscreen_grab", { id: op.id, x: Math.round(op.at.x), y: Math.round(op.at.y) })
        .then((r) => {
          if (r) engine?.rebase(op.id, r);
          else {
            refused.add(op.id);
            undos.forget(op.id);
          }
        })
        .catch((e) => {
          refused.add(op.id);
          undos.forget(op.id);
          note(errText(e));
        })
        .finally(() => waitGrab.delete(op.id)));
      return;
    case "minimize":
      return runMinimize(op, (t) => note(t), settled(op.id));
    case "snap":
      return runSnap(op, (t) => note(t), settled(op.id));
    case "crush":
      return crush(op.win, now);
    case "click":
    case "down":
    case "drag":
    case "up":
      return input(op.op === "down" && plus ? plus.downWord() : op.op, op.at);
  }
}

// ---------- "put it back" ----------

/** The last window a hand moved, resized, threw or flicked goes back where it was. */
export async function undoHand(): Promise<string> {
  letGo(Date.now());
  const d = undos.take();
  hsFlag.undo = undos.size > 0;
  if (!d) return "There's nothing to put back.";
  let msg = `Put ${short(d.title)} back.`;
  if (d.what === "closed") msg = `I can't bring ${short(d.title)} back: a closed window can't be undone.`;
  else
    try {
      for (const [cmd, args] of restoreCalls(d)) await invoke(cmd, args);
    } catch (e) {
      msg = errText(e);
    }
  hover.clear();
  if (on) note(msg, center(d.rect), 2500);
  else publish({ msg });
  return msg;
}

/** "Maximize", "half left", "half right", "restore" by voice: the window a hand holds or just held. */
export async function snapHeldWindow(kind: SnapKind | "restore"): Promise<string> {
  if (!on || !engine) return "Hands on screen is off.";
  const e = engine;
  const msg = await snapHeld(kind, screens, work, (id) => (e.drop(id), settled(id)));
  hover.clear();
  publish({ msg });
  return msg;
}

// ---------- the overlay ----------

let lastFrame = 0;
let lastJson = "";
let frameBusy = false;
let frameNext: unknown = null;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const unitRect = (r: Rect) => {
  const a = toUnit(desk, { x: r.x, y: r.y });
  return { x: r4(a.x), y: r4(a.y), w: r4(r.w / desk.w), h: r4(r.h / desk.h) };
};

function sendFrame(state: unknown) {
  if (frameBusy) return void (frameNext = state);
  frameBusy = true;
  const t0 = performance.now();
  void invoke("handscreen_frame", { state })
    .then(() => meter?.drawn(performance.now() - t0))
    .catch(() => {})
    .finally(() => {
      frameBusy = false;
      const n = frameNext;
      frameNext = null;
      if (n && on) sendFrame(n);
    });
}

function frame(skel: { id: number; pts: Pt[] }[], views: HandView[], now: number, left: number) {
  // Every check is drawn (they are at most 30 a second; the overlay fills in between them).
  if (now - lastFrame < 12) return;
  const h = skel.map((s) => {
    const v = views.find((x) => x.id === s.id);
    return { i: s.id, p: s.pts.flatMap((q) => [r4((q.x - desk.x) / desk.w), r4((q.y - desk.y) / desk.h)]), s: v?.state ?? "idle", g: v ? Math.round(v.prog * 100) / 100 : 0, f: v?.flash ? 1 : 0 };
  });
  const seen = new Set<string>();
  const w = views
    .filter((v) => v.win)
    .map((v) => ({ ...unitRect(v.win!), i: v.id, k: v.lost ? "lost" : v.state === "grab" || v.state === "resize" ? "grab" : v.state === "fist" ? "fist" : "hover" }))
    .filter((r) => {
      const k = `${r.x},${r.y},${r.w},${r.h}`;
      return seen.has(k) ? false : (seen.add(k), true);
    });
  const live = card && performance.now() < card.until ? card : null;
  const c = live ? { m: live.text, ...(() => { const u = toUnit(desk, live.at); return { x: r4(u.x), y: r4(u.y) }; })() } : null;
  // The meter sits at the main monitor's bottom left.
  const main = screens.find((s) => s.x <= 0 && s.y <= 0 && s.x + s.w > 0 && s.y + s.h > 0) ?? desk;
  const at = toUnit(desk, { x: main.x, y: main.y + main.h });
  const m = cfg.meter && meterLine ? { t: meterLine, x: r4(at.x), y: r4(at.y) } : null;
  const { p, fx } = overlayParts(views, unitRect);
  const unit = (q: Pt) => { const u = toUnit(desk, q); return { x: r4(u.x), y: r4(u.y) }; };
  // The hints panel sits at the main monitor's top right.
  const x = plus ? { ...plus.plusOverlay(cfg.crush, unit), a: unit({ x: main.x + main.w, y: main.y }) } : null;
  const state = { h, w: [...w, ...fx], c, n: left, m, p, x };
  const json = JSON.stringify(state);
  if (json === lastJson) return;
  lastJson = json;
  lastFrame = now;
  sendFrame(state);
}

// ---------- the speed meter ----------

/** Counts the camera's own pictures (how old each is, how many no check looked at), where the browser says. */
async function watchCamera(m: Meter): Promise<() => void> {
  const video = (await import("../loop")).liveVideo();
  if (!video || typeof video.requestVideoFrameCallback !== "function") return () => {};
  let id = 0;
  const next = (now: number, f: VideoFrameCallbackMetadata) => {
    m.cameraFrame(f.captureTime ?? f.receiveTime ?? now, f.presentedFrames);
    id = video.requestVideoFrameCallback(next);
  };
  id = video.requestVideoFrameCallback(next);
  return () => video.cancelVideoFrameCallback(id);
}

/** One check's times; `began` is when the loop started it (ms since 1970). */
function measure(m: Meter, began: number, entered: number, wall: number) {
  const gpu = (lastPlan()?.gpuHands ?? true) ? !!tune("track.gpuHands") || gpuFirst : gpuFirst;
  const done = performance.now();
  m.check({ at: entered, trackMs: Math.max(0, wall - began), engineMs: done - entered }, gpu);
  // 60 fps when it keeps up, else 30 by itself (fps60.ts), and the real rates in the status line.
  const g = gov.update({ now: done, wantHigh: want60, camFps: m.camFpsNow(), checkMs: Math.max(0, wall - began) + (done - entered) });
  setHsFpsCap(g.cap);
  if (g.changed) note(fpsNote(g, done), mainMid(), 4500);
  if (done - fpsAt > 1000) {
    fpsAt = done;
    publish({ fps: fpsLine(m.camFpsNow(), m.perSecNow(), g.cap) });
  }
  if (cfg.meter && done - meterAt > 500) {
    meterAt = done;
    meterLine = meterText(m.summary(Date.now()), m.perSecNow());
  }
}

function endMeter() {
  stopFrames?.();
  stopFrames = null;
  if (meter) saveSession(meter.summary(Date.now()));
  meter = null;
  meterLine = "";
}

// ---------- this person's hands (setup.ts) ----------

/** The part of the picture that reaches the desk, and how much it is stretched: your own reach needs no speed. */
const reach = () => (personal?.box ? { box: personal.box, speed: 1 } : { box: boxFor(mouse, "finger"), speed: mouse.speed });

/** A mapper and engine points for the settings and this person's setup. */
function applyHands() {
  // Its own follow settings (speed.ts): "fast" drags without acceleration, with light smoothing and a small
  // look-ahead, and sits steady while the hand is still (adapt.ts); "steady" keeps the finger mouse's.
  const pc = { speed: reach().speed, smoothing: mouse.smoothing, accel: mouse.accel, deadZone: mouse.deadZone };
  mapper = new HandMapper(dragCfg(pc, cfg.feel), cfg.feel === "fast", cfg.feel === "fast" ? CALM : null);
  if (engine) engine.cfg = { ...engine.cfg, closeAt: personal?.closeAt ?? DEFAULT_ENGINE.closeAt, openAt: personal?.openAt ?? DEFAULT_ENGINE.openAt };
}

/** "Set up my hands" (voice or the panel): turns hands on screen on if needed, then runs the 30-second setup. */
export async function setupHands(source: HsSource): Promise<string> {
  if (!on) {
    const msg = await startHandScreen(source);
    if (!on) return msg;
  }
  letGo(Date.now());
  setup = { run: new HandSetup(boxFor(mouse, "finger"), personal), step: -1, spoken: source === "voice" };
  return "Let's set up your hands. It takes half a minute.";
}

export function resetHands(): string {
  clearPersonal();
  personal = null;
  setup = null;
  if (on) applyHands();
  const msg = "Your hand setup is cleared: back to the standard pinch and reach.";
  publish({ msg });
  return msg;
}

function setupTick(main: { pinch: number; at: Pt } | null, now: number) {
  const s = setup!;
  const r = s.run.update(main, now);
  const text = r.result === undefined ? `${r.say} (${r.left} s)` : r.say;
  note(text, mainMid(), r.result === undefined ? 1500 : 5000);
  if (r.step !== s.step) say(r.say, s.spoken ? "voice" : "bubble");
  s.step = r.step;
  if (r.result === undefined) return;
  setup = null;
  if (!r.result) return;
  personal = r.result;
  savePersonal(personal);
  applyHands();
}

// ---------- on and off ----------

export async function startHandScreen(source: HsSource): Promise<string> {
  if (on) return "Hands on screen is already on.";
  if (starting) return "";
  starting = true;
  if (!music) void import("../../spotify/handsRt").then((m) => (music = m)).catch(() => {});
  try {
    const [stream, lp, gr, mc] = await Promise.all([import("../stream"), import("../loop"), import("../gestureRun"), import("../mouse/control")]);
    if (lp.loopSettings()?.f.game) return "Not during a camera game.";
    // Turning on also turns the camera back on after a force-off (like "turn on the camera").
    if (stream.forcedOff()) stream.allowAgain();
    const info = await invoke<{ supported: boolean; desk: Rect | null; screens: Rect[]; work?: Rect[] }>("mouse_info").catch(() => null);
    if (!info?.supported) {
      publish({ msg: "Hands on screen works on Windows and Mac for now." });
      return "Hands on screen works on Windows and Mac for now.";
    }
    desk = info.desk ?? FOUR_DESK;
    screens = info.screens?.length ? info.screens : FOUR_MONITORS;
    work = info.work ?? [];
    const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
    cfg = decodeHandScreen(raw);
    mouse = decodeMouse(raw);
    const { flickUp, edges, inPlace, dblTitle } = cfg;
    engine = new HandScreenEngine(desk, { ...DEFAULT_ENGINE, ...FLICK_SENS[cfg.flickSens], tap: cfg.tap, flick: cfg.flick, crush: cfg.crush, resize: cfg.resize, jump: cfg.jump, sticky: cfg.sticky, flickUp, edges, inPlace, dblTitle });
    engine.screens = screens;
    engine.work = work;
    plus = await import("../handsplus/screenGlue").catch(() => null);
    await plus?.startPlus();
    personal = loadPersonal();
    setup = null;
    applyHands();
    gpuFirst = raw["camera.gpu"] === "camera";
    want60 = Number(raw["camera.fps"]) >= 50;
    gov.reset();
    setHsFpsCap(FPS_HIGH);
    deps = { setGate: gr.setGate, mouseOn: mc.mouseOn, stopMouse: () => mc.stopMouse("button", true), startMouse: () => mc.startMouse(undefined, "button") };
    paused = await pauseOthers(deps);
    // The open palms on the way to the gesture may have paused the music: put it back.
    if (source === "gesture" && undoPause(gr.lastRan(), Date.now(), 1000)) void invoke("pc_action", { kind: "media", args: { op: "pause" }, confirmed: true }).catch(() => {});
    try {
      await invoke("handscreen_arm", { on: true });
      await invoke("handscreen_overlay", { show: true });
    } catch (e) {
      await restoreOthers(deps, paused);
      publish({ msg: errText(e) });
      return errText(e);
    }
    on = true;
    hsFlag.on = true;
    lastTick = performance.now();
    auto.reset(Date.now());
    hover.clear();
    held.clear();
    refused.clear();
    pinches.reset();
    void watchVoice().catch(() => (watching = false));
    lastJson = "";
    await lp.want("handscreen", true, { hands: true });
    const m = (meter = new Meter(performance.now()));
    void watchCamera(m)
      .then((stop) => void (meter === m ? (stopFrames = stop) : stop()))
      .catch(() => {});
    window.clearInterval(watchdog);
    // Without camera frames (the camera stopped) nothing stays held, and it still turns off by itself.
    watchdog = window.setInterval(() => {
      if (!on) return;
      const quiet = performance.now() - lastTick;
      if (quiet > DEFAULT_ENGINE.holdMs + 500) letGo(Date.now());
      if (quiet > cfg.autoOffSecs * 1000 + 1500) void stopHandScreen("auto");
    }, 250);
    const how = "Pinch to grab, a quick pinch or an air tap clicks, a fist closes a window. The hints panel shows the rest. Say “hands off” or hold a fist on the taskbar to stop.";
    note(`Hands on. ${how}`, mainMid(), 3500);
    publish({ on: true, left: cfg.autoOffSecs });
    if (source !== "voice") say("Hands on.");
    return `Hands on. ${how}`;
  } finally {
    starting = false;
  }
}

export async function stopHandScreen(reason: HsOff): Promise<string> {
  if (!on) return "Hands on screen is already off.";
  on = false;
  hsFlag.on = false;
  window.clearInterval(watchdog);
  endMeter();
  for (const op of engine?.end() ?? []) if (op.op === "up") input("up", op.at);
  plus?.stopPlus();
  ask = null;
  setup = null;
  card = null;
  await invoke("handscreen_arm", { on: false }).catch(() => {});
  await invoke("handscreen_overlay", { show: false }).catch(() => {});
  if (deps) await restoreOthers(deps, paused).catch(() => {});
  paused = null;
  mapper?.reset();
  await import("../loop").then((l) => l.want("handscreen", false)).catch(() => {});
  const msg = reason === "auto" ? "Hands off: I couldn't see your hands for a few seconds." : reason === "forced" ? "Hands off: the camera was turned off." : reason === "game" ? "Hands off for the camera game." : "Hands off.";
  publish({ on: false, msg, left: 0, hands: 0, fps: "" });
  if (reason !== "voice") say(msg);
  return msg;
}

export const toggleHandScreen = (source: HsSource) => (on ? stopHandScreen(source) : startHandScreen(source));

// ---------- every camera frame ----------

export function handTick(i: TickIn) {
  if (!on || !engine || !mapper) return;
  const wall = Date.now();
  lastTick = performance.now();
  const entered = lastTick;
  if (i.game) return void stopHandScreen("game");
  const hands = i.blocked ? [] : i.hands.filter((h) => h.length >= 21).slice(0, 2);
  music?.handsTick(hands, i.now);
  const offMs = cfg.autoOffSecs * 1000;
  // The setup runs its own half minute, hand in view or not.
  if (auto.update(hands.length > 0 || !!setup, i.now, offMs)) return void stopHandScreen("auto");
  const { box, speed } = reach();
  // A guest or an unknown person: let go at once.
  if (i.blocked) letGo(i.now);
  const ins: HandIn[] = [];
  const skel: { id: number; pts: Pt[] }[] = [];
  const ctx = { mapper, box, speed, desk, now: i.now, hover: (id: number, at: Pt) => hoverFor(id, at, i.now), pinch: pinches, aspect: i.aspect, sticky: cfg.sticky ? speeds : null };
  const xs = handInputs(hands as TrackedHand[], ctx);
  for (const x of xs) {
    ins.push(x.in);
    skel.push({ id: x.in.id, pts: skeleton(x.h, engine.holding(x.in.id) ? x.in.at : (x.in.aim ?? x.in.at), box, PALM_PX[cfg.size], i.aspect) });
  }
  mapper.forget(i.now);
  // Where the first hand points, for Argus's "what's that" / "put that there" (brain part 2, Task 7).
  if (ins[0]) notePoint((ins[0].aim ?? ins[0].at).x, (ins[0].aim ?? ins[0].at).y, wall);
  let views: HandView[];
  if (setup) {
    const h = i.blocked ? undefined : (hands[0] as TrackedHand | undefined);
    setupTick(h && ins[0] ? { pinch: ins[0].pinch, at: anchorOf(h) } : null, i.now);
    views = ins.map((h) => ({ id: h.id, state: h.pinch < engine!.cfg.closeAt ? "pinch" : "idle", prog: 0, win: null, flash: false }));
  } else if (ask) {
    // The unsaved-work question: the first hand answers; windows wait meanwhile.
    const ans = ask.a.update(ins[0]?.pose ?? null, i.now);
    const w = ask.win;
    views = ins.map((h) => ({ id: h.id, state: "idle", prog: 0, win: w, flash: false }));
    if (ans) {
      ask = null;
      if (ans === "cancel") note("Okay, nothing was closed.", center(w), 1800);
      else void closeWin(w, ans);
    }
  } else {
    // The hands on update decides first (it may take a hand over, or the stop fist was held).
    const pl = plus?.plusBefore(xs, engine, i.now, i.aspect);
    if (pl?.off) return void stopHandScreen("gesture");
    const out = engine.step(pl?.ins ?? ins, i.now);
    for (const op of plus ? plus.plusOps(out.ops, i.now) : out.ops) runOp(op, i.now);
    views = out.views;
    // A window was just let go: what was under each hand before the hold is out of date.
    for (const id of held) if (!engine.holding(id)) (held.delete(id), hover.clear());
    for (const x of ins) if (engine.holding(x.id)) (held.add(x.id), (hsFlag.heldAt = Date.now()));
  }
  publish({ hands: ins.length, left: ins.length ? cfg.autoOffSecs : auto.left(i.now, offMs) });
  frame(skel, views, i.now, ins.length ? 0 : auto.left(i.now, offMs));
  if (meter) measure(meter, lastPlan()?.now ?? i.now, entered, wall);
}

// Force camera off: hands on screen stops at once.
if (typeof window !== "undefined")
  void import("../stream").then((m) => window.addEventListener(m.FORCE_OFF_EVENT, () => void (on && stopHandScreen("forced")))).catch(() => {});

// The vision loop reaches the runtime through activate.ts (loaded with its settings).
bindRun({ on: handScreenOn, tick: handTick, start: startHandScreen });
