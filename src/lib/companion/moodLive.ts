// The main window's copy of CRT Bot's mood (the companion window owns the mood system and sends it on
// MOOD_EVENT): the "Right now" card shows it and "how are you feeling?" answers from it. Started by the voice
// phrases (companionCommands.ts) and the Companion page; idempotent.
import { listen } from "@tauri-apps/api/event";
import { MOOD_EVENT, type MoodPayload } from "./events";

let last: MoodPayload = { emo: null, k: 0, why: "", mode: "fade", at: 0 };
let started = false;
const subs = new Set<(m: MoodPayload) => void>();

export function startMoodLive() {
  if (started) return;
  started = true;
  void listen<MoodPayload>(MOOD_EVENT, (e) => {
    if (!e.payload) return;
    last = e.payload;
    subs.forEach((f) => f(last));
  }).catch(() => {});
}

/** His mood as last heard (an old one, over a minute without news, counts as none: the window may be closed). */
export function moodNow(now = Date.now()): MoodPayload {
  return now - last.at > 60000 ? { ...last, emo: null, k: 0 } : last;
}

/** Calls `f` on every mood update; returns the unsubscribe. */
export function onMood(f: (m: MoodPayload) => void): () => void {
  startMoodLive();
  subs.add(f);
  return () => void subs.delete(f);
}
