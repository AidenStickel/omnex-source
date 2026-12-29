// Camera page → Record: webcam clips (optional screen and mic, CRT Bot in the corner), live captions from the
// local hearing model (.srt beside the clip or burned in), and photos with an optional CRT Bot photo-bomb.
import { useEffect, useRef, useState, type RefObject } from "react";
import { CAMERA_RECORD } from "../../lib/camera/events";
import type { Recorder, RecState } from "../../lib/camera/record";
import type { CameraSettings } from "../../lib/camera/settings";
import { CameraFiles } from "./CameraFiles";
import { Check, errText, Panel, Row, Seg } from "./CamParts";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function RecordPanel(props: { videoRef: RefObject<HTMLVideoElement | null>; on: boolean; s: CameraSettings; set: (k: string, v: string | number | boolean) => Promise<void>; onCaption: (c: string) => void }) {
  const { s, set } = props;
  const rec = useRef<Recorder | null>(null);
  const [st, setSt] = useState<RecState | null>(null);
  const [msg, setMsg] = useState("");
  const [photo, setPhoto] = useState("");
  const [tick, setTick] = useState(0);
  const off = s.when.record === "off";

  const start = async () => {
    setMsg("");
    try {
      const [{ Recorder }, stream] = await Promise.all([import("../../lib/camera/record"), import("../../lib/camera/stream")]);
      const cam = await stream.acquire("record");
      const r = new Recorder();
      r.onChange = (x) => {
        setSt(x);
        props.onCaption(x.on ? x.caption : "");
      };
      rec.current = r;
      await r.start(cam, s);
    } catch (e) {
      setMsg(errText(e));
      void import("../../lib/camera/stream").then((m) => m.release("record"));
    }
  };
  // Force off saves and ends a recording in progress.
  useEffect(() => {
    const f = () => void stop();
    window.addEventListener("omnex-camera-force-off", f);
    return () => window.removeEventListener("omnex-camera-force-off", f);
  });
  const stop = async () => {
    const r = rec.current;
    if (!r) return;
    const path = await r.stop(s.captions);
    rec.current = null;
    props.onCaption("");
    void import("../../lib/camera/stream").then((m) => m.release("record"));
    setMsg(path ? `Saved ${path}` : "");
    setTick((t) => t + 1);
  };
  // Gap 1: the photo is described by the local vision model, and by a cloud one only as "Recording" allows.
  const [offer, setOffer] = useState(false);
  const describe = async (askCloud: boolean) => {
    setMsg("Looking at the photo…");
    const r = await (await import("../../lib/camera/showAsk")).askCamera("what", { picture: photo.split(",")[1] ?? "", feature: "record", askCloud, detail: "short" });
    setOffer(!!r.cloudOffer);
    setMsg(r.error ?? r.answer.replace(/ Want details\?$/, ""));
  };
  const shoot = async () => {
    setMsg("");
    try {
      const v = props.videoRef.current;
      if (!props.on || !v?.videoWidth) throw new Error("Turn the camera on first.");
      const r = await (await import("../../lib/camera/record")).takePhoto(v, s.photobomb);
      setPhoto(r.dataUrl);
      setMsg(`Saved ${r.path}`);
      setTick((t) => t + 1);
    } catch (e) {
      setMsg(errText(e));
    }
  };
  // Voice: "start / stop recording", "take a photo".
  useEffect(() => {
    const go = (e: Event) => {
      const d = (e as CustomEvent<string>).detail;
      if (d === "start" && !rec.current) void start();
      if (d === "stop") void stop();
      if (d === "photo") window.setTimeout(() => void shoot(), 1200);
    };
    window.addEventListener(CAMERA_RECORD, go);
    return () => window.removeEventListener(CAMERA_RECORD, go);
  });
  // Leaving the page finishes the clip.
  useEffect(() => () => void rec.current?.stop(s.captions).then(() => import("../../lib/camera/stream").then((m) => m.release("record"))), []); // eslint-disable-line react-hooks/exhaustive-deps

  const recording = !!st?.on;
  return (
    <>
      <Panel title="Record" right={recording ? <span className="cam-rec">{mmss(st?.seconds ?? 0)}</span> : "saved on this PC"}>
        {off && <p className="cam-err">Recording is off. Turn it on in Settings.</p>}
        <div className="cam-row">
          {recording ? (
            <button className="btn btn-primary" onClick={() => void stop()}>Stop recording</button>
          ) : (
            <button className="btn btn-primary" disabled={off} onClick={() => void start()}>Start recording</button>
          )}
          <button className="btn" disabled={off} onClick={() => void shoot()}>Take photo</button>
        </div>
        <Row label="Record the screen too" sub="You go in a corner">
          <input type="checkbox" checked={s.recordScreen} disabled={recording} onChange={(e) => void set("recordScreen", e.target.checked)} aria-label="Record the screen too" />
        </Row>
        <Row label="Microphone">
          <input type="checkbox" checked={s.recordMic} disabled={recording} onChange={(e) => void set("recordMic", e.target.checked)} aria-label="Microphone" />
        </Row>
        <Row label="Live captions" sub="From the local hearing model">
          <Seg label="Live captions" value={s.captions} onChange={(v) => void set("captions", v)} options={[["srt", ".srt beside the clip"], ["burn", "In the video"], ["off", "Off"]]} />
        </Row>
        <div className="cam-row">
          <Check on={s.botInCorner} label="CRT Bot in the corner of clips" onChange={(v) => void set("botInCorner", v)} />
          <Check on={s.photobomb} label="CRT Bot photo-bombs photos" onChange={(v) => void set("photobomb", v)} />
        </div>
        {st?.error && <p className="cam-err">{st.error}</p>}
        {recording && st?.cues ? <p className="cam-muted">{st.cues} captions so far.</p> : null}
        {msg && <p className="cam-muted" role="status">{msg}</p>}
        {photo && <img className="cam-scan" src={photo} alt="The photo you just took" />}
        {photo && (
          <div className="cam-row">
            <button className="btn btn-sm" onClick={() => void describe(false)}>Describe this photo</button>
            {offer && <button className="btn btn-sm" onClick={() => void describe(true)}>Ask a cloud AI</button>}
          </div>
        )}
      </Panel>
      <Panel title="Recordings, photos and scans" right="also in the Library">
        <CameraFiles tick={tick} />
      </Panel>
    </>
  );
}
