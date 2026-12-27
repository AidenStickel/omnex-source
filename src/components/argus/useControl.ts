// Argus Control on the Companion page: the settings and protocols, kept in step with what's saved. Saving tells
// the running watchers (boot.ts) to pick the change up.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { CONTROL_CHANGED, CONTROL_KEY, PROTOCOLS_KEY, decodeControl, encodeControl, type ControlSettings } from "../../lib/argus/control/settings";
import { allProtocols, decodeStore, encodeStore, type ProtoStore, type Protocol } from "../../lib/argus/control/protocols";
import { controlLive } from "../../lib/argus/control/state";

export interface ControlState {
  s: ControlSettings;
  store: ProtoStore;
  list: Protocol[];
  set: <K extends keyof ControlSettings>(k: K, v: ControlSettings[K]) => void;
  saveStore: (st: ProtoStore) => Promise<void>;
  ready: boolean;
}

export function useControl(): ControlState {
  const [s, setS] = useState<ControlSettings>(() => decodeControl({}));
  const [store, setStore] = useState<ProtoStore>(() => decodeStore(""));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void api.settingsAll().then((raw) => {
      if (!live) return;
      setS(decodeControl(raw));
      setStore(decodeStore(raw[PROTOCOLS_KEY]));
      setReady(true);
    }).catch(() => setReady(true));
    return () => void (live = false);
  }, []);
  const set = useCallback(<K extends keyof ControlSettings>(k: K, v: ControlSettings[K]) => {
    setS((old) => {
      const next = { ...old, [k]: v };
      void api.settingsSet(CONTROL_KEY, encodeControl(next)).then(() => window.dispatchEvent(new Event(CONTROL_CHANGED))).catch(() => {});
      return next;
    });
  }, []);
  const saveStore = useCallback(async (st: ProtoStore) => {
    setStore(st);
    controlLive.protocols = allProtocols(st);
    await api.settingsSet(PROTOCOLS_KEY, encodeStore(st)).catch(() => {});
    window.dispatchEvent(new Event(CONTROL_CHANGED));
  }, []);
  return { s, store, list: allProtocols(store), set, saveStore, ready };
}
