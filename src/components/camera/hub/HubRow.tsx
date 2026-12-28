// Gestures hub: one row of the "what can I do" guide: the gesture, how to do it, what it does now (its ticked
// actions), a reliability badge, an on/off switch, and Edit for the full action list, sensitivity, practice and
// calibrate (the same settings as the Gestures tab).
import { useState } from "react";
import { SENS_LABEL, setOn, setSens, type GestureCfg, type Item, type Sens } from "../../../lib/camera/gestureCfg";
import { capital, KIND_LABEL, type GDef } from "../../../lib/camera/gestureList";
import { howTo } from "../../../lib/camera/hub/guide";
import { advice, BADGE_LABEL, score, type GStat } from "../../../lib/camera/hub/reliability";
import { Row, Seg } from "../CamParts";
import { ActList } from "./ActList";

export function calibrateFor(section: string) {
  void import("../../../lib/calibrate/events").then((m) => (section === "teach" ? m.openCalibration("gesture") : m.openCalibration("camera", [section])));
}

export function HubRow(props: { def: GDef; item: Item; does: string; cmd: string; cfg: GestureCfg; save: (c: GestureCfg) => void; stat: GStat | undefined; lit: number | null; onPractice: (id: string) => void }) {
  const { def, item, cfg, save } = props;
  const [open, setOpen] = useState(false);
  const sc = score(props.stat);
  const tip = advice(def.id, sc.badge);
  return (
    <div className={"cam-g hub-row" + (props.lit !== null ? " hot" : "") + (item.on ? "" : " off")} aria-label={def.label}>
      <div className="cam-row">
        <label className="cam-check">
          <input type="checkbox" checked={item.on} onChange={(e) => save(setOn(cfg, def.id, e.target.checked))} aria-label={`${def.label}: on`} /> <b>{def.label}</b>
        </label>
        <span className="k">{KIND_LABEL[def.kind]}</span>
        <span className={`hub-badge ${sc.badge}`} title={sc.n ? `${Math.round(sc.rate * 100)}% from ${sc.n} tries and uses${props.stat?.miss || props.stat?.near ? `; ${props.stat.miss} missed, ${props.stat.near} near misses` : ""}` : "No tries yet"}>
          {BADGE_LABEL[sc.badge]}
        </span>
        <span className="grow" />
        <button className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Done" : "Edit"}
        </button>
      </div>
      <div className="hub-how">
        <span className="cam-muted">{howTo(def.id)}</span>
        <span className="hub-does">{props.lit !== null ? `Seen! ${Math.round(props.lit * 100)}% sure` : item.on ? capital(props.does) || "Does nothing yet" : "Off"}</span>
      </div>
      {open && (
        <div className="cam-gedit">
          <ActList id={def.id} label={def.label} item={item} cfg={cfg} save={save} cmd={props.cmd} />
          {def.sensable ? (
            <Row label="Sensitivity" sub="Careful: fewer mistakes. Easy: reacts sooner.">
              <Seg label={`${def.label}: sensitivity`} value={item.sens} onChange={(v: Sens) => save(setSens(cfg, def.id, v))} options={(["", "careful", "normal", "easy"] as Sens[]).map((s) => [s, SENS_LABEL[s]])} />
            </Row>
          ) : (
            <p className="cam-muted">{def.kind === "face" ? "Face sensitivity is in Settings, Face." : "Sensitivity: fixed for head and body moves (Settings, Body)."}</p>
          )}
          <div className="cam-row">
            <button className="btn btn-sm" onClick={() => props.onPractice(def.id)}>Practice it</button>
            <button className="btn btn-sm" onClick={() => calibrateFor(tip.calibrate)}>{tip.calibrate === "teach" ? "Teach it again" : "Calibrate"}</button>
            {tip.text && <span className="cam-muted grow">{tip.text}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
