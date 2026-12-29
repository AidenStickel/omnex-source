// Camera page → Gestures (Part 6, owner's 5 answers): "What your hands do" in plain words; a search box; the Try-it
// test (do a gesture: the list highlights what the camera saw and what it would run, and nothing runs); Active and
// Disabled lists (a button or a drag moves a gesture between them); per gesture an on/off switch, an action and a
// sensitivity; Delete (a built-in hides until Restore defaults, a taught gesture goes for good after a confirm);
// Teach a new gesture. Covers the 8 hand gestures, the signs and moves (air-drawn shapes too: they work everywhere,
// not just in the air-drawing game), finger counts 1-5 and taught gestures.
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { askYes } from "../../lib/ask";
import { hiddenCount, hide, itemOf, removeItem, restoreDefaults, setAction, setOn, setSens, type GestureCfg } from "../../lib/camera/gestureCfg";
import { actionText, catalog, defaultText, doesText, filterGestures, summary, type GDef } from "../../lib/camera/gestureList";
import { WHEN_LABEL, type CameraSettings, type When } from "../../lib/camera/settings";
import { Panel, Row, Seg } from "./CamParts";
import { GestureRow } from "./GestureRow";
import { useGestures } from "./useGestures";
import { MousePanel } from "./MousePanel";
import { HandScreenPanel } from "./HandScreenPanel";
import { LearnedSwipes } from "./LearnedSwipes";
import { ActList } from "./hub/ActList";
import { useHandMoves } from "./useHandMoves";

const HandsPlusPanel = lazy(() => import("./HandsPlusPanel"));

interface Seen {
  id: string;
  action: string | null;
  at: number;
}

function List(props: { title: string; on: boolean; defs: GDef[]; cfg: GestureCfg; save: (c: GestureCfg) => void; row: (d: GDef) => ReactNode; empty: string }) {
  const [over, setOver] = useState(false);
  return (
    <Panel title={`${props.title} (${props.defs.length})`} right={props.on ? "these run" : "these do nothing"}>
      <div
        className={"cam-glist" + (over ? " drop" : "")}
        role="list"
        aria-label={props.title}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const id = e.dataTransfer?.getData("text/plain");
          if (id) props.save(setOn(props.cfg, id, props.on));
        }}
      >
        {props.defs.length ? props.defs.map(props.row) : <p className="cam-muted">{props.empty}</p>}
      </div>
    </Panel>
  );
}

