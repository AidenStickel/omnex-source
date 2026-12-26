// Camera page → Moves: what CRT Bot does with your face, hands and body (Parts 2 and 3). Every behavior the owner
// made a setting: speaking, how often, sensitivity (default careful), long moods, the private mood log, what a
// thumbs up rates, face shortcuts, the pose uses and when the pose model runs. Also the live readings, to see what the
// camera notices. Sign and move commands moved to the Gestures tab (Part 6's gesture manager).
import { useEffect, useState } from "react";
import { EXPR_LABEL, type Expr } from "../../lib/camera/face";
import { FACE_MAPPABLE } from "../../lib/camera/moveCmds";
import { CAMERA_TAB } from "../../lib/camera/events";
import { LONG_LABEL, mapOf, OFTEN_LABEL, POSE_MODEL_LABEL, SHORTCUT_LABEL, SPEAK_LABEL, THUMBS_LABEL, type CameraPlus, type PoseModel } from "../../lib/camera/plus";
import type { CameraSettings } from "../../lib/camera/settings";
import type { Live } from "../../lib/camera/loop";
import { Check, Panel, Row, Seg } from "./CamParts";
import type { SetPlus } from "./usePlus";

const opts = <T extends string>(l: Record<T, string>) => Object.entries(l) as [T, string][];

