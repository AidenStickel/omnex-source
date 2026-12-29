// Camera Part 4: the tracking settings for the Camera page and the Games panel (read, change, follow changes made in
// another window).
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT } from "../../lib/camera/settings";
import { decodeTrack, DEFAULT_TRACK_SETTINGS, trackKey, type TrackSettings } from "../../lib/camera/track/trackSettings";
import { setCamera } from "./useCamera";

export type SetTrack = <K extends keyof TrackSettings>(k: K, v: TrackSettings[K]) => void;

export function useTrack(): { t: TrackSettings; set: SetTrack } {
  const [t, setT] = useState<TrackSettings>(DEFAULT_TRACK_SETTINGS);
  useEffect(() => {
    let alive = true;
    const load = () => void api.settingsAll().then((raw) => alive && setT(decodeTrack(raw))).catch(() => {});
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    return () => {
      alive = false;
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  const set: SetTrack = (k, v) => {
    setT((o) => ({ ...o, [k]: v }));
    void setCamera(trackKey(k), v as string | number | boolean);
  };
  return { t, set };
}