export function GesturesPanel(props: { s: CameraSettings; set: (k: string, v: string | number | boolean) => Promise<void>; on: boolean; onCameraOn: () => void }) {
  const { s } = props;
  const { cfg, save, customs, deleteTaught } = useGestures();
  const [q, setQ] = useState("");
  const [trying, setTrying] = useState(false);
  const [seen, setSeen] = useState<Seen | null>(null);
  const moves = useHandMoves();
  const defs = useMemo(() => catalog(customs, moves), [customs, moves]);
  const cmdOf = (id: string) => customs.find((c) => `sign:custom:${c.id}` === id)?.cmd ?? "";
  const does = (d: GDef) => doesText(cfg, d.id, cmdOf(d.id));
  const visible = filterGestures(
    defs.filter((d) => !itemOf(cfg, d.id).hidden),
    q,
    does,
  );
  const active = visible.filter((d) => itemOf(cfg, d.id).on);
  const disabled = visible.filter((d) => !itemOf(cfg, d.id).on);
  const hidden = hiddenCount(cfg);

  // Try-it: the loop watches hands (even with Gestures off) and reports what it would run; nothing runs.
  useEffect(() => {
    if (!trying || !props.on) return;
    let un: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/gestureRun").then((m) => {
      if (!alive) return;
      m.setTryIt(true);
      un = m.onTry((x) => setSeen(x));
    });
    void import("../../lib/camera/loop").then((l) => {
      if (alive) void l.want("try", true);
    });
    return () => {
      alive = false;
      un?.();
      void import("../../lib/camera/gestureRun").then((m) => m.setTryIt(false));
      void import("../../lib/camera/loop").then((l) => l.want("try", false));
    };
  }, [trying, props.on]);
  // What it saw stays highlighted for a few seconds.
  useEffect(() => {
    if (!seen) return;
    const t = window.setTimeout(() => setSeen(null), 4000);
    return () => window.clearTimeout(t);
  }, [seen]);
  const fresh = seen && defs.some((d) => d.id === seen.id) ? seen : null;
  const seenDef = fresh ? defs.find((d) => d.id === fresh.id) : null;

  const remove = async (d: GDef) => {
    if (d.id.startsWith("hands:move:")) {
      if (!(await askYes(`Delete the hand move “${d.label.replace(/^Move: /, "")}” for good?`))) return;
      (await import("../../lib/camera/handsplus/store")).deleteMove(d.id.slice("hands:move:".length));
      return save(removeItem(cfg, d.id));
    }
    if (d.kind !== "custom") return save(hide(cfg, d.id));
    if (!(await askYes(`Delete the taught gesture “${d.label}” for good? Its examples are removed too.`))) return;
    await deleteTaught(d.id.slice("sign:custom:".length));
  };
  const row = (d: GDef) => (
    <GestureRow
      key={d.id}
      def={d}
      item={itemOf(cfg, d.id)}
      does={does(d)}
      dflt={defaultText(d.id, cmdOf(d.id))}
      global={s.sensitivity}
      hot={fresh?.id === d.id ? (fresh.action ? actionText(fresh.action) : "") : null}
      ops={{
        setOn: (v) => save(setOn(cfg, d.id, v)),
        setAction: (a) => save(setAction(cfg, d.id, a)),
        setSens: (v) => save(setSens(cfg, d.id, v)),
        remove: () => void remove(d),
      }}
      acts={<ActList id={d.id} label={d.label} item={itemOf(cfg, d.id)} cfg={cfg} save={save} cmd={cmdOf(d.id)} />}
    />
  );
  const lines = summary(cfg, defs, cmdOf);
  const gestOff = s.when.gestures === "off";
  return (
    <>
      <Panel title="What your hands do" right={gestOff ? "Gestures are off" : WHEN_LABEL[s.when.gestures]}>
        <Row label="Gestures" sub="When the camera may watch your hands">
          <Seg<When> label="Gestures: camera may be on" value={s.when.gestures} onChange={(v) => void props.set("when.gestures", v)} options={[["off", "Off"], ["use", "Only while I use it"], ["always", "Whenever Omnex runs"]]} />
        </Row>
        {lines.length ? (
          <ul className="cam-hands">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : (
          <p className="cam-muted">No gesture does anything right now.</p>
        )}
        <p className="cam-muted">Air drawings work everywhere: hold the pen sign still for a moment (index finger up or a pinch, as "Air pen down" says in Tracking settings), draw a check, X, circle or arrow, then lift the pen.</p>
        <p className="cam-muted">Games ignore these settings: in a game your hands do what the game says.</p>
      </Panel>
      <LearnedSwipes />
      <MousePanel />
      <HandScreenPanel />
      <Suspense fallback={null}>
        <HandsPlusPanel cfg={cfg} save={save} />
      </Suspense>
      <Panel title="Find and test">
        <div className="cam-row">
          <input className="input grow" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: “pause”, “swipe”, “thumbs”…" aria-label="Search gestures" />
          <button className="btn" onClick={() => void import("../../lib/calibrate/events").then((m) => m.openCalibration("gesture"))}>✨ Teach a new gesture</button>
        </div>
        <div className="cam-row">
          {props.on ? (
            <button className={"btn" + (trying ? " btn-primary" : "")} aria-pressed={trying} onClick={() => (setTrying(!trying), setSeen(null))}>
              {trying ? "Stop Try-it" : "Try it"}
            </button>
          ) : (
            <>
              <span className="cam-muted">Try-it needs the camera.</span>
              <button className="btn" onClick={props.onCameraOn}>Turn camera on</button>
            </>
          )}
          <span className="cam-muted grow" role="status">
            {trying && props.on
              ? seenDef && fresh
                ? `Saw: ${seenDef.label}. Would run: ${fresh.action ? actionText(fresh.action) : "nothing"}. Nothing ran.`
                : "Do a gesture in front of the camera. Nothing runs while you try."
              : "Try a gesture to see what the camera sees and what it would run."}
          </span>
        </div>
        <div className="cam-row">
          {hidden > 0 && <span className="cam-muted">{hidden} deleted.</span>}
          <button
            className="link-btn"
            onClick={() => void askYes("Put every built-in gesture back as it came (shown, on, default action and sensitivity)? Taught gestures stay as they are.").then((y) => y && save(restoreDefaults(cfg)))}
          >
            Restore defaults
          </button>
        </div>
      </Panel>
      <List title="Active" on={true} defs={active} cfg={cfg} save={save} row={row} empty={q ? "No active gesture matches." : "Nothing is active. Enable a gesture below."} />
      <List title="Disabled" on={false} defs={disabled} cfg={cfg} save={save} row={row} empty={q ? "No disabled gesture matches." : "Nothing is disabled."} />
    </>
  );
}
