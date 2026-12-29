// Hands on screen: turning it on and off, and what pauses meanwhile (pure; tests/ui/handScreen.test.mjs).
// - On: "hands on" by voice, or both open hands held up about a second (BothPalms; the vision loop watches for it
//   while gestures run and the setting is on).
// - Off: "hands off", or no hands in view for a few seconds (AutoOff).
// - While it's on, every camera gesture pauses (swipes, the points and pinch that move Argus, signs, air drawings)
//   and the finger mouse stops; both come back as they were when it turns off (pauseOthers / restoreOthers).
import { handPose, palmCenter, type HandPose, type P3 } from "../gestures.ts";
import { cameraKey } from "../settings.ts";
import type { FlickSens } from "./flick.ts";
import { decodePlus, DEFAULT_PLUS, type PlusCfg } from "../handsplus/cfg.ts";
import { PalmFist } from "../handsplus/onoff.ts";
import { tryOn } from "../gestureRun.ts";

/** Both open hands held up (palms toward the camera, fingers up) for `holdMs`, roughly still. Fires once per hold;
 *  a short dropout keeps the hold; it fires again only after the hands change. */
export class BothPalms {
  holdMs: number;
  gapMs: number;
  moveMax: number;
  private since = -1;
  private lastAt = -Infinity;
  private at: { x: number; y: number }[] = [];
  private fired = false;

  constructor(holdMs = 1000, gapMs = 250, moveMax = 0.08) {
    this.holdMs = holdMs;
    this.gapMs = gapMs;
    this.moveMax = moveMax;
  }

  progress(now: number): number {
    return this.since < 0 || this.fired ? 0 : Math.min(1, (now - this.since) / this.holdMs);
  }

  update(hands: P3[][], poseOf: (h: P3[]) => HandPose, now: number): boolean {
    const both = hands.length >= 2 && hands.slice(0, 2).every((h) => h.length >= 21 && poseOf(h) === "palm");
    if (!both) {
      if (now - this.lastAt > this.gapMs) {
        this.since = -1;
        this.at = [];
        this.fired = false;
      }
      return false;
    }
    this.lastAt = now;
    const cs = hands.slice(0, 2).map((h) => palmCenter(h));
    // Matched by side (left to right) so the two hands swapping order in the list doesn't look like a move.
    cs.sort((a, b) => a.x - b.x);
    const movedFar = this.at.length === 2 && cs.some((c, i) => Math.hypot(c.x - this.at[i].x, c.y - this.at[i].y) > this.moveMax);
    if (this.since < 0 || movedFar) {
      if (this.fired) return false;
      this.since = now;
      this.at = cs;
      return false;
    }
    if (!this.fired && now - this.since >= this.holdMs) {
      this.fired = true;
      return true;
    }
    return false;
  }
}

/** Off after `ms` without any hand (seconds left for the overlay). */
export class AutoOff {
  private lastSeen = -1;
  reset(now: number) {
    this.lastSeen = now;
  }
  update(seen: boolean, now: number, ms: number): boolean {
    if (this.lastSeen < 0 || seen) this.lastSeen = now;
    return now - this.lastSeen >= ms;
  }
  left(now: number, ms: number): number {
    return Math.max(0, Math.ceil((ms - (now - this.lastSeen)) / 1000));
  }
}

/** What turning it on pauses, and turning it off brings back. */
export interface PauseDeps {
  setGate: (name: string, g: ((id: string, action: string) => boolean) | null) => void;
  mouseOn: () => boolean;
  stopMouse: () => Promise<unknown> | unknown;
  startMouse: () => Promise<unknown> | unknown;
}
export interface Paused {
  mouse: boolean;
}

export const GATE = "handScreen";

/** Pauses every gesture (a gate that lets nothing through) and stops the finger mouse if it was on. */
export async function pauseOthers(d: PauseDeps): Promise<Paused> {
  const mouse = d.mouseOn();
  d.setGate(GATE, () => false);
  if (mouse) await d.stopMouse();
  return { mouse };
}

/** Lifts the gate and turns the finger mouse back on if it was on before. */
export async function restoreOthers(d: PauseDeps, p: Paused | null): Promise<void> {
  d.setGate(GATE, null);
  if (p?.mouse && !d.mouseOn()) await d.startMouse();
}

// ---------- settings ----------

export type HandSize = "small" | "medium" | "large";
export const PALM_PX: Record<HandSize, number> = { small: 70, medium: 95, large: 125 };

export interface HandScreenCfg {
  /** Both open hands held up 1 s turns it on. */
  gesture: boolean;
  /** Off after this many seconds without hands. */
  autoOffSecs: number;
  size: HandSize;
  tap: boolean;
  flick: boolean;
  crush: boolean;
  resize: boolean;
  /** A sideways throw moves a held window to the next monitor. */
  jump: boolean;
  /** The pointer sticks gently to title bars, edges and buttons when slow. */
  sticky: boolean;
  /** How hands follow: "fast" (no acceleration, light smoothing, a small look-ahead) or "steady" (the finger
   *  mouse's own smoothing and acceleration). */
  feel: "fast" | "steady";
  /** Show the speed meter on screen while it's on. */
  meter: boolean;
  /** How easily a flick counts. */
  flickSens: FlickSens;
  /** Flick up maximizes. */
  flickUp: boolean;
  /** Let go on a monitor's top edge, side or corner: full screen, half, quarter. */
  edges: boolean;
  /** A maximized window let go where it was grabbed goes back to full screen. */
  inPlace: boolean;
  /** A quick double pinch on a title bar toggles full screen. */
  dblTitle: boolean;
}

