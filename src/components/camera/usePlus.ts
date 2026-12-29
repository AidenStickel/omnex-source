// Camera Parts 2 and 3 settings for the Camera page and the Companion page (read, change, follow changes made in
// another window).
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT } from "../../lib/camera/settings";
import { decodePlus, DEFAULT_PLUS, type CameraPlus } from "../../lib/camera/plus";
import { setCamera } from "./useCamera";

export type SetPlus = <K extends keyof CameraPlus>(k: K, v: CameraPlus[K]) => void;

export function useCameraPlus(): { p: CameraPlus; set: SetPlus } {
  const [p, setP] = useState<CameraPlus>(DEFAULT_PLUS);
  useEffect(() => {
    let alive = true;
    const load = () => void api.settingsAll().then((raw) => alive && setP(decodePlus(raw))).catch(() => {});
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    return () => {
      alive = false;
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  const set: SetPlus = (k, v) => {
    setP((o) => ({ ...o, [k]: v }));
    void setCamera(k, v as string | number | boolean);
  };
  return { p, set };
}
