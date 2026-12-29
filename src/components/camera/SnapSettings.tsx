// Camera page → Settings → Hands-free mouse → Snap to buttons (loaded on its own): the cursor is eased onto the
// closest button, link, tab, menu item, checkbox or text box, so a pinch lands on target despite hand jitter. On or
// off, how strongly it pulls, how near counts, how sticky it is, and where it never snaps. Rust: camera/snap.rs.
import { useEffect, useState } from "react";
import { PULL_LABEL, STICK_LABEL, snapAppList, type MouseCfg, type SnapPull, type SnapStick } from "../../lib/camera/mouse/mouseCfg";
import { Check, Panel, Row, Seg } from "./CamParts";
import type { SetMouse } from "./useMouse";

const PULL_SUB: Record<SnapPull, string> = {
  off: "No pull: the cursor follows your hand, but a pinch still lands on the control",
  light: "About halfway to the middle of the control",
  medium: "Most of the way to the middle of the control",
  strong: "Right onto the middle of the control",
};
const STICK_SUB: Record<SnapStick, string> = {
  low: "Lets go as soon as your hand leaves the control",
  medium: "Holds on until your hand is a little past the edge",
  high: "Holds on until your hand is well past the edge",
};

export default function SnapSettings(props: { m: MouseCfg; set: SetMouse; supported: boolean | null }) {
  const { m, set } = props;
  const [apps, setApps] = useState(m.snapApps);
  useEffect(() => setApps(m.snapApps), [m.snapApps]);
  const list = snapAppList(apps);
  return (
    <Panel title="Snap to buttons" right={m.snap ? "On" : "Off"}>
      <p className="cam-muted">Get the cursor near a button, link, tab, menu item, checkbox or text box and it settles onto it. A pinch then clicks the middle of that control. Hands on screen taps use it too. Fast moves never snap.</p>
      {props.supported === false && <p className="cam-muted">Snapping works on Windows. Here the cursor follows your hand as it is.</p>}
      <Row label="Snap to buttons" sub="Windows: reads the controls near the cursor about 10 times a second while mouse mode is on">
        <Check on={m.snap} label="Snap to buttons" onChange={(v) => set("snap", v)} />
      </Row>
      {m.snap && (
        <>
          <Row label="Pull strength" sub={PULL_SUB[m.snapPull]}>
            <Seg<SnapPull> label="Pull strength" value={m.snapPull} onChange={(v) => set("snapPull", v)} options={(Object.keys(PULL_LABEL) as SnapPull[]).map((k) => [k, PULL_LABEL[k]])} />
          </Row>
          <Row label="Snap radius" sub={`${m.snapRadius} px from the cursor to the edge of a control`}>
            <input type="range" min={10} max={120} step={5} value={m.snapRadius} onChange={(e) => set("snapRadius", Number(e.target.value))} aria-label="Snap radius in pixels" />
          </Row>
          <Row label="Stickiness" sub={STICK_SUB[m.snapStick]}>
            <Seg<SnapStick> label="Stickiness" value={m.snapStick} onChange={(v) => set("snapStick", v)} options={(Object.keys(STICK_LABEL) as SnapStick[]).map((k) => [k, STICK_LABEL[k]])} />
          </Row>
          <Row label="Skip full-screen apps" sub="Games and full-screen videos never snap">
            <Check on={m.snapSkipFull} label="Skip full-screen apps" onChange={(v) => set("snapSkipFull", v)} />
          </Row>
          <Row label="Never snap in" sub={list.length ? `${list.length} program${list.length === 1 ? "" : "s"}: ${list.join(", ")}` : "Program names, separated by commas (for example game.exe, steam)"}>
            <input
              className="cam-sel"
              type="text"
              value={apps}
              placeholder="game.exe, steam"
              aria-label="Programs that never snap"
              onChange={(e) => setApps(e.target.value)}
              onBlur={() => apps !== m.snapApps && set("snapApps", apps)}
              onKeyDown={(e) => e.key === "Enter" && apps !== m.snapApps && set("snapApps", apps)}
            />
          </Row>
          <p className="cam-muted">While snapped, the cursor ring turns green. Close buttons never pull the cursor. Dragging turns snapping off until you let go.</p>
        </>
      )}
    </Panel>
  );
}
