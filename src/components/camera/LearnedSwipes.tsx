// Camera → Gestures: what calibration learned about your swipes and waves (calibration limits fix 2), with a button
// to calibrate them (Chapter 4 alone) and one to forget them. Whether they are used is "Use the swipes and waves
// calibration learned" in Tune everything (on by default). Loaded with the Gestures tab.
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { decodeLearned, NO_LEARNED, type GestureLearned } from "../../lib/camera/gestures";
import { cameraKey } from "../../lib/camera/settings";
import { describeLearned } from "../../lib/camera/calib/gestureLearn";
import { setCamera } from "./useCamera";
import { Panel, Row } from "./CamParts";

export function LearnedSwipes() {
  const [g, setG] = useState<GestureLearned>(NO_LEARNED);
  const load = () => void api.settingsAll().then((raw) => setG(decodeLearned((raw as Record<string, string | undefined>)[cameraKey("gestureLearn")]))).catch(() => {});
  useEffect(load, []);
  const learned = g !== NO_LEARNED && (g.swipeK !== 1 || g.swipeMs !== 450 || g.waveTurns !== 0 || g.palmRef > 0);
  const forget = async () => {
    await setCamera("gestureLearn", "");
    setG(NO_LEARNED);
  };
  return (
    <Panel title="Your swipes and waves" right={learned ? "learned from calibration" : "not learned yet"}>
      <Row label="Swipe left / right, wave" sub={learned ? `${describeLearned(g)[0].toUpperCase()}${describeLearned(g).slice(1)}. Each gesture's sensitivity above still counts.` : "Calibrate Chapter 4 (Angles and speed) and I learn how far and how fast you swipe and how you wave."}>
        <div className="cam-row">
          <button className="btn btn-sm" onClick={() => void import("../../lib/calibrate/events").then((m) => m.openCalibration("camera", ["angles"]))}>Calibrate swipes</button>
          {learned && <button className="btn btn-sm" onClick={() => void forget()}>Forget</button>}
        </div>
      </Row>
    </Panel>
  );
}
