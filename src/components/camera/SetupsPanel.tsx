// Camera page → Settings → Tracking, advanced calibration: setups (camera + light, each with its own learned data,
// picked automatically) with merge and delete, the frames setting (points only, or points plus small hand and face
// pictures kept on this PC), your custom gestures, and the calibration buttons. Nothing here is synced.
import { useEffect, useState } from "react";
import { askYes } from "../../lib/ask";
import { CALFRAMES_LABEL, type CalFrames } from "../../lib/camera/track/trackSettings";
import type { Setup } from "../../lib/camera/track/setups";
import type { CustomGesture } from "../../lib/camera/track/custom";
import { CalibrateButton } from "../calibrate/CalibrateButton";
import { Panel, Row, Seg } from "./CamParts";
import { useTrack } from "./useTrack";

const sync = () => import("../../lib/camera/track/setupSync");
const smartMod = () => import("../../lib/camera/track/smart");

export function SetupsPanel() {
  const { t, set } = useTrack();
  const [setups, setSetups] = useState<Setup[]>([]);
  const [active, setActive] = useState("");
  const [custom, setCustom] = useState<CustomGesture[]>([]);
  const [crops, setCrops] = useState(0);
  const [msg, setMsg] = useState("");
  const [drift, setDrift] = useState<{ section: string; title: string; reasons: string[] }[]>([]);

  const read = async () => {
    const [s, m, c] = await Promise.all([sync(), smartMod(), import("../../lib/camera/track/crops")]);
    setSetups(s.setupList().list);
    setActive(m.setupNow());
    setCustom(m.customGestures());
    setCrops(await c.cropCount());
    setDrift(await (await import("../calibrate/camera/cameraDrift")).cameraDrift().catch(() => []));
  };
  useEffect(() => {
    void read();
    const iv = window.setInterval(() => void read(), 15000);
    return () => window.clearInterval(iv);
  }, []);

  const merge = async (s: Setup) => {
    if (!(await askYes(`Add what “${s.name}” learned to the setup in use, then remove it?`))) return;
    await (await sync()).mergeSetup(s.id);
    setMsg(`Merged ${s.name}.`);
    void read();
  };
  const del = async (s: Setup) => {
    if (!(await askYes(`Delete “${s.name}” and what it learned? This can't be undone.`))) return;
    (await sync()).deleteSetup(s.id);
    setMsg(`Deleted ${s.name}.`);
    void read();
  };
  const delGesture = async (g: CustomGesture) => {
    if (!(await askYes(`Forget the gesture “${g.name}”?`))) return;
    (await smartMod()).deleteCustom(g.id);
    (await import("../../lib/camera/track/seeing")).resetCustomReader();
    void read();
  };
  const dropCrops = async () => {
    if (!(await askYes(`Delete all ${crops} kept calibration pictures?`))) return;
    await (await import("../../lib/camera/track/crops")).dropCrops();
    void read();
  };

  return (
    <Panel title="Calibration and setups" right="per person, never synced">
      <div className="cam-row">
        <CalibrateButton tool="camera" primary />
        <button className="btn" onClick={() => void import("../../lib/calibrate/events").then((m) => m.openCalibration("gesture"))}>✨ Teach a new gesture</button>
      </div>
      {drift.map((d) => (
        <Row key={d.section} label={`${d.title} needs a refresh`} sub={d.reasons.join(" ")}>
          <button className="btn btn-sm" onClick={() => void import("../../lib/calibrate/events").then((m) => m.openCalibration("camera", [d.section]))}>Recalibrate this</button>
        </Row>
      ))}
      <p className="cam-muted">Each camera and light (bright, normal, dim) keeps its own learned data, picked on its own once the light has been steady for a minute. A new one starts from the one in use.</p>
      {setups.map((s) => (
        <Row key={s.id} label={s.name || s.id} sub={s.id === active ? "In use now" : undefined}>
          {s.id !== active && (
            <span className="cam-row">
              <button className="btn btn-sm" onClick={() => void merge(s)}>Merge into the one in use</button>
              {s.id !== "default" && <button className="btn btn-sm" onClick={() => void del(s)}>Delete</button>}
            </span>
          )}
        </Row>
      ))}
      {!setups.length && <p className="cam-muted">No setups yet: the first one is made the next time the camera tracks your hands.</p>}
      <Row label="Calibration pictures" sub={t.calFrames === "crops" ? `${crops} kept on this PC` : "Points only: no pictures are kept"}>
        <Seg label="Calibration pictures" value={t.calFrames} onChange={(v) => set("calFrames", v as CalFrames)} options={(Object.keys(CALFRAMES_LABEL) as CalFrames[]).map((k) => [k, CALFRAMES_LABEL[k]])} />
      </Row>
      {crops > 0 && (
        <div className="cam-row">
          <button className="btn btn-sm" onClick={() => void dropCrops()}>Delete the kept pictures</button>
        </div>
      )}
      <Row label="Your gestures" sub={custom.length ? undefined : "None yet"}>
        <span />
      </Row>
      {custom.map((g) => (
        <Row key={g.id} label={g.name} sub={g.cmd ? `Runs “${g.cmd}”` : "No command"}>
          <button className="btn btn-sm" onClick={() => void delGesture(g)}>Forget</button>
        </Row>
      ))}
      {msg && <p className="cam-muted" role="status">{msg}</p>}
    </Panel>
  );
}
