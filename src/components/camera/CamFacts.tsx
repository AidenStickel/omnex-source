// Pill Tabs Camera hub (Clean Slate A, docs/overhaul-looks/preview/r2-cs-a.js "camera"): three plain facts under
// the camera view: the gesture profile (and whether it switches by context), the hands-free mouse, and whether
// anything may leave this PC. Each one opens the place where it is changed.
import { CAMERA_TAB } from "../../lib/camera/events";
import { CTX_SHORT } from "../../lib/camera/hub/context";
import { listProfiles } from "../../lib/camera/hub/profiles";
import type { CameraSettings } from "../../lib/camera/settings";
import { LineIco } from "../argus/LineIco";
import { useHub } from "./hub/useHub";
import { useMouseView } from "./useMouse";

const open = (t: string) => window.dispatchEvent(new CustomEvent(CAMERA_TAB, { detail: t }));

export function CamFacts(props: { s: CameraSettings }) {
  const hub = useHub();
  const mouse = useMouseView();
  const prof = listProfiles(hub.prof).find((p) => p.active);
  const cloud = Object.values(props.s.where).filter((w) => w !== "local").length;
  return (
    <div className="cam-facts" role="group" aria-label="Camera facts">
      <button className="cam-fact" onClick={() => open("hub:guide")} title="Change the profile in “What can I do?”">
        <LineIco n="auto" />
        <b>Profile: {prof?.name ?? "My gestures"}</b>
        <small>{hub.prof.force ? `Locked to ${CTX_SHORT[hub.prof.force]}` : "Switches by context"}</small>
      </button>
      <button className="cam-fact" onClick={() => open("mouse")} title="Finger and head mouse settings (Gestures)">
        <LineIco n="mouse" />
        <b>Hands-free mouse</b>
        <small>{mouse.on ? (mouse.mode === "head" ? "On · head" : "On · finger") : "Off"}</small>
      </button>
      <button className="cam-fact" onClick={() => open("settings:privacy")} title="Privacy & cloud settings">
        <LineIco n="lock" />
        <b>{cloud ? "Cloud allowed" : "Stays on this PC"}</b>
        <small>{cloud ? `${cloud} feature${cloud === 1 ? "" : "s"} may ask the cloud` : "No frames leave"}</small>
      </button>
    </div>
  );
}
