// Fast Brain step 1, Task 6, and the owner's #1 voice problem (2026-12-28: "i talk to him, he talks back and he
// thinks im saying what he says"). Two guards:
// - Level: while Argus speaks, only sound at least 8 dB above the estimate of his own voice leaking back (barge.ts,
//   from the speech meter) for 180 ms counts as the owner talking over him; then he stops at once. Sound that never
//   gets there while he speaks is his echo and is dropped, not heard.
// - Words: speech that began while he spoke (or within 400 ms after) and is mostly his own words (60% of its words,
//   near spellings counted) is his echo and is ignored.
// In the start-up bundle (the controller uses it on every sound frame), so it stays small and pure.
// Tests: tests/ui/bargeIn.test.mjs.
import { BARGE } from "../../argus/talk/barge.ts";
import { normalize, similarity } from "../text.ts";

export const BARGE_DB = 8;
export const BARGE_MS = 180;
/** The quietest echo estimate (the voice activity detector's own floor), so a pause in his speech isn't "silence". */
export const ECHO_FLOOR = 0.01;
/** After he stops, speech that starts this soon may still be his echo. */
export const ECHO_TAIL_MS = 400;

export const toDb = (rms: number) => 20 * Math.log10(Math.max(1e-5, rms));
/** The estimate of his own voice coming back through the mic, in dB, from how loud he is speaking now (0–1). */
export const echoDb = (speaking: number) => toDb(Math.max(ECHO_FLOOR, BARGE.echo * Math.max(0, Math.min(1, speaking))));

/** The owner is talking over Argus: mic speech ≥ 8 dB over the echo estimate for ≥ 180 ms while he speaks. */
export function bargeIn(o: { speaking: boolean; micLevelDb: number; echoLevelDb: number; msAbove: number }): boolean {
  return o.speaking && o.micLevelDb - o.echoLevelDb >= BARGE_DB && o.msAbove >= BARGE_MS;
}

/** Follows the mic frame by frame while Argus speaks; `push` is true on the frame the owner clearly talks over him. */
export class BargeWatch {
  private above = 0;
  private last = 0;
  push(level: number, speaking: number, now: number): boolean {
    const dt = this.last ? Math.min(100, Math.max(0, now - this.last)) : 20;
    this.last = now;
    const mic = toDb(level);
    const echo = echoDb(speaking);
    this.above = mic - echo >= BARGE_DB ? this.above + dt : 0;
    return bargeIn({ speaking: true, micLevelDb: mic, echoLevelDb: echo, msAbove: this.above });
  }
  reset() {
    this.above = 0;
    this.last = 0;
  }
}

/** Speech that started now may be his echo: he is speaking, or stopped less than ECHO_TAIL_MS ago. */
export const inEchoWindow = (speaking: boolean, endedAt: number, now: number) => speaking || (endedAt > 0 && now - endedAt <= ECHO_TAIL_MS);

/** Heard text that is mostly Argus's own words: ≥ 60% of its words appear (or nearly, "colour" / "color") in what he
 *  said recently. A leading "Hey Argus" doesn't count either way. */
export function ownWords(heard: string, spoken: string[]): boolean {
  const h = normalize(heard).split(" ").filter((w) => w && w !== "hey" && w !== "argus");
  const said = [...new Set(spoken.flatMap((s) => normalize(s).split(" ").filter(Boolean)))];
  if (!h.length || !said.length) return false;
  const near = (w: string) => said.includes(w) || (w.length >= 4 && said.some((s) => s.length >= 4 && similarity(s, w) >= 0.8));
  return h.filter(near).length / h.length >= 0.6;
}
