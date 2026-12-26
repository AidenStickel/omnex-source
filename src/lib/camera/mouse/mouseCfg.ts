// Camera: the hands-free mouse's settings (spec 2026-12-26-camera-companion-next.md, row 2: "both, switchable"). Raw
// `camera.mouse.*` keys like settings.ts; the two calibrations belong to this computer's camera, so they are
// `device.` keys (never synced). Pure: tests/ui/cameraMouse.test.mjs.
import { cameraKey } from "../settings.ts";

/** Finger mouse (point to move, pinch to click) or head mouse (the nose moves the cursor, a blink or the mouth clicks). */
export type MouseMode = "finger" | "head";
/** What clicks with the head mouse. A long blink by default: ordinary blinks and talking don't click. */
export type ClickTrigger = "longBlink" | "blink" | "mouth" | "dwell";
/** The gesture that turns mouse mode on and off: an open palm or a fist held 2 s, or none (voice and buttons only). */
export type Activate = "palm" | "fist" | "none";

/** Where on the camera picture the screen's left / top (x0, y0) and right / bottom (x1, y1) edges are. x0 > x1 is
 *  normal: the picture mirrors you, so pointing at the screen's left puts your hand on the picture's right. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface MouseCfg {
  /** The mode "mouse mode on" (the gesture, a button or the voice) starts. */
  mode: MouseMode;
  /** 0.5..3: higher reaches the screen's edges with a smaller move. */
  speed: number;
  /** 0..1: higher = steadier, a little more lag. */
  smoothing: number;
  /** 0..2: 0 = the cursor follows one to one; higher = slow moves are extra precise, fast moves still go far. */
  accel: number;
  /** Moves smaller than this part of the screen are ignored (holding still really holds still). */
  deadZone: number;
  click: ClickTrigger;
  activate: Activate;
  /** Mouse mode turns off after this many seconds without your hand (finger) or face (head). */
  autoOffSecs: number;
  /** Two-finger scrolling speed. */
  scrollSpeed: number;
  calFinger: Box | null;
  calHead: Box | null;
}

export const DEFAULT_MOUSE: MouseCfg = {
  mode: "finger",
  speed: 1.2,
  smoothing: 0.5,
  accel: 1,
  deadZone: 0.003,
  click: "longBlink",
  activate: "palm",
  autoOffSecs: 10,
  scrollSpeed: 1,
  calFinger: null,
  calHead: null,
};

/** Before the corners are calibrated: the middle of the picture for a hand, a small box around the nose for the head. */
export const DEFAULT_BOX: Record<MouseMode, Box> = {
  finger: { x0: 0.78, y0: 0.2, x1: 0.22, y1: 0.72 },
  head: { x0: 0.57, y0: 0.4, x1: 0.43, y1: 0.56 },
};

export const MODE_LABEL: Record<MouseMode, string> = { finger: "Finger mouse", head: "Head mouse" };
export const CLICK_LABEL: Record<ClickTrigger, string> = { longBlink: "Long blink", blink: "Blink", mouth: "Open your mouth", dwell: "Hold still (dwell)" };
export const ACTIVATE_LABEL: Record<Activate, string> = { palm: "Open palm held 2 s", fist: "Fist held 2 s", none: "No gesture (voice and buttons only)" };

/** The keys that stay on this computer (cameraKey turns them into `device.camera.…`). */
export const MOUSE_DEVICE_KEYS = ["mouse.calFinger", "mouse.calHead"];

const num = (v: string | undefined, d: number, lo: number, hi: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const pick = <T extends string>(v: string | undefined, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** A usable calibration box, or null (missing, broken or too small to steer with). */
export function boxOf(v: string | undefined): Box | null {
  if (!v) return null;
  try {
    const o = JSON.parse(v);
    const ok = o && ["x0", "y0", "x1", "y1"].every((k) => typeof o[k] === "number" && Number.isFinite(o[k]) && o[k] >= -0.5 && o[k] <= 1.5);
    if (!ok || Math.abs(o.x1 - o.x0) < 0.02 || Math.abs(o.y1 - o.y0) < 0.02) return null;
    return { x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1 };
  } catch {
    return null;
  }
}

export function decodeMouse(raw: Record<string, string | undefined>): MouseCfg {
  const d = DEFAULT_MOUSE;
  const r = (k: string) => raw[cameraKey(`mouse.${k}`)];
  return {
    mode: pick(r("mode"), ["finger", "head"] as const, d.mode),
    speed: num(r("speed"), d.speed, 0.5, 3),
    smoothing: num(r("smoothing"), d.smoothing, 0, 1),
    accel: num(r("accel"), d.accel, 0, 2),
    deadZone: num(r("deadZone"), d.deadZone, 0, 0.02),
    click: pick(r("click"), ["longBlink", "blink", "mouth", "dwell"] as const, d.click),
    activate: pick(r("activate"), ["palm", "fist", "none"] as const, d.activate),
    autoOffSecs: num(r("autoOffSecs"), d.autoOffSecs, 3, 120),
    scrollSpeed: num(r("scrollSpeed"), d.scrollSpeed, 0.2, 3),
    calFinger: boxOf(r("calFinger")),
    calHead: boxOf(r("calHead")),
  };
}

/** The box a mode steers with: its calibration, else the default. */
export const boxFor = (c: MouseCfg, mode: MouseMode): Box => (mode === "finger" ? c.calFinger : c.calHead) ?? DEFAULT_BOX[mode];
