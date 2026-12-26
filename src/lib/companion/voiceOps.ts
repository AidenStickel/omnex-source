// Companion voice commands ("Vio, come here", "follow me", "go to the top left corner", "bigger", "switch the
// companion to Axolotl", "do a dance"…). planVoiceOp is pure: what to say, which settings change (so the
// Companion page stays in step) and what the companion window should do. Loaded when such a command runs.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { api } from "../api";
import { TELL_EVENT } from "./events";
import { COMPANION_SETTINGS_EVENT, companionKey, decodeCompanion, encodeCompanion, type CompanionSettings } from "./settings";
import { planVoiceOp, type CompanionOp } from "./voicePlan";

/** Runs a companion voice command: saves the settings, opens the window if needed, tells it what to do. */
export async function companionVoice(op: CompanionOp, arg = ""): Promise<{ say: string }> {
  const s = decodeCompanion(await api.settingsAll().catch(() => ({})));
  const p = planVoiceOp(op, arg, s);
  for (const [k, v] of Object.entries(p.set) as [keyof CompanionSettings, CompanionSettings[keyof CompanionSettings]][]) await api.settingsSet(companionKey(k), encodeCompanion(v)).catch(() => {});
  if (p.open) {
    if (!s.on) await api.settingsSet(companionKey("on"), "1").catch(() => {});
    await invoke("companion_show", { on: true }).catch(() => {});
    const { voiceController } = await import("../../components/VoiceControl");
    const { startBridge } = await import("./mainBridge");
    startBridge(voiceController());
  }
  if (Object.keys(p.set).length) await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
  // A new window needs a moment before it listens.
  if (p.tell) window.setTimeout(() => void emit(TELL_EVENT, p.tell).catch(() => {}), p.open ? 2500 : 0);
  // Confirm style (setting): a short word + animation (default), a sentence, only an animation, only a sound.
  if (s.confirm === "sound") window.setTimeout(() => void emit(TELL_EVENT, { op: "chirp" }).catch(() => {}), p.open ? 2600 : 50);
  return { say: s.confirm === "animation" || s.confirm === "sound" ? "" : p.say };
}
