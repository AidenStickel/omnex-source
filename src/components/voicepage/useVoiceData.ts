// The Voice page's data: voice control's settings, your commands, the ones Omnex made, suggestions and the
// service checks. Reloads when the voice settings change (here, in the voice panel or by sync).
import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { decodePrefs, VOICE_PREFS_CHANGED, type VoicePrefs } from "../../lib/voice/engines";
import { emptyStore, type LearnedStore } from "../../lib/voice/learned";
import { parseMacros, type Macro } from "../../lib/voice/smart";
import { builtInRows, kindCounts, learnedRows, mineRows, suggestedRows, type CommandRow, type ServiceInfo, type Suggestion } from "../../lib/voicePage";
import { describeOmnexMade, loadOmnexMade, loadSuggestions } from "./adapters";

const SERVICE_EVERY_MS = 15000;

export interface VoiceData {
  prefs: VoicePrefs | null;
  macros: Macro[];
  store: LearnedStore;
  suggestions: Suggestion[];
  rows: CommandRow[];
  counts: ReturnType<typeof kindCounts>;
  /** null while checking; "error" when the check failed. */
  services: ServiceInfo[] | null | "error";
  reload: () => void;
  setStore: (s: LearnedStore) => void;
}

export function useVoiceData(): VoiceData {
  const [prefs, setPrefs] = useState<VoicePrefs | null>(null);
  const [macros, setMacros] = useState<Macro[]>([]);
  const [store, setStore] = useState<LearnedStore>(emptyStore);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [services, setServices] = useState<ServiceInfo[] | null | "error">(null);

  const reload = useCallback(() => {
    void api
      .settingsAll()
      .then((raw) => {
        setPrefs(decodePrefs(raw));
        setMacros(parseMacros(raw["device.voice.macros"]));
      })
      .catch(() => {});
    void loadOmnexMade().then(setStore).catch(() => {});
    void loadSuggestions().then(setSuggestions).catch(() => {});
  }, []);

  useEffect(() => {
    reload();
    window.addEventListener(VOICE_PREFS_CHANGED, reload);
    const un = listen("omnex://settings-changed", reload);
    return () => {
      window.removeEventListener(VOICE_PREFS_CHANGED, reload);
      void un.then((f) => f()).catch(() => {});
    };
  }, [reload]);

  useEffect(() => {
    let alive = true;
    const check = () => void invoke<ServiceInfo[]>("running_services").then((s) => alive && setServices(s)).catch(() => alive && setServices("error"));
    check();
    const t = window.setInterval(check, SERVICE_EVERY_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  const builtIn = useMemo(builtInRows, []);
  const rows = useMemo(() => [...builtIn, ...mineRows(macros), ...learnedRows(store, describeOmnexMade(store)), ...suggestedRows(suggestions)], [builtIn, macros, store, suggestions]);
  const counts = useMemo(() => kindCounts(rows), [rows]);
  return { prefs, macros, store, suggestions, rows, counts, services, reload, setStore };
}
