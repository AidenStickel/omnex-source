// Fast Brain step 1 after start-up (VoiceControl.tsx loads this lazily with every settings load): the one-time wake
// phrase move to "Hey Argus" (owner, 2026-12-28) and the Fast Brain voice phrases. Never in the start-up bundle.
import { api } from "../../api";
import { VOICE_PREFS_CHANGED } from "../engines";
import { WAKE_KEY, wakeMigration } from "./wakeMove";
import { REPLY_VOICE_KEY, setReplyVoice } from "./replyVoice";

let busy = false;
let fastModel = "";
export async function startFastBrain(raw: Record<string, string>, ctl?: unknown): Promise<void> {
  void import("../fastBrainCommands").then((m) => m.installFastBrain()).catch(() => {});
  setReplyVoice(raw[REPLY_VOICE_KEY]);
  // Always warm, and back after an Ollama restart or a stalled microphone (stallWatch.ts).
  fastModel = (raw["device.voice.localModel"] ?? "").startsWith("ollama::") ? raw["device.voice.localModel"].slice(8) : "";
  if (ctl) void Promise.all([import("./stallWatch"), import("./warmAi")]).then(([s, w]) => s.startStallWatch(ctl, () => fastModel, w.warmNow)).catch(() => {});
  const m = wakeMigration(raw);
  if (!m || busy) return;
  busy = true;
  try {
    // Through the app's own settings call (never the database file under a running app).
    for (const [k, v] of Object.entries(m)) await api.settingsSet(k, v);
    if (m[WAKE_KEY]) window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  } catch {
    /* tried again on the next settings load */
  } finally {
    busy = false;
  }
}