export const DEFAULT_HANDSCREEN: HandScreenCfg = { gesture: true, autoOffSecs: 4, size: "medium", tap: true, flick: true, crush: true, resize: true, jump: true, sticky: true, feel: "fast", meter: false, flickSens: "medium", flickUp: true, edges: true, inPlace: true, dblTitle: true };
export const HS_KEYS = ["gesture", "autoOffSecs", "size", "tap", "flick", "crush", "resize", "jump", "sticky", "feel", "meter", "flickSens", "flickUp", "edges", "inPlace", "dblTitle"] as const;

const flag = (v: string | undefined, d: boolean) => (v === "1" || v === "true" ? true : v === "0" || v === "false" ? false : d);

export function decodeHandScreen(raw: Record<string, string | undefined>): HandScreenCfg {
  const d = DEFAULT_HANDSCREEN;
  const r = (k: string) => raw[cameraKey(`handScreen.${k}`)];
  const n = Number(r("autoOffSecs"));
  const sz = r("size");
  const feel = r("feel");
  const fs = r("flickSens");
  return {
    gesture: flag(r("gesture"), d.gesture),
    autoOffSecs: r("autoOffSecs") && Number.isFinite(n) ? Math.max(2, Math.min(30, n)) : d.autoOffSecs,
    size: sz === "small" || sz === "medium" || sz === "large" ? sz : d.size,
    tap: flag(r("tap"), d.tap),
    flick: flag(r("flick"), d.flick),
    crush: flag(r("crush"), d.crush),
    resize: flag(r("resize"), d.resize),
    jump: flag(r("jump"), d.jump),
    sticky: flag(r("sticky"), d.sticky),
    feel: feel === "fast" || feel === "steady" ? feel : d.feel,
    meter: flag(r("meter"), d.meter),
    flickSens: fs === "low" || fs === "medium" || fs === "high" ? fs : d.flickSens,
    flickUp: flag(r("flickUp"), d.flickUp),
    edges: flag(r("edges"), d.edges),
    inPlace: flag(r("inPlace"), d.inPlace),
    dblTitle: flag(r("dblTitle"), d.dblTitle),
  };
}

// ---------- the vision loop's hook (this module is small; the loop loads it with its settings) ----------

/** What the vision loop needs from the runtime (run.ts binds it when it loads). */
export interface RunHooks {
  on: () => boolean;
  tick: (i: { hands: P3[][]; aspect: number; now: number; game: boolean; blocked: boolean }) => void;
  start: (source: "gesture") => Promise<string>;
}
let hooks: RunHooks | null = null;
export function bindRun(h: RunHooks) {
  hooks = h;
}
/** Hands on screen is on now. */
export const hsOn = () => !!hooks?.on();

const palms = new BothPalms();
let watchOn = DEFAULT_HANDSCREEN.gesture;
/** The hands on update: one open palm held a second starts hands on (the mode its setting picks). */
let plusWatch: PlusCfg = DEFAULT_PLUS;
const palmOn = new PalmFist();

/** The vision loop passes the raw settings when it re-reads them. */
export function applyWatch(raw: Record<string, string | undefined>) {
  watchOn = decodeHandScreen(raw).gesture;
  plusWatch = decodePlus(raw);
}

/** Palm on / fist off is on (the finger mouse's own older 2-second hold then stays out of the way). */
export const palmFistOn = () => plusWatch.palmOn || plusWatch.fistOff;

/** One frame while nothing is on: an open palm (fingers up, facing the camera) held a second, roughly still. */
function palmStep(hands: P3[][], now: number): boolean {
  if (!plusWatch.palmOn) return false;
  const h = hands.find((x) => x.length >= 21);
  return palmOn.update(h ? { pose: handPose(h) === "palm" ? "palm" : "other", palm: palmCenter(h), fistOk: false } : null, false, now) === "on";
}

/** One frame while hands-on mode is off: true when both open hands were held up long enough to turn it on. */
export function watchStep(hands: P3[][], poseOf: (h: P3[]) => HandPose, gesturesOn: boolean, now: number): boolean {
  if (!watchOn || !gesturesOn) return false;
  return palms.update(hands, poseOf, now);
}

export interface LoopIn {
  hands: P3[][];
  aspect: number;
  now: number;
  game: boolean;
  gesturesOn: boolean;
  blocked: boolean;
  mouseOn: boolean;
}

/** One camera frame with hands: the frame goes to the runtime while it's on; otherwise the both-hands gesture is
 *  watched for (not in games, with a guest, or while the finger mouse runs) and turns it on. */
export function loopStep(i: LoopIn) {
  if (hooks?.on()) return hooks.tick(i);
  // Try-it (Camera → Gestures): the hands on gestures are reported too, and nothing starts.
  if (tryOn()) return void import("../handsplus/plusRun").then((m) => m.tryStep(i.hands, i.aspect, i.now)).catch(() => {});
  const ok = !i.game && i.gesturesOn && !i.blocked && !i.mouseOn;
  const palm = ok && palmStep(i.hands, i.now);
  if (palm && plusWatch.palmStarts === "mouse") return void import("../mouse/control").then((c) => c.startMouse(undefined, "gesture")).catch(() => {});
  if (palm || (!i.game && watchStep(i.hands, handPose, ok, i.now)))
    void (hooks ? Promise.resolve(hooks) : import("./run").then(() => hooks)).then((h) => h?.start("gesture")).catch(() => {});
}
