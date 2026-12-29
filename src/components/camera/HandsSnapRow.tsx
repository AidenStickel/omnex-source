// Camera page → Gestures → Hands on screen: flicks and full screen (loaded on its own). Flick sensitivity, flick up
// to maximize, edge drops (top: full screen, sides: half, corners: quarter), a maximized window let go where it was
// grabbed goes full screen again, and a quick double pinch on a title bar toggles full screen
// (lib/camera/handscreen/flick.ts, snapzone.ts).
import type { HandScreenCfg } from "../../lib/camera/handscreen/activate";
import type { FlickSens } from "../../lib/camera/handscreen/flick";
import { Check, Row, Seg } from "./CamParts";

export default function HandsSnapRow(props: { c: HandScreenCfg; set: <K extends keyof HandScreenCfg>(k: K, v: HandScreenCfg[K]) => void }) {
  const { c, set } = props;
  return (
    <>
      <Row label="Flick sensitivity" sub="High counts smaller, slower flicks. Low needs a sharp flick">
        <Seg<FlickSens> label="Flick sensitivity" value={c.flickSens} options={[["low", "Low"], ["medium", "Medium"], ["high", "High"]]} onChange={(x) => set("flickSens", x)} />
      </Row>
      <Row label="Full screen" sub="Drag to a monitor's top edge for full screen, a side for half, a corner for a quarter. An outline shows where it goes before you let go">
        <span className="cam-row">
          <Check on={c.flickUp} label="Flick up maximizes" onChange={(x) => set("flickUp", x)} />
          <Check on={c.edges} label="Edge snapping" onChange={(x) => set("edges", x)} />
          <Check on={c.inPlace} label="Let go in place: back to full screen" onChange={(x) => set("inPlace", x)} />
          <Check on={c.dblTitle} label="Double pinch title bar" onChange={(x) => set("dblTitle", x)} />
        </span>
      </Row>
    </>
  );
}
