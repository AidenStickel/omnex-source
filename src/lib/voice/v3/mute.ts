// The real mute (owner, 2026-12-28): the mic button beside the companion, "Mic off" and "stop listening". While muted
// the microphone is closed, and nothing opens it but the owner's own unmute (the button, the menu, the voice bar or
// the hotkey): not "Always listen", follow-ups, claps, games, or a restart. Saved on this PC only.
// Tests: tests/ui/muteMic.test.mjs.
import { api } from "../../api";

export const MUTE_KEY = "device.voice.muted";
export const MUTED_SAY = "My microphone is muted. Click the mic button to turn it on.";

const MUTE = /^(?:(?:hey |ok |okay )?[a-z]+[, ]+)?(?:please )?(?:stop listening(?: to me)?|mute yourself|(?:mute|turn off|switch off) (?:the |my |your )?(?:microphone|mic))(?: please| now)?$/;

/** Words that ask for the mic itself to go off. "That's all" and "go to sleep" only end the talk (the wake phrase stays). */
export const saysMute = (text: string): boolean => MUTE.test(text.toLowerCase().replace(/[.!?]+$/, "").trim());

const saveMuted = (on: boolean) => void api.settingsSet(MUTE_KEY, on ? "1" : "0").catch(() => {});

/** The controller parts the mute changes. */
interface MuteHost { ui: { muted: boolean }; pausedByUser: boolean; set(p: { muted: boolean; wakePaused: boolean; partial?: string }): void }

/** Marks it muted and saves it; false when it already was. What is being said or done goes on. */
export function muteMic(c: MuteHost): boolean {
  if (c.ui.muted) return false;
  c.pausedByUser = true;
  c.set({ muted: true, wakePaused: true, partial: "" });
  saveMuted(true);
  return true;
}

export function clearMute(c: MuteHost): void {
  if (c.ui.muted) saveMuted(false);
  c.pausedByUser = false;
  c.set({ muted: false, wakePaused: false });
}

/** Omnex started: a mute from before still counts. Only the first settings load asks (a later one could be older than
 *  the owner's last click). */
const read = new WeakSet<object>();
export function restoreMute(c: MuteHost, raw: Record<string, string>): void {
  if (read.has(c)) return;
  read.add(c);
  if (raw[MUTE_KEY] === "1") (c.pausedByUser = true), c.set({ muted: true, wakePaused: true });
}
