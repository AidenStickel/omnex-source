// Companion chat (Part 1d): while the companion is on, voice control's chat steps ("ask …", "stop", "read the
// answer") and the desktop companion's typed box go to the companion's thread (hub.ts) instead of AI Chat. Voice
// control's chat event is caught first (a capture listener runs before AI Chat's own) and handed over, so no
// start-up file changes.
// mainBridge.ts starts and stops this with the companion. The "Spoken requests go here" setting turns it off.
// Also the global shortcut: while the companion is on, Quick entry's key opens the small type box beside the
// companion instead (setting "Global shortcut"); its text comes back here through the typed box.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../../api";
import type { VoiceChatOp } from "../../voice/events";
import { TELL_EVENT } from "../events";
import { COMPANION_SETTINGS_EVENT } from "../settings";
import { hub } from "./hub";
import { decodeChat } from "./settings";

/** voice/events.ts VOICE_CHAT (written out: importing it would make the start-up file export it). */
const VOICE_CHAT = "omnex:voice-chat";

/** quick.rs emits "captured" when the shortcut shows Quick entry again; its first open says "quick-open". */
const QUICK_OPENED = ["omnex://quick-captured", "omnex://quick-open"];

let on = false;
let voiceOn = true;
let box = true;
let uns: Promise<() => void>[] = [];

const refresh = async () => {
  const c = decodeChat(await api.settingsAll().catch(() => ({})));
  voiceOn = c.voice;
  box = c.box === "companion";
};

/** Quick entry's window opened (it says so to every window): show the companion's box instead. */
function quickOpened() {
  if (!on || !box) return;
  void invoke("quick_hide").catch(() => {});
  void emit(TELL_EVENT, { op: "typebox" }).catch(() => {});
}

/** The companion is on and spoken / desktop requests go to its thread. */
export const linkClaims = () => on && voiceOn;

/** Voice control's chat step: the companion's thread takes it (AI Chat never sees it). */
export function onVoice(e: Event) {
  if (!linkClaims()) return;
  e.stopImmediatePropagation();
  hub.voice((e as CustomEvent<VoiceChatOp>).detail);
}

export function startLink() {
  if (on) return;
  on = true;
  void refresh();
  uns = [listen(COMPANION_SETTINGS_EVENT, () => void refresh()), ...QUICK_OPENED.map((e) => listen(e, quickOpened))];
  window.addEventListener(VOICE_CHAT, onVoice, true);
}

export function stopLink() {
  on = false;
  window.removeEventListener(VOICE_CHAT, onVoice, true);
  uns.forEach((u) => void u.then((f) => f()));
  uns = [];
}

/** The desktop companion's box (or the global-shortcut box). False when the thread doesn't take it. */
export function deskTyped(text: string, source: "desktop" | "shortcut" = "desktop"): boolean {
  if (!linkClaims()) return false;
  hub.typed(text, source);
  return true;
}
