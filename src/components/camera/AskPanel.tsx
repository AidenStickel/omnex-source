// Camera page → Show & ask: hold something up and press a button (or say "what is this?", "read this",
// "show me how this works"). Answers come from the local vision model in the Eyes slot.
import { useEffect, useState, type RefObject } from "react";
import type { AskMode, AskResult } from "../../lib/camera/showAsk";
import { jpegBase64, grab } from "../../lib/camera/frame";
import type { CameraSettings } from "../../lib/camera/settings";
import { errText, Panel } from "./CamParts";

export function AskPanel(props: { videoRef: RefObject<HTMLVideoElement | null>; on: boolean; s: CameraSettings }) {
  const [busy, setBusy] = useState("");
  const [list, setList] = useState<AskResult[]>([]);
  const [q, setQ] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    let un: (() => void) | null = null;
    void import("../../lib/camera/showAsk").then((m) => {
      setList([...m.askHistory()]);
      un = m.onAsk(setList);
    });
    return () => un?.();
  }, []);
  const off = props.s.when.showAsk === "off";
  const run = async (mode: AskMode | "lesson" | "more") => {
    setBusy(mode);
    setNote("");
    try {
      const m = await import("../../lib/camera/showAsk");
      const v = props.videoRef.current;
      const picture = props.on && v?.videoWidth ? jpegBase64(grab(v)) : undefined;
      if (mode === "lesson") setNote(await m.lessonFor());
      else if (mode === "more") await m.moreDetails();
      else await m.askCamera(mode, { custom: q, picture });
    } catch (e) {
      setNote(errText(e));
    } finally {
      setBusy("");
    }
  };
  const copy = async (pic: string) => {
    try {
      await (await import("../../lib/camera/showAsk")).copyPicture(pic);
      setNote("Copied. Paste it into AI Chat with Ctrl+V.");
    } catch (e) {
      setNote(errText(e));
    }
  };
  const waiting = list[0]?.answer.endsWith("Want details?");
  return (
    <Panel title="Show and ask" right={props.s.where.showAsk === "local" ? "local vision model (Eyes slot)" : "local first, cloud as set"}>
      {off && <p className="cam-err">Show-and-ask is off. Turn it on in Settings.</p>}
      <p className="cam-muted">Hold something up to the camera, then ask. You can also say “what is this?”, “read this” or “show me how this works”.</p>
      <div className="cam-row">
        <button className="btn btn-primary" disabled={off || !!busy} onClick={() => void run("what")}>{busy === "what" ? "Looking…" : "What is this?"}</button>
        <button className="btn" disabled={off || !!busy} onClick={() => void run("read")}>{busy === "read" ? "Reading…" : "Read this"}</button>
        <button className="btn" disabled={off || !!busy} onClick={() => void run("lesson")}>Show me how this works</button>
        {waiting && <button className="btn" disabled={!!busy} onClick={() => void run("more")}>Tell me more</button>}
      </div>
      <div className="cam-row">
        <input className="input" style={{ flex: 1, minWidth: 200 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Or ask your own question about it…" aria-label="Your question" onKeyDown={(e) => e.key === "Enter" && q.trim() && void run("custom")} />
        <button className="btn" disabled={off || !!busy || !q.trim()} onClick={() => void run("custom")}>Ask</button>
      </div>
      {note && <p className="cam-muted" role="status">{note}</p>}
      {list.map((r, i) => (
        <div className="cam-answer" key={i}>
          {r.picture && <img src={`data:image/jpeg;base64,${r.picture}`} alt="What the camera saw" />}
          <div className="t">
            {r.error ? <span className="cam-err">{r.error}</span> : r.answer}
            <small>
              {r.model ? `${r.model} · ${(r.ms / 1000).toFixed(1)} s` : ""}
              {r.cloudOffer && (
                <button className="link-btn" disabled={!!busy} onClick={() => void import("../../lib/camera/showAsk").then((m) => m.askCamera("what", { picture: r.picture, askCloud: true }))} style={{ marginLeft: 8 }}>
                  Ask a cloud AI
                </button>
              )}
              {r.cloud && r.picture && (
                <button className="link-btn" onClick={() => void copy(r.picture)} style={{ marginLeft: 8 }}>
                  Copy for AI Chat
                </button>
              )}
            </small>
          </div>
        </div>
      ))}
    </Panel>
  );
}
