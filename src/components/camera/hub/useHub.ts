// Gestures hub: the gesture settings, the profiles, taught gestures and the reliability counts, kept in step with
// every other place that changes them (the Gestures tab, the quick menu, voice, another window).
import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { CAMERA_SETTINGS_EVENT } from "../../../lib/camera/settings";
import { decodeGestures, type GCtx, type GestureCfg } from "../../../lib/camera/gestureCfg";
import { SIGN_IDS } from "../../../lib/camera/gestureList";
import { DEFAULT_PROFILES, deleteProfile, resetProfile, saveAsProfile, switchProfile, type ProfState } from "../../../lib/camera/hub/profiles";
import { loadHub, saveHub, taughtNames } from "../../../lib/camera/hub/store";
import { currentStats, STATS_EVENT } from "../../../lib/camera/hub/recorder";
import type { Stats } from "../../../lib/camera/hub/reliability";
import { hubVoice } from "../../../lib/voice/gestureCommands";

export interface Hub {
  cfg: GestureCfg;
  prof: ProfState;
  customs: { id: string; name: string; cmd: string }[];
  stats: Stats;
  save: (c: GestureCfg) => void;
  switchTo: (id: string) => void;
  saveAs: (name: string) => void;
  remove: (id: string) => void;
  reset: (id: string) => void;
  setForce: (c: GCtx | "") => void;
}

export function useHub(): Hub {
  const [cfg, setCfg] = useState<GestureCfg>(() => decodeGestures({}, SIGN_IDS));
  const [prof, setProf] = useState<ProfState>(DEFAULT_PROFILES);
  const [customs, setCustoms] = useState<Hub["customs"]>([]);
  const [stats, setStats] = useState<Stats>(() => currentStats());
  useEffect(() => {
    let alive = true;
    const load = () => {
      void loadHub().then((h) => {
        if (!alive) return;
        setCfg(h.cfg);
        setProf(h.prof);
      });
      void taughtNames().then((c) => {
        if (!alive) return;
        setCustoms(c);
        hubVoice.customs = c.map(({ id, name }) => ({ id, name }));
      });
    };
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    const st = () => setStats({ ...currentStats() });
    window.addEventListener(STATS_EVENT, st);
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.removeEventListener(STATS_EVENT, st);
      window.removeEventListener("focus", load);
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  const save = useCallback((c: GestureCfg) => {
    setCfg(c);
    void saveHub({ cfg: c });
  }, []);
  const both = (c: GestureCfg | null, p: ProfState) => {
    if (c) setCfg(c);
    setProf(p);
    void saveHub({ cfg: c ?? undefined, prof: p });
  };
  return {
    cfg,
    prof,
    customs,
    stats,
    save,
    switchTo: (id) => {
      const r = switchProfile(prof, cfg, id);
      if (r) both(r.cfg, r.st);
    },
    saveAs: (name) => {
      const r = saveAsProfile(prof, cfg, name);
      if (r) both(null, r.st);
    },
    remove: (id) => {
      const r = deleteProfile(prof, cfg, id);
      both(r.cfg, r.st);
    },
    reset: (id) => {
      const r = resetProfile(prof, id);
      both(r.cfg, r.st);
    },
    setForce: (c) => both(null, { ...prof, force: c }),
  };
}