/** A custom map editor: pick a sign or face, type the command it runs. */
function MapEditor(props: { ids: { id: string; label: string }[]; raw: string; onChange: (raw: string) => void; label: string }) {
  const m = mapOf(props.raw);
  const [id, setId] = useState(props.ids[0]?.id ?? "");
  const [cmd, setCmd] = useState("");
  const save = (next: Record<string, string>) => props.onChange(JSON.stringify(next));
  return (
    <div className="cam-map">
      {Object.entries(m).map(([k, v]) => (
        <div key={k} className="cam-row">
          <span className="grow">
            <b>{props.ids.find((x) => x.id === k)?.label ?? k}</b> → {v}
          </span>
          <button className="link-btn" onClick={() => save(Object.fromEntries(Object.entries(m).filter(([x]) => x !== k)))}>Remove</button>
        </div>
      ))}
      <div className="cam-row">
        <select value={id} onChange={(e) => setId(e.target.value)} aria-label={`${props.label}: which`}>
          {props.ids.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
        <input className="input grow" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="A command, as you'd say it (“open music”)" aria-label={`${props.label}: command`} />
        <button className="btn btn-sm" disabled={!cmd.trim()} onClick={() => (save({ ...m, [id]: cmd.trim() }), setCmd(""))}>Add</button>
      </div>
    </div>
  );
}

function MoodLogView() {
  const [log, setLog] = useState<Record<string, Partial<Record<Expr, number>>>>({});
  useEffect(() => void import("../../lib/camera/reactions").then((m) => setLog(m.readMoodLog())), []);
  const days = Object.keys(log).sort().slice(-7).reverse();
  if (!days.length) return <p className="cam-muted">No counts yet.</p>;
  return (
    <div className="cam-muted">
      {days.map((d) => (
        <div key={d}>
          <b>{d}</b>: {Object.entries(log[d]).map(([e, n]) => `${EXPR_LABEL[e as Expr] ?? e} ${n}`).join(", ")}
        </div>
      ))}
      <button className="link-btn" onClick={() => void import("../../lib/camera/reactions").then((m) => (m.clearMoodLog(), setLog({})))}>Delete the mood log</button>
    </div>
  );
}

function LiveReadings() {
  const [l, setL] = useState<Live | null>(null);
  useEffect(() => {
    let un: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/loop").then((m) => alive && (un = m.onLive(setL)));
    return () => ((alive = false), un?.());
  }, []);
  if (!l || (!l.scores && !l.signs.length && !l.body)) return <p className="cam-muted">Turn on “Watch me” in the preview to see what the camera reads.</p>;
  return (
    <p className="cam-muted" role="status">
      Face: {l.top ? EXPR_LABEL[l.top] : l.scores ? "relaxed" : "none"} · blinks {l.blinks} · winks {l.winks}
      {l.away ? " · looking away" : ""} · hands: {l.signs.join(", ") || "none"}
      {l.count !== null ? ` · ${l.count} fingers` : ""} · body: {l.body ? "seen" : "off"}
    </p>
  );
}

export function ReactPanel(props: { s: CameraSettings; p: CameraPlus; set: SetPlus; setCam: (k: string, v: string | number | boolean) => Promise<void> }) {
  const { s, p, set } = props;
  const exprOff = s.when.expressions === "off";
  return (
    <>
      <Panel title="Your expressions" right={exprOff ? "off: turn on below" : "CRT Bot reacts"}>
        <Row label="Read my expressions" sub="Smile, laugh, surprise, sad, angry, tired, wink, kiss, tongue, nod, shake…">
          <Seg label="Read my expressions" value={s.when.expressions} onChange={(v) => void props.setCam("when.expressions", v)} options={[["off", "Off"], ["use", "Only while I use it"], ["always", "Whenever Omnex runs"]]} />
        </Row>
        <Check on={s.mirror} label="Copy light expressions (smile back, wink back, nod back)" onChange={(v) => void props.setCam("mirror", v)} />
        <Row label="He says something">
          <Seg label="Speaking" value={p.speak} onChange={(v) => set("speak", v)} options={opts(SPEAK_LABEL)} />
        </Row>
        <Row label="How often" sub="For the same expression">
          <Seg label="How often" value={p.often} onChange={(v) => set("often", v)} options={opts(OFTEN_LABEL)} />
        </Row>
        <Row label="Sensitivity" sub={p.faceSens < 0.4 ? "Careful: only clear faces" : p.faceSens > 0.7 ? "Catches small ones" : "Balanced"}>
          <input type="range" min={0} max={1} step={0.05} value={p.faceSens} onChange={(e) => set("faceSens", Number(e.target.value))} aria-label="Expression sensitivity" />
        </Row>
        <Row label="Head-move sensitivity" sub={`Nod, shake and looks${p.headSens < 0.4 ? ": only clear moves" : p.headSens > 0.7 ? ": catches small moves" : ""}. Calibration Chapter 11 sets this one.`}>
          <input type="range" min={0} max={1} step={0.05} value={p.headSens} onChange={(e) => set("headSens", Number(e.target.value))} aria-label="Head-move sensitivity" />
        </Row>
        <Row label="Long moods" sub="Sad, tired or annoyed for minutes">
          <Seg label="Long moods" value={p.longMood} onChange={(v) => set("longMood", v)} options={opts(LONG_LABEL)} />
        </Row>
        <Row label="Thumbs up / down rates">
          <select value={p.thumbs} onChange={(e) => set("thumbs", e.target.value as CameraPlus["thumbs"])} aria-label="Thumbs up or down rates">
            {opts(THUMBS_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </Row>
        <Row label="Face shortcuts" sub="A few: nod or smile = yes, shake or frown = no, raised eyebrows = tell me more">
          <Seg label="Face shortcuts" value={p.faceShortcuts} onChange={(v) => set("faceShortcuts", v)} options={opts(SHORTCUT_LABEL)} />
        </Row>
        {p.faceShortcuts === "many" && <MapEditor label="Face shortcut" ids={FACE_MAPPABLE.map((id) => ({ id, label: EXPR_LABEL[id as Expr] ?? id }))} raw={p.faceMap} onChange={(v) => set("faceMap", v)} />}
        <Check on={p.moodLog} label="Keep a private mood log (daily counts only, never pictures, this PC only, never synced)" onChange={(v) => set("moodLog", v)} />
        {p.moodLog && <MoodLogView />}
      </Panel>
      <Panel title="Hand signs and moves" right="needs Gestures on">
        <div className="cam-row">
          <span className="cam-muted grow">Hand signs, finger counts, head and body moves now each have their own switch, action and sensitivity in the Gestures tab.</span>
          <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(CAMERA_TAB, { detail: "gestures" }))}>Open Gestures</button>
        </div>
        <LiveReadings />
      </Panel>
      <Panel title="Body and pose" right="each one off until you turn it on">
        <Check on={p.posture} label="Posture reminders" onChange={(v) => set("posture", v)} />
        <Check on={p.stretch} label="Stretch breaks (a 1-minute guided stretch he checks)" onChange={(v) => set("stretch", v)} />
        {p.stretch && (
          <Row label="Every">
            <Seg label="Stretch every" value={p.stretchMins} onChange={(v) => set("stretchMins", v)} options={[[30, "30 min"], [60, "1 h"], [90, "1.5 h"], [120, "2 h"]]} />
          </Row>
        )}
        <Check on={p.awayBack} label="Away / back (pause music and voice when I leave, a recap when I'm back)" onChange={(v) => set("awayBack", v)} />
        <Check on={p.danceAlong} label="Dance along when music plays" onChange={(v) => set("danceAlong", v)} />
        <Row label="When the pose model runs" sub="About 5.8 MB, downloaded once">
          <Seg label="When the pose model runs" value={p.poseRun} onChange={(v) => set("poseRun", v)} options={[["needed", "Only when needed"], ["always", "With the camera"], ["off", "Never"]]} />
        </Row>
        <Row label="Body model" sub="Full (9.4 MB) and Heavy (30.7 MB) read lean, clap, boxing and dance more accurately. Each downloads once and is checked. On a slower PC it steps down to Lite.">
          <Seg<PoseModel> label="Body model" value={p.poseModel} onChange={(v) => set("poseModel", v)} options={(Object.keys(POSE_MODEL_LABEL) as PoseModel[]).map((k): [PoseModel, string] => [k, POSE_MODEL_LABEL[k]])} />
        </Row>
        <p className="cam-muted">The pose uses watch in the background, so they need “Sees you” set to “Whenever Omnex runs”. No face recognition unless you set it up (Settings, Privacy & cloud): otherwise Omnex only reads moves, never who you are.</p>
      </Panel>
    </>
  );
}
