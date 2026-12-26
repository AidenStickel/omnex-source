// The Companion page's settings: loaded from the settings store, saved at once, and the desktop companion
// window told to reload. "Companion on" opens or closes the window and starts the voice bridge.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { TELL_EVENT } from "../../lib/companion/events";
import { COMPANION_DEFAULTS, COMPANION_SETTINGS_EVENT, companionKey, decodeCompanion, encodeCompanion, type CompanionSettings } from "../../lib/companion/settings";

async function bridge(on: boolean) {
  const m = await import("../../lib/companion/mainBridge");
  if (on) {
    const { voiceController } = await import("../VoiceControl");
    m.startBridge(voiceController());
  } else m.stopBridge();
}

export function useCompanion() {
  const [s, setS] = useState<CompanionSettings>(COMPANION_DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const load = () => void api.settingsAll().then((raw) => (setS(decodeCompanion(raw)), setLoaded(true))).catch(() => setLoaded(true));
    load();
    const un = listen(COMPANION_SETTINGS_EVENT, load);
    return () => void un.then((f) => f());
  }, []);

  const set = useCallback(async <K extends keyof CompanionSettings>(k: K, v: CompanionSettings[K]) => {
    setS((p) => ({ ...p, [k]: v }));
    await api.settingsSet(companionKey(k), encodeCompanion(v)).catch(() => {});
    await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
  }, []);

  const setOn = useCallback(async (on: boolean) => {
    await set("on", on);
    await invoke("companion_show", { on }).catch(() => {});
    await bridge(on).catch(() => {});
  }, [set]);

  /** Shows the companion (turns it on if needed) and makes it wave hello. */
  const test = useCallback(async () => {
    const was = s.on;
    if (!was) await setOn(true);
    else await invoke("companion_show", { on: true }).catch(() => {});
    window.setTimeout(() => void emit(TELL_EVENT, { op: "show" }).catch(() => {}), was ? 100 : 2500);
  }, [s.on, setOn]);

  return { s, loaded, set, setOn, test };
}
