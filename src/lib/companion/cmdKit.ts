// Companion commands' shared helpers (main window): read and save `companion.*` settings (the Companion page
// and the companion window follow at once), open the companion window, tell it what to do, show a line in its
// bubble, confirm in the chosen style, and keep listening without the wake word while it waits for an answer.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { api } from "../api";
import { TELL_EVENT } from "./events";
import { followMs, live } from "./live";
import { COMPANION_SETTINGS_EVENT, companionKey, decodeCompanion, encodeCompanion, type CompanionSettings } from "./settings";

export const loadCompanion = async () => decodeCompanion(await api.settingsAll().catch(() => ({})));

/** Saves changed settings and tells the page and the companion window. */
export async function saveCompanion(patch: Partial<CompanionSettings>) {
  const entries = Object.entries(patch) as [keyof CompanionSettings, CompanionSettings[keyof CompanionSettings]][];
  if (!entries.length) return;
  for (const [k, v] of entries) await api.settingsSet(companionKey(k), encodeCompanion(v)).catch(() => {});
  if ("mode" in patch) live.mode = patch.mode ?? "";
  if ("name" in patch) live.name = (patch.name ?? "").toLowerCase();
  await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
}

export const voiceCtl = async () => (await import("../../components/VoiceControl")).voiceController();

/** Opens the companion window (it was off) and starts the voice bridge. */
export async function openCompanion(s: CompanionSettings) {
  if (!s.on) await api.settingsSet(companionKey("on"), "1").catch(() => {});
  live.on = true;
  await invoke("companion_show", { on: true }).catch(() => {});
  const { startBridge } = await import("./mainBridge");
  startBridge(await voiceCtl());
}

/** Tells the companion window what to do ({ op, arg }), after `delay` ms. */
export function tell(op: string, arg = "", delay = 0) {
  const go = () => void emit(TELL_EVENT, arg ? { op, arg } : { op }).catch(() => {});
  if (delay > 0) window.setTimeout(go, delay);
  else go();
}

/** A line in the companion's speech bubble (for things said outside a command, like the tour). */
export const bubble = (text: string) => tell("say", text);

/** Confirm style: a short word + animation (default), a full sentence, only an animation, only a sound. */
export function confirmSay(s: CompanionSettings, short: string, long: string, opened = false): string {
  if (s.confirm === "sound") tell("chirp", "", opened ? 2600 : 50);
  if (s.confirm === "animation" || s.confirm === "sound") return "";
  return s.confirm === "sentence" ? long || short : short;
}

export async function refreshFollow(s?: CompanionSettings) {
  const st = s ?? (await loadCompanion());
  (await voiceCtl()).followOverride = followMs(st);
}
