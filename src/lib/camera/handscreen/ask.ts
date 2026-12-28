// Hands on screen: the fist-crush's question when the window has unsaved work (pure; tests/ui/handScreen.test.mjs).
// Closing never throws work away: thumbs up saves first (Ctrl+S, then close), a fist again closes like clicking X
// (the app shows its own "Save?"), an open hand or waiting cancels. voice3_close (src-tauri/src/voice3/windows.rs)
// does the closing, as for "close Notepad" by voice.
import type { HandPose } from "../gestures.ts";

export type Answer = "save" | "close" | "cancel";

export const askText = (title: string) =>
  `Unsaved work in “${title.length > 48 ? `${title.slice(0, 47)}…` : title}”. Thumbs up: save and close. Fist: close (it asks to save). Open hand: cancel.`;

export class UnsavedAsk {
  readonly started: number;
  timeoutMs: number;
  holdMs: number;
  fistMs: number;
  private pose: HandPose | null = null;
  private since = -1;
  /** The crushing fist is still closed: it has to open before a fist counts as the answer. */
  private armedFist = false;

  constructor(now: number, timeoutMs = 8000, holdMs = 500, fistMs = 400) {
    this.started = now;
    this.timeoutMs = timeoutMs;
    this.holdMs = holdMs;
    this.fistMs = fistMs;
  }

  /** The main hand's shape this frame (null: no hand). Returns the answer once it's clear. */
  update(pose: HandPose | null, now: number): Answer | null {
    if (now - this.started >= this.timeoutMs) return "cancel";
    if (pose !== "fist") this.armedFist = true;
    const p = pose === "fist" && !this.armedFist ? null : pose;
    if (p !== this.pose) {
      this.pose = p;
      this.since = now;
      return null;
    }
    const held = now - this.since;
    if (p === "thumbsUp" && held >= this.holdMs) return "save";
    if (p === "fist" && held >= this.fistMs) return "close";
    if (p === "palm" && held >= this.holdMs) return "cancel";
    return null;
  }
}
