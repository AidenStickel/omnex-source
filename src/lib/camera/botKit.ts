// Camera Parts 2 and 3 (main window): CRT Bot shows a reaction everywhere he is (the desktop companion, the
// Companion page stage, the call and Studio view, recordings and photos) and says a line as asked: spoken and in
// his bubble, bubble only, or not at all.
import { invoke } from "@tauri-apps/api/core";
import { bubble, tell, voiceCtl } from "../companion/cmdKit";
import { live as companion } from "../companion/live";
import { emitReact } from "./camEvents";
import { guestTalk } from "../companion/talk";

/** An animation by name with the fallback that plays until it exists (see lib/companion/playOr.ts). */
export function botAnim(anim: string, fallback: string) {
  emitReact(anim, fallback);
  if (companion.on) tell("anim", `${anim}|${fallback}`);
}

let lastSpoke = 0;
export const sinceSpoke = () => Date.now() - lastSpoke;

/** Guest mode, polite: the first sentence only. */
export const shortLine = (text: string) => (text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text).trim();

/** A line: "voice" = spoken + bubble, "bubble" = bubble only, "none" = nothing. With a guest here (camera guest
 *  mode) a polite line is short and in the bubble only, and a quiet one isn't said at all. */
export async function botLine(text: string, mode: "voice" | "bubble" | "none") {
  if (!text || mode === "none") return;
  const g = guestTalk();
  if (g === "quiet") return;
  if (g === "polite") {
    text = shortLine(text);
    mode = "bubble";
  }
  if (companion.on) bubble(text);
  if (mode === "voice") {
    lastSpoke = Date.now();
    await (await voiceCtl()).speak(text).catch(() => {});
  }
}

/** Runs a command as if typed to voice control ("yes", "take a screenshot", a custom shortcut). */
export async function runCommand(text: string) {
  await (await voiceCtl()).handleTyped(text).catch(() => {});
}

/** Is voice control waiting for an answer (yes / no, a choice)? */
export async function asking(): Promise<boolean> {
  // A lesson's quiz question: finger counts pick a choice, thumbs say true / false (lessons/wiki.ts).
  if (companion.quiz && companion.quizGest) return true;
  const p = (await voiceCtl()).ui.phase;
  return p === "confirm" || p === "ask" || p === "slot";
}

/** Something is playing (the PC's now-playing title), for "dance along" and thumbs on a song. */
export async function nowPlaying(): Promise<string> {
  const v = await invoke<unknown>("voice3_pc", { op: "now_playing" }).catch(() => null);
  return typeof v === "string" ? v : v && typeof v === "object" && "title" in v ? String((v as { title: unknown }).title ?? "") : "";
}
