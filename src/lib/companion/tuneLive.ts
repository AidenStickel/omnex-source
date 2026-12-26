// Tune everything, the main window's side: loads the owner's values into tune.ts and reloads them whenever the
// companion settings change (the companion window does the same in runtime.ts loadSettings), and saves changes
// from the Tune everything panel. Started lazily by the camera (boot.ts), the companion bridge and the panel.
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../api";
import { COMPANION_SETTINGS_EVENT } from "./settings";
import { decodeTune, setTuneValues, tuneWrites, type TuneValues } from "./tune";

let started = false;
/** What the settings store holds (so a save writes only the keys that changed). */
let saved: TuneValues = {};

const load = () =>
  api.settingsAll().then((raw) => {
    saved = decodeTune(raw);
    setTuneValues(saved);
  }).catch(() => {});

/** Keeps this window's tunables in step with the settings store (idempotent). */
export function startTuneLive() {
  if (started) return;
  started = true;
  void load();
  void listen(COMPANION_SETTINGS_EVENT, () => void load()).catch(() => {});
}

/** Makes `next` the owner's whole set of values: writes only what changed, applies it here at once, then tells the
 *  companion window and the other listeners. */
export async function saveTune(next: TuneValues) {
  const writes = tuneWrites(saved, next);
  saved = next;
  setTuneValues(next);
  if (!writes.length) return;
  for (const [k, v] of writes) await api.settingsSet(k, v).catch(() => {});
  await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
}

/** Shows `next` in this window at once without saving (while a slider is being dragged). */
export const previewTune = (next: TuneValues) => setTuneValues(next);

/** Saved presets live in one settings key as JSON { name: values }. */
export const PRESETS_KEY = "companion.tunePresets";

export async function loadPresetStore(): Promise<string> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  return raw[PRESETS_KEY] ?? "";
}

export const savePresetStore = (json: string) => api.settingsSet(PRESETS_KEY, json).catch(() => {});
