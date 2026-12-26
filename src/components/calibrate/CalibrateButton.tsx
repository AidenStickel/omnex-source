// The "Calibrate voice & commands" / "Calibrate camera" button (Voice page header, Companion page cards, setup
// wizard). Tiny on purpose: it only asks the calibration host (CalibrateHost.tsx, in the app shell) to open the
// window, which loads when needed.
import { openCalibration } from "../../lib/calibrate/events";
import { TOOL_TITLES } from "../../lib/calibrate/tools";

export function CalibrateButton(props: { tool: "voice" | "camera"; small?: boolean; primary?: boolean; label?: string }) {
  const label = props.label ?? TOOL_TITLES[props.tool];
  return (
    <button type="button" className={`btn${props.small ? " btn-sm" : ""}${props.primary ? " btn-primary" : ""}`} onClick={() => openCalibration(props.tool)} title="Step by step; stop any time and continue later">
      🎯 {label}
    </button>
  );
}
