// Camera page → Gestures (Part 6): one gesture in the Active or Disabled list. The switch turns it on or off, the
// button moves it to the other list (or drag it there), and Edit opens its action (a built-in one or any voice
// command), its sensitivity and Delete.
import { useEffect, useState, type ReactNode } from "react";
import { ACTION_LABEL, ACTIONS, SENS_LABEL, sensLevel, type Item, type Sens } from "../../lib/camera/gestureCfg";
import { capital, KIND_LABEL, type GDef } from "../../lib/camera/gestureList";
import { Row, Seg } from "./CamParts";

export interface RowOps {
  setOn: (on: boolean) => void;
  setAction: (a: string) => void;
  setSens: (s: Sens) => void;
  remove: () => void;
}

export function GestureRow(props: { def: GDef; item: Item; does: string; dflt: string; global: number; hot: string | null; ops: RowOps; acts?: ReactNode }) {
  const { def, item, ops } = props;
  const [open, setOpen] = useState(false);
  const isSay = item.action.startsWith("say:");
  const [mode, setMode] = useState<string>(isSay ? "say" : item.action);
  const [text, setText] = useState(isSay ? item.action.slice(4) : "");
  // A change made elsewhere (another window, Restore defaults) shows here.
  useEffect(() => {
    const say = item.action.startsWith("say:");
    setMode(say ? "say" : item.action);
    if (say) setText(item.action.slice(4));
  }, [item.action]);
  const custom = def.kind === "custom";
  const pickMode = (m: string) => {
    setMode(m);
    if (m !== "say") ops.setAction(m);
  };
  const sensSub = def.kind === "hand" ? `Default follows Gesture sensitivity in Settings (now ${SENS_LABEL[sensLevel(props.global)]})` : custom ? "How long you hold it" : def.kind === "draw" ? "How clearly you must draw the shape" : "How sure the camera must be";
  return (
    <div
      className={"cam-g" + (props.hot !== null ? " hot" : "")}
      draggable
      onDragStart={(e) => e.dataTransfer?.setData("text/plain", def.id)}
      aria-label={def.label}
    >
      <div className="cam-row">
        <label className="cam-check">
          <input type="checkbox" checked={item.on} onChange={(e) => ops.setOn(e.target.checked)} aria-label={`${def.label}: on`} /> <b>{def.label}</b>
        </label>
        <span className="k">{KIND_LABEL[def.kind]}</span>
        <span className="grow cam-muted">{props.hot !== null ? `Seen! Would run: ${props.hot || "nothing"}` : capital(props.does) || "Does nothing yet"}</span>
        <button className="btn btn-sm" onClick={() => ops.setOn(!item.on)} title={item.on ? "Move to Disabled" : "Move to Active"}>
          {item.on ? "Disable" : "Enable"}
        </button>
        <button className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Done" : "Edit"}
        </button>
      </div>
      {open && (
        <div className="cam-gedit">
          <Row label="Action" sub={props.dflt ? `Default: ${props.dflt}` : "Default: nothing"}>
            <select className="cam-sel" value={mode} onChange={(e) => pickMode(e.target.value)} aria-label={`${def.label}: action`}>
              <option value="">Default</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>{ACTION_LABEL[a]}</option>
              ))}
              <option value="say">Voice command…</option>
            </select>
          </Row>
          {mode === "say" && (
            <div className="cam-row">
              <input
                className="input grow"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && text.trim() && ops.setAction(`say:${text.trim()}`)}
                placeholder="A command, as you'd say it (“open music”)"
                aria-label={`${def.label}: voice command`}
              />
              <button className="btn btn-sm" disabled={!text.trim()} onClick={() => ops.setAction(`say:${text.trim()}`)}>Save</button>
            </div>
          )}
          {props.acts && (
            <Row label="All actions" sub="Tick one or more; each can apply any time or only in one context">
              {props.acts}
            </Row>
          )}
          {def.sensable ? (
            <Row label="Sensitivity" sub={sensSub}>
              <Seg label={`${def.label}: sensitivity`} value={item.sens} onChange={ops.setSens} options={(["", "careful", "normal", "easy"] as Sens[]).map((s) => [s, SENS_LABEL[s]])} />
            </Row>
          ) : (
            <p className="cam-muted">Sensitivity: fixed for head and body moves.</p>
          )}
          <div className="cam-row">
            <button className="link-btn" onClick={ops.remove}>{custom ? "Delete for good" : "Delete"}</button>
            <span className="cam-muted">{custom ? "Removes this taught gesture and its examples." : "Hides it; Restore defaults brings it back."}</span>
          </div>
        </div>
      )}
    </div>
  );
}
