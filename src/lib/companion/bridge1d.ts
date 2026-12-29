// Companion Part 1d, the main window's side (loaded when first needed by mainBridge.ts): speaks a rough-handling
// line in the instant cached voice, does what was chosen for a file dropped on the companion (AI Chat with the file
// attached and a prompt, or the Library for offline wikis), and runs the local clap / laugh / whistle detector on
// the voice microphone's blocks (nothing is recorded or sent; never while voice listens to a command or talks).
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { micTaps } from "../voice/v3/mic";
import { quietNow } from "../voice/v3/quiet";
import { isSpeaking } from "../voice/v3/speechMeter";
import { TELL_EVENT } from "./events";
import { chatterAloud } from "./talk";
import { dropPlan, type DropChoice } from "./interact";
import { SoundSense } from "./micDetect";
import { tuneLine } from "./tune.ts";

interface Ctl {
  ui: { phase: string };
  speak?: (text: string) => Promise<void>;
}

/** Voice phases when it must not talk over you or react to sounds. */
const BUSY = new Set(["command", "working", "confirm", "slot", "ask", "speaking"]);

/** AI Chat's main pane: put this text in the box (and, from here, attach these files). */
const PREFILL = "omnex:prefill-composer";

export async function onCmd(op: string, text: string, ctl: Ctl) {
  if (op === "speak") {
    // Its own lines: out loud only at Normal and More (talk.ts); the bubble already shows them.
    if (!text || BUSY.has(ctl.ui.phase) || isSpeaking() || quietNow() || !chatterAloud()) return;
    await ctl.speak?.(text).catch(() => {});
  } else if (op === "file") await fileChoice(text);
}

async function fileChoice(text: string) {
  let v: { choice: DropChoice; path: string };
  try {
    v = JSON.parse(text);
  } catch {
    return;
  }
  const plan = dropPlan(v.choice, v.path);
  if (plan.kind === "library") {
    try {
      await invoke<string>("companion_library_file", { path: v.path });
    } catch (e) {
      void emit(TELL_EVENT, { op: "say", arg: tuneLine("talk.line.fileFailed").replace(/\{error\}/g, () => String(e)) }).catch(() => {});
    }
    return;
  }
  await invoke("app_show_main", { page: "chat" }).catch(() => {});
  window.setTimeout(() => window.dispatchEvent(new CustomEvent(PREFILL, { detail: { paths: [v.path], text: plan.prompt } })), 400);
}

let tap: ((s: Float32Array, rate: number) => void) | null = null;

/** Turns the sound reactions on or off (the setting and the companion both on). */
export function sounds(on: boolean, ctl: Ctl) {
  if (!on) {
    if (tap) micTaps.delete(tap);
    tap = null;
    return;
  }
  if (tap) return;
  const sense = new SoundSense();
  tap = (x, rate) => {
    if (BUSY.has(ctl.ui.phase) || isSpeaking()) return;
    const e = sense.feed(x, rate);
    if (e) void emit(TELL_EVENT, { op: "sound", arg: e }).catch(() => {});
  };
  micTaps.add(tap);
}
