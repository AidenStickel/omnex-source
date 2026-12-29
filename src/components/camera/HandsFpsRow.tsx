// Camera page → Gestures → Hands on screen: the camera mode for hands (loaded on its own). Hand tracking checks up to
// 60 times a second with a 60 fps camera; 1280 × 720 at 60 fps is the suggested mode (lib/camera/handscreen/speed.ts
// HANDS_MODE). It drops to 30 by itself when tracking can't keep up (fps60.ts); the live rates show in the status.
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT } from "../../lib/camera/settings";
import { HANDS_MODE } from "../../lib/camera/handscreen/speed";
import { Row } from "./CamParts";
import { setCamera } from "./useCamera";

export default function HandsFpsRow() {
  const [mode, setMode] = useState<{ w: number; h: number; fps: number } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void api
        .settingsAll()
        .then((r) => alive && setMode({ w: Number(r["camera.width"]) || 1280, h: Number(r["camera.height"]) || 720, fps: Number(r["camera.fps"]) || 30 }))
        .catch(() => {});
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    return () => {
      alive = false;
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  if (!mode) return null;
  const is = mode.w === HANDS_MODE.width && mode.h === HANDS_MODE.height && mode.fps === HANDS_MODE.fps;
  const use = async () => {
    setBusy(true);
    await setCamera("width", HANDS_MODE.width);
    await setCamera("height", HANDS_MODE.height);
    await setCamera("fps", HANDS_MODE.fps);
    await import("../../lib/camera/stream").then((m) => m.reopen()).catch(() => {});
    setBusy(false);
  };
  const sub = is
    ? "1280 × 720 at 60 fps: tracking checks up to 60 times a second and drops to 30 by itself when it can't keep up"
    : `${mode.w} × ${mode.h} at ${mode.fps} fps now. Suggested for hands: 1280 × 720 at 60 fps (needs a 60 fps camera)`;
  return (
    <Row label="Camera for hands" sub={sub}>
      {!is && (
        <button className="btn" disabled={busy} onClick={() => void use()}>
          Use 720p at 60 fps
        </button>
      )}
    </Row>
  );
}
