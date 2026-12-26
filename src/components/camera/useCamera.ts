// Camera page and Companion → Camera section: the camera settings (read, change, follow changes made elsewhere)
// and the camera-on state.
import { useEffect, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT, decodeCamera, DEFAULT_CAMERA, encodeCamera, type CameraSettings } from "../../lib/camera/settings";
import type { CameraState } from "../../lib/camera/events";

/** Saves one camera setting ("when.presence", "mirror"…) and tells every window. */
export async function setCamera(key: string, value: string | number | boolean) {
  const [k, v] = encodeCamera(key, value);
  await api.settingsSet(k, v).catch(() => {});
  await emit(CAMERA_SETTINGS_EVENT, {}).catch(() => {});
}

export function useCameraSettings() {
  const [s, setS] = useState<CameraSettings>(DEFAULT_CAMERA);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .settingsAll()
        .then((raw) => alive && (setS(decodeCamera(raw)), setLoaded(true)))
        .catch(() => alive && setLoaded(true));
    void load();
    const un = listen(CAMERA_SETTINGS_EVENT, () => void load());
    return () => {
      alive = false;
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  const set = async (key: string, value: string | number | boolean) => {
    // Shown at once; saved and announced to the other windows.
    setS((old) => decodeCamera({ ...flatten(old), [encodeCamera(key, value)[0]]: encodeCamera(key, value)[1] }));
    await setCamera(key, value);
  };
  return { s, set, loaded };
}

/** The settings back to raw keys (for an instant local update). */
function flatten(s: CameraSettings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "when" || k === "where") for (const [f, x] of Object.entries(v as Record<string, string>)) out[encodeCamera(`${k}.${f}`, x)[0]] = x;
    else {
      const [rk, rv] = encodeCamera(k, v as string | number | boolean);
      out[rk] = rv;
    }
  }
  return out;
}

/** Whether the camera is on and who uses it (loads the stream module only when asked). */
export function useCameraState(): CameraState {
  const [st, setSt] = useState<CameraState>({ on: false, users: [] });
  useEffect(() => {
    let un: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/stream").then((m) => {
      if (alive) un = m.onCameraState(setSt);
    });
    return () => {
      alive = false;
      un?.();
    };
  }, []);
  return st;
}
