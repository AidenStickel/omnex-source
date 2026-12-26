// Companion page → Camera: the companion's camera switches in one place (the Camera page has the rest).
// Saves `camera.*` settings; the background vision loop follows at once (lib/camera/boot.ts).
import { useState } from "react";
import { NAVIGATE } from "../../lib/api";
import type { When } from "../../lib/camera/settings";
import { useCameraSettings, useCameraState } from "../camera/useCamera";
import { Check, Panel, Row, Seg } from "./HomeParts";

const WHEN: [When, string][] = [
  ["off", "Off"],
  ["use", "While I use it"],
  ["always", "Whenever Omnex runs"],
];

export function CameraSection() {
  const { s, set } = useCameraSettings();
  const cam = useCameraState();
  const [line, setLine] = useState("");
  const look = async () => {
    setLine("Looking…");
    const m = await import("../../lib/camera/showAsk");
    const r = await m.askCamera("what");
    const text = r.error ?? r.answer;
    setLine(text);
    const kit = await import("../../lib/companion/cmdKit");
    kit.bubble(text);
    if (!r.error) void (await kit.voiceCtl()).speak(text).catch(() => {});
  };
  return (
    <Panel title="Camera" right={cam.on ? <span style={{ color: "#ff5252", fontWeight: 700 }}>● camera on</span> : "camera off"}>
      <Row label="Sees you" sub="Greets you, looks at you, mirrors you">
        <Seg label="Sees you" value={s.when.presence} onChange={(v) => void set("when.presence", v)} options={WHEN} />
      </Row>
      <div className="cp-col">
        <Check on={s.greet} label="Say hi when I sit down" onChange={(v) => void set("greet", v)} />
        <Check on={s.mirror} label="Mirror me (wave back, tilt, smile back)" onChange={(v) => void set("mirror", v)} />
        <Check on={s.expressions} label="Read my expression (smiles)" onChange={(v) => void set("expressions", v)} />
      </div>
      <Row label="Gestures" sub="Wave, thumbs up/down, open palm, point and swipe">
        <Seg label="Gestures" value={s.when.gestures} onChange={(v) => void set("when.gestures", v)} options={WHEN} />
      </Row>
      <Row label="Show-and-ask" sub="“What is this?”, “read this”">
        <button className="btn" disabled={s.when.showAsk === "off"} onClick={() => void look()}>
          Look at this
        </button>
      </Row>
      <Check on={s.noticeHeld} label="Notice when I hold something up" onChange={(v) => void set("noticeHeld", v)} />
      {line && <p className="muted small" role="status">{line}</p>}
      <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "camera" }))}>
        Open the Camera page
      </button>
    </Panel>
  );
}
