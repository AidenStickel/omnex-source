// Camera page → Gestures → Hands on: your hand moves (owner's answer 6). Record your own (show it 3 to 5 times, then
// once more as a check) or pick one from the library, choose the hand shape it is drawn with and what it runs (keys,
// an app, a voice or Argus command, a macro, or any built-in action). Each move also shows in the Active / Disabled
// lists below (on / off, change, delete, Try-it). Rename here. They run while hands on or mouse mode is on.
import { useEffect, useRef, useState } from "react";
import { setAction, validAction, itemOf, type GestureCfg } from "../../lib/camera/gestureCfg";
import { actionText } from "../../lib/camera/gestureList";
import { moveKey } from "../../lib/camera/handsplus/catalog";
import { fromLibrary, LIBRARY, moveId, type HandMove } from "../../lib/camera/handsplus/moves";
import { MoveRecorder } from "../../lib/camera/handsplus/recorder";
import type { PlusPose } from "../../lib/camera/handsplus/poses";
import { Row } from "./CamParts";
import { useHandMoves } from "./useHandMoves";

const POSES: [PlusPose | "any", string][] = [["rock", "Index + pinky"], ["point", "Index finger (hands on screen only)"], ["palm", "Open hand"], ["three", "Three fingers"], ["any", "Any shape"]];
const PRESETS: [string, string][] = [
  ["key:ctrl+c", "Copy"],
  ["key:ctrl+v", "Paste"],
  ["key:ctrl+z", "Undo"],
  ["key:ctrl+s", "Save"],
  ["nextWindow", "Switch window"],
  ["showDesktop", "Show the desktop"],
  ["pauseMedia", "Play or pause"],
  ["nextSong", "Next song"],
  ["volumeUp", "Volume up"],
  ["volumeDown", "Volume down"],
];
const TYPED: [string, string, string][] = [
  ["app", "Open an app…", "An app's name, like Spotify"],
  ["key", "Press keys…", "Keys, like ctrl+shift+t"],
  ["say", "Voice or Argus command…", "As you'd say it, like “what's the weather”"],
  ["macro", "Macro…", "key:ctrl+a; key:ctrl+c; wait:300; app:notepad; key:ctrl+v"],
];

function ActionPick(props: { value: string; onChange: (a: string) => void; label: string }) {
  const [kind, setKind] = useState("");
  const [text, setText] = useState("");
  const typed = TYPED.find((t) => t[0] === kind);
  const go = () => {
    const a = `${kind}:${kind === "key" ? text.trim().toLowerCase() : text.trim()}`;
    if (validAction(a)) (props.onChange(a), setKind(""), setText(""));
  };
  return (
    <span className="cam-row">
      <select className="cam-sel" value={kind || (PRESETS.some((p) => p[0] === props.value) ? props.value : "")} aria-label={`${props.label}: runs`} onChange={(e) => (TYPED.some((t) => t[0] === e.target.value) ? setKind(e.target.value) : (setKind(""), props.onChange(e.target.value)))}>
        <option value="">{props.value ? `Runs: ${actionText(props.value)}` : "Pick what it runs…"}</option>
        {PRESETS.map(([a, l]) => (
          <option key={a} value={a}>{l}</option>
        ))}
        {TYPED.map(([k, l]) => (
          <option key={k} value={k}>{l}</option>
        ))}
      </select>
      {typed && (
        <>
          <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder={typed[2]} aria-label={`${props.label}: ${typed[1]}`} />
          <button className="btn btn-sm" disabled={!validAction(`${kind}:${text.trim()}`)} onClick={go}>Set</button>
        </>
      )}
    </span>
  );
}

