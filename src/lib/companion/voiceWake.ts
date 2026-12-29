// Voice activity keeps the companion awake (owner, 2026-12-28: Argus flickered and stuttered while he talked).
// During quiet hours the brain says "sleep" on every tick; `wakeUntil` already holds that off after the mouse or
// "wake up", and now listening, thinking and talking push it to `graceMs` after they end, so pauses between
// sentences no longer put him to sleep and replay his boot-up. Pure; tests in tests/ui/companionVoiceWake.test.mjs.
import type { VoiceMode } from "./brain";

/** The new awake-until time (ms): unchanged when idle or off, never shortened. */
export function voiceWakeUntil(mode: VoiceMode, now: number, wakeUntil: number, graceMs: number): number {
  if (mode === "idle" || mode === "off") return wakeUntil;
  return Math.max(wakeUntil, now + graceMs);
}
