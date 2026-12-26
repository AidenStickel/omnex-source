// Camera page → Gestures (Part 6): the gesture manager's settings and your taught gestures (read, change, follow
// changes made in another window or by "Teach a new gesture").
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT } from "../../lib/camera/settings";
import { customKey, decodeGestures, encodeGestures, GESTURES_SETTING, removeItem, type GestureCfg } from "../../lib/camera/gestureCfg";
import { SIGN_IDS } from "../../lib/camera/gestureList";
import type { CustomGesture } from "../../lib/camera/track/custom";
import { setCamera } from "./useCamera";

export function useGestures() {
  const [cfg, setCfg] = useState<GestureCfg>(() => decodeGestures({}, SIGN_IDS));
  const [customs, setCustoms] = useState<CustomGesture[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => {
      void api.settingsAll().then((raw) => alive && setCfg(decodeGestures(raw, SIGN_IDS))).catch(() => {});
      void import("../../lib/camera/track/smart").then((m) => alive && setCustoms(m.customGestures())).catch(() => {});
    };
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    // A gesture taught in the calibration window shows up when you come back.
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.removeEventListener("focus", load);
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  const save = (next: GestureCfg) => {
    setCfg(next);
    void setCamera(GESTURES_SETTING, encodeGestures(next));
  };
  /** A taught gesture removed for good (its examples and its settings). */
  const deleteTaught = async (id: string) => {
    const [smart, seeing] = await Promise.all([import("../../lib/camera/track/smart"), import("../../lib/camera/track/seeing")]);
    smart.deleteCustom(id);
    seeing.resetCustomReader();
    setCustoms(smart.customGestures());
    save(removeItem(cfg, customKey(id)));
  };
  return { cfg, save, customs, deleteTaught };
}
