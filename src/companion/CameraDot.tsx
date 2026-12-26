// Companion window: the camera-on light (whenever Omnex's camera is on, for any feature), and what the camera
// tells the companion: where you are (it looks at you; runtime.ts reads camLook). It no longer leans with your head
// (owner, 2026-12-26: "he's sideways, i don't want that").
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { CAMERA_SEE_EVENT, CAMERA_STATE_EVENT, type CameraSee, type CameraState } from "../lib/camera/events";
import { tune } from "../lib/companion/tune";
import "./cameraDot.css";

let look: { x: number; y: number } | null = null;
let lookAt = 0;

/** Where to look because the camera sees you (fresh for 1.5 s, win.camLookMs), or null to follow the mouse as usual. */
export function camLook(now = Date.now()): { x: number; y: number } | null {
  return look && now - lookAt < tune("win.camLookMs") ? look : null;
}

export function CameraDot() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const uns = [
      listen<CameraState>(CAMERA_STATE_EVENT, (e) => setOn(!!e.payload?.on)),
      listen<CameraSee>(CAMERA_SEE_EVENT, (e) => {
        const p = e.payload ?? {};
        if ("look" in p) {
          look = p.look ?? null;
          lookAt = Date.now();
        }
      }),
    ];
    return () => uns.forEach((u) => void u.then((f) => f()).catch(() => {}));
  }, []);
  return on ? (
    <div className="cw-camdot" role="status" aria-label="Camera on" title="Omnex's camera is on">
      Camera on
    </div>
  ) : null;
}