/** Records takes from the camera's hands while open (the camera must be on with hands tracked). */
function Recorder(props: { list: HandMove[]; onSave: (m: HandMove, action: string) => void; onClose: () => void }) {
  const rec = useRef(new MoveRecorder());
  const [, tick] = useState(0);
  const [name, setName] = useState("");
  const [action, setActionV] = useState("");
  useEffect(() => {
    let alive = true;
    let timer = 0;
    void Promise.all([import("../../lib/camera/loop"), import("../../lib/camera/handsplus/poses")]).then(([lp, ps]) => {
      if (!alive) return;
      void lp.want("handMoves", true, { hands: true });
      timer = window.setInterval(() => {
        const h = lp.liveView().hands.find((x) => x.length >= 21);
        const pose = h ? ps.plusPose(h) : null;
        const tip = h ? (pose === "palm" ? ps.palmOf(h) : h[8]) : null;
        if (rec.current.update(pose, tip, h ? ps.palmOf(h).s : 0.1, performance.now())) tick((n) => n + 1);
      }, 33);
    });
    return () => {
      alive = false;
      window.clearInterval(timer);
      void import("../../lib/camera/loop").then((lp) => lp.want("handMoves", false));
    };
  }, []);
  const r = rec.current;
  const say =
    r.phase === "takes"
      ? r.takes.length < 3
        ? `Draw your move in the air, then hold still. Takes: ${r.takes.length} of 3 to 5.`
        : r.problem || `${r.takes.length} takes. Draw it again, or check it.`
      : r.phase === "check"
        ? "Now do it once more: it must be recognized."
        : r.phase === "passed"
          ? "Recognized. Name it and pick what it runs."
          : "That wasn't recognized. Try the check again, or start over.";
  const save = () => props.onSave({ ...r.draft(moveId(name, props.list), name.trim(), Date.now()) }, action);
  return (
    <div className="cam-box" role="group" aria-label="Record a hand move">
      <p className="cam-muted" role="status">{say}</p>
      <div className="cam-row">
        {r.phase === "takes" && <button className="btn" disabled={!!r.problem} onClick={() => (r.startCheck(), tick((n) => n + 1))}>Check it</button>}
        {r.phase === "failed" && <button className="btn" onClick={() => (r.retry(), tick((n) => n + 1))}>Try the check again</button>}
        <button className="btn" onClick={() => (r.reset(), tick((n) => n + 1))}>Start over</button>
        <button className="link-btn" onClick={props.onClose}>Cancel</button>
      </div>
      {r.phase === "passed" && (
        <div className="cam-row">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, like Big circle" aria-label="Move name" />
          <ActionPick value={action} onChange={setActionV} label="New move" />
          <button className="btn btn-primary" disabled={!name.trim() || !action} onClick={save}>Save</button>
        </div>
      )}
    </div>
  );
}

export default function HandMovesRows(props: { cfg: GestureCfg; save: (c: GestureCfg) => void }) {
  const list = useHandMoves();
  const [recording, setRecording] = useState(false);
  const [lib, setLib] = useState(LIBRARY[0].lib);
  const [pose, setPose] = useState<PlusPose | "any">("rock");
  const [libAction, setLibAction] = useState("");
  const [renaming, setRenaming] = useState("");
  const store = () => import("../../lib/camera/handsplus/store");
  const keep = async (m: HandMove, action: string) => {
    (await store()).saveMove(m);
    props.save(setAction(props.cfg, moveKey(m.id), action));
  };
  return (
    <>
      <Row label="My hand moves" sub="Shapes you draw in the air. Index + pinky is the default shape: in mouse mode your index finger moves the cursor">
        <span className="cam-row">
          <button className="btn" onClick={() => setRecording(!recording)}>{recording ? "Close the recorder" : "Record a move"}</button>
        </span>
      </Row>
      {recording && <Recorder list={list} onSave={(m, a) => void keep(m, a).then(() => setRecording(false))} onClose={() => setRecording(false)} />}
      <Row label="From the library" sub="Ready-made moves: pick one, the shape you draw it with, and what it runs">
        <span className="cam-row">
          <select className="cam-sel" value={lib} onChange={(e) => setLib(e.target.value)} aria-label="Library move">
            {LIBRARY.map((l) => (
              <option key={l.lib} value={l.lib}>{l.name}</option>
            ))}
          </select>
          <select className="cam-sel" value={pose} onChange={(e) => setPose(e.target.value as PlusPose | "any")} aria-label="Drawn with">
            {POSES.map(([p, l]) => (
              <option key={p} value={p}>{l}</option>
            ))}
          </select>
          <ActionPick value={libAction} onChange={setLibAction} label="Library move" />
          <button className="btn" disabled={!libAction} onClick={() => { const m = fromLibrary(lib, list, pose, Date.now()); if (m) void keep(m, libAction).then(() => setLibAction("")); }}>Add</button>
        </span>
      </Row>
      {list.map((m) => (
        <Row key={m.id} label={m.name} sub={`${m.lib ? "Library" : "Recorded"} · drawn with ${POSES.find((p) => p[0] === m.pose)?.[1].toLowerCase() ?? m.pose}`}>
          <span className="cam-row">
            <ActionPick value={itemOf(props.cfg, moveKey(m.id)).action} onChange={(a) => props.save(setAction(props.cfg, moveKey(m.id), a))} label={m.name} />
            {renaming === m.id ? (
              <input
                className="input"
                autoFocus
                defaultValue={m.name}
                aria-label={`New name for ${m.name}`}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                onBlur={(e) => {
                  const n = e.target.value;
                  setRenaming("");
                  void store().then((s) => s.renameMove(m.id, n));
                }}
              />
            ) : (
              <button className="link-btn" onClick={() => setRenaming(m.id)}>Rename</button>
            )}
          </span>
        </Row>
      ))}
    </>
  );
}
