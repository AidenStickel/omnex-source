// Camera page → Gestures → Hands-free mouse: turn the finger or head mouse on and off, see how each works, and get
// to its settings (speed, smoothing, click, auto-off, calibrating the corners) in Settings → Hands-free mouse.
import { useState } from "react";
import { ACTIVATE_LABEL, MODE_LABEL, type MouseMode } from "../../lib/camera/mouse/mouseCfg";
import { CAMERA_TAB } from "../../lib/camera/events";
import { Panel } from "./CamParts";
import { useMouseCfg, useMouseView } from "./useMouse";

const how = (mode: MouseMode, click: string) =>
  mode === "finger"
    ? ["Point with your index finger to move the cursor.", "Pinch (thumb + index) and let go to click.", "Pinch and hold to drag; let go to drop.", "Pinch your thumb and middle finger to right-click.", "Index and middle fingers up together, then move up or down, to scroll."]
    : ["Move your head (your nose leads) to move the cursor.", `${click} to click; hold it a little longer to right-click.`, "Keep your face in view."];

export function MousePanel() {
  const v = useMouseView();
  const { m } = useMouseCfg();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (mode: MouseMode | null) => {
    setBusy(true);
    const c = await import("../../lib/camera/mouse/control");
    setMsg(mode ? await c.startMouse(mode, "button") : await c.stopMouse("button"));
    setBusy(false);
  };
  const settings = () => window.dispatchEvent(new CustomEvent(CAMERA_TAB, { detail: "settings:mouse" }));
  const shown: MouseMode = v.on ? v.mode : m.mode;
  const click = m.click === "longBlink" ? "Close your eyes for about half a second" : m.click === "blink" ? "Blink" : m.click === "mouth" ? "Open your mouth briefly" : "Hold still for a second";
  const turnOn = m.activate === "none" ? "Say “mouse mode on” or press a button here." : `Hold ${m.activate === "palm" ? "an open palm" : "a fist"} up for 2 seconds, say “mouse mode on”, or press a button here.`;
  return (
    <Panel title="Hands-free mouse" right={v.on ? `${MODE_LABEL[v.mode]} on` : "Off"}>
      <p className="cam-muted">Control the real mouse with your hand or your head. It never turns on by itself: {turnOn} While it's on, other gestures pause, a ring follows the cursor, and it turns off after {m.autoOffSecs} seconds without seeing you.</p>
      {v.supported === false && <p className="cam-err" role="alert">The hands-free mouse works on Windows and Mac for now. It isn't supported on this OS yet.</p>}
      <div className="cam-row">
        {v.on ? (
          <button className="btn btn-danger" disabled={busy} onClick={() => void go(null)}>Turn mouse mode off</button>
        ) : (
          <>
            <button className="btn btn-primary" disabled={busy || v.supported === false} onClick={() => void go("finger")}>Finger mouse on</button>
            <button className="btn" disabled={busy || v.supported === false} onClick={() => void go("head")}>Head mouse on</button>
          </>
        )}
        <button className="link-btn" onClick={settings}>Mouse settings and calibration</button>
      </div>
      {v.hold > 0 && !v.on && <p className="cam-muted" role="status">Keep holding… {Math.round(v.hold * 100)}%</p>}
      {v.on && v.left < m.autoOffSecs && <p className="cam-muted" role="status">I can't see you: off in {v.left} s.</p>}
      <p className="cam-muted" role="status">{msg || v.msg}</p>
      <b>{MODE_LABEL[shown]}</b>
      <ul className="cam-hands">
        {how(shown, click).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <p className="cam-muted">Turn on or off: {ACTIVATE_LABEL[m.activate].toLowerCase()}, “mouse mode on / off”, “finger mouse”, “head mouse”. Any gesture can also get the “Mouse mode on / off” action below. Camera games ignore mouse mode.</p>
    </Panel>
  );
}
