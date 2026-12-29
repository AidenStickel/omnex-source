// Camera: the hands-free mouse's on / off safety rules (owner: "turned on by gesture or voice so it never grabs the
// mouse by surprise"). It turns on only by something you do on purpose (the hold gesture, a voice phrase, a button
// or a gesture you gave the "Mouse mode" action), never while the camera is forced off, during a camera game or on
// a system that can't move the cursor. It turns off the same ways and after a few seconds with no hand (finger
// mouse) or no face (head mouse). While it's on, every other gesture pauses. Pure: tests/ui/cameraMouse.test.mjs.
import type { HandPose, P3 } from "../gestures.ts";
import { palmCenter } from "../gestures.ts";
import type { MouseMode } from "./mouseCfg.ts";

/** Things that can turn mouse mode on: all of them are something you do on purpose. */
export type Source = "gesture" | "voice" | "button" | "action";
export const SOURCES: Source[] = ["gesture", "voice", "button", "action"];
export type OffReason = Source | "auto" | "forced" | "error";

export interface StartCtx {
  forcedOff: boolean;
  game: boolean;
  supported: boolean;
  /** The camera may watch your hands and face (Gestures aren't set to Off). */
  cameraOk: boolean;
}

/** Why mouse mode can't start now, in plain words ("" = it can). */
export function cantStart(c: StartCtx, mode: MouseMode): string {
  if (!c.supported) return "The hands-free mouse works on Windows and Mac for now. It isn't supported on this OS yet.";
  if (c.forcedOff) return "The camera is forced off. Press “Turn camera on” on the Camera page first.";
  if (c.game) return "A camera game is running. Mouse mode can start when it ends.";
  if (!c.cameraOk) return `Gestures are off, so the camera can't watch for the ${mode} mouse. Turn Gestures on in Camera, Gestures.`;
  return "";
}

export class MouseSafety {
  on = false;
  mode: MouseMode = "finger";
  since = 0;
  private lastSeen = 0;

  /** Turns on for an explicit source; false (and nothing changes) when it can't. */
  turnOn(mode: MouseMode, source: Source, now: number, ctx: StartCtx): boolean {
    if (!SOURCES.includes(source) || cantStart(ctx, mode)) return false;
    this.on = true;
    this.mode = mode;
    this.since = now;
    this.lastSeen = now;
    return true;
  }

  turnOff(): boolean {
    const was = this.on;
    this.on = false;
    return was;
  }

  /** One camera frame while on. `seen` = the hand (finger mouse) or face (head mouse) is in view; `paused` = a game
   *  runs (time doesn't count). Returns true when it should turn off by itself. */
  tick(seen: boolean, now: number, autoOffMs: number, paused = false): boolean {
    if (!this.on) return false;
    if (seen || paused) this.lastSeen = now;
    return now - this.lastSeen >= autoOffMs;
  }

  /** Seconds left before it turns off by itself (for the ring and the panel). */
  left(now: number, autoOffMs: number): number {
    return Math.max(0, Math.ceil((autoOffMs - (now - this.lastSeen)) / 1000));
  }
}

/** While mouse mode is on, only gestures that toggle mouse mode still run. */
export const gestureAllowed = (mouseOn: boolean, action: string | null): boolean => !mouseOn || action === "mouseMode";

/** The hold gesture: the same hand shape (open palm or fist) held `holdMs` with the hand roughly still. Fires once
 *  per hold; a short dropout (a missed frame) doesn't restart it; after firing it waits for the hand to change. */
export class HoldToggle {
  holdMs: number;
  gapMs: number;
  moveMax: number;
  private since = -1;
  private lastAt = -Infinity;
  private at: { x: number; y: number } | null = null;
  private fired = false;
  private releasedAt = -Infinity;

  constructor(holdMs = 2000, gapMs = 300, moveMax = 0.08) {
    this.holdMs = holdMs;
    this.gapMs = gapMs;
    this.moveMax = moveMax;
  }

  /** How far along the hold is (0..1), for "keep holding…". */
  progress(now: number): number {
    return this.since < 0 || this.fired ? 0 : Math.min(1, (now - this.since) / this.holdMs);
  }

  update(want: HandPose | null, pose: HandPose | null, hand: P3[] | null, now: number): boolean {
    const match = !!want && pose === want && !!hand && hand.length >= 21;
    if (!match) {
      // A short gap keeps the hold; a real change ends it (and lets it fire again next time).
      if (now - this.lastAt > this.gapMs) {
        this.since = -1;
        this.at = null;
        if (this.fired) this.releasedAt = now;
        this.fired = false;
      }
      return false;
    }
    const c = palmCenter(hand as P3[]);
    this.lastAt = now;
    if (this.since < 0 || !this.at || Math.hypot(c.x - this.at.x, c.y - this.at.y) > this.moveMax) {
      if (this.fired) return false;
      this.since = now;
      this.at = { x: c.x, y: c.y };
      return false;
    }
    if (!this.fired && now - this.since >= this.holdMs && now - this.releasedAt > 500) {
      this.fired = true;
      return true;
    }
    return false;
  }
}

/** The palm gesture also pauses music the moment it's held (its own action). When the 2 s hold then turns mouse
 *  mode on, that pause is undone: true when the last gesture that ran was the palm's pause, within this hold. */
export const undoPause = (last: { id: string; action: string; at: number } | null, now: number, holdMs = 2000): boolean =>
  !!last && last.id === "stop" && last.action === "pauseMedia" && now - last.at <= holdMs + 500;
