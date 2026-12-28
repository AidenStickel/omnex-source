// Words said while the wake phrase was still being checked ("Hey Pal … open Notepad … and Spotify" without waiting for
// the beep). The controller holds that sound; this turns it into words once the wake phrase was right: every piece,
// also ones that end meanwhile, without a repeated wake phrase. Only noise gives "", and then the normal listening
// (with its beep) starts. Tests: tests/ui/convoController.test.mjs.
import { concat } from "../audio.ts";
import { normalize } from "../text.ts";
import { anyWake } from "./wake.ts";

export class Held {
  private clips: Float32Array[] = [];
  add(clip: Float32Array): void {
    this.clips.push(clip);
  }
  /** What is held, in one piece (null = nothing). */
  take(): Float32Array | null {
    const c = this.clips;
    this.clips = [];
    return c.length ? concat(c) : null;
  }
  /** `first` (what came with the wake phrase) and everything held. `hear` gives a clip's words ("" = noise or someone else). */
  async words(first: string, hear: (clip: Float32Array) => Promise<string>, phrase: string, sensitivity: number): Promise<string> {
    const out = [first];
    for (let i = 0, clip = this.take(); clip && i < 4; i++, clip = this.take()) {
      const text = await hear(clip).catch(() => "");
      const m = anyWake(text, phrase, sensitivity);
      out.push(m.matched ? m.rest : text);
    }
    return out.map((t) => t.trim().replace(/[.!?,\s]+$/, "")).filter((t) => normalize(t)).join(" ");
  }
}
