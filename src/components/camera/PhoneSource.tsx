// Camera page: "Camera source: this PC / phone" (row 9 of the camera / companion spec). Picking the phone reopens
// the camera from the phone's pictures (src/lib/camera/phoneCam.ts), so tracking, gestures, games and calibration
// use it; the line below says whether the phone is connected and how fast its pictures come.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { CameraSettings } from "../../lib/camera/settings";
import type { PhoneCamInfo } from "../../lib/camera/phoneCam";
import { Row } from "./CamParts";

export function PhoneSource(props: { s: CameraSettings; set: (k: string, v: string | number | boolean) => Promise<void>; on: boolean }) {
  const { s, set, on } = props;
  const [line, setLine] = useState("");
  useEffect(() => {
    if (s.source !== "phone") return;
    let alive = true;
    const tick = async () => {
      const [{ phoneLine }, info] = await Promise.all([import("../../lib/camera/phoneCam"), invoke<PhoneCamInfo>("phone_cam_info").catch(() => null)]);
      if (alive) setLine(phoneLine(info, on));
    };
    void tick();
    const t = window.setInterval(() => void tick(), 1500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [s.source, on]);
  const pick = async (v: string) => {
    await set("source", v);
    void import("../../lib/camera/stream").then((m) => m.reopen());
  };
  return (
    <>
      <Row label="Camera source" sub="The phone works over your private link (Tailscale or home Wi-Fi)">
        <select className="cam-sel" value={s.source} onChange={(e) => void pick(e.target.value)} aria-label="Camera source">
          <option value="pc">This PC's camera</option>
          <option value="phone">Phone camera</option>
        </select>
      </Row>
      {s.source === "phone" && <p className="cam-muted" role="status">{line || "Checking for your phone…"}</p>}
    </>
  );
}
