// Camera page → Gestures → Hands on: the big update's settings (loaded on its own; lib/camera/handsplus/*). Every
// feature can be turned off: click safety, light pinches, air tap, right-click, scroll, holding a lost hand, the second
// hand, zoom and rotate, desktops, Alt-Tab, media, dictation, moves, coaching, hints and flashes, palm on / fist off,
// snap on everything. Your hand moves (record or pick from the library) are below it (HandMovesRows.tsx).
import { lazy, Suspense, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT } from "../../lib/camera/settings";
import type { GestureCfg } from "../../lib/camera/gestureCfg";
import { decodePlus, DEFAULT_PLUS, type PalmStarts, type PlusCfg } from "../../lib/camera/handsplus/cfg";
import { Check, Panel, Row, Seg } from "./CamParts";
import { setCamera } from "./useCamera";

const HandMovesRows = lazy(() => import("./HandMovesRows"));

function usePlus(): [PlusCfg, <K extends keyof PlusCfg>(k: K, v: PlusCfg[K]) => void] {
  const [c, setC] = useState<PlusCfg>(DEFAULT_PLUS);
  useEffect(() => {
    let alive = true;
    const load = () => void api.settingsAll().then((raw) => alive && setC(decodePlus(raw))).catch(() => {});
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    return () => {
      alive = false;
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  const set = <K extends keyof PlusCfg>(k: K, v: PlusCfg[K]) => {
    setC((o) => ({ ...o, [k]: v }));
    void setCamera(`handsPlus.${k}`, v);
  };
  return [c, set];
}

const HOW = [
  "Both modes: pinch or air tap (dip your index finger quickly and back) to click. Thumb to middle finger right-clicks. Two fingers up, moved up or down, scroll.",
  "Clicks are ignored while your hand moves fast, at the very edge of the camera's view, or right as your hand comes back into view, so it doesn't click by accident.",
  "With two hands: hold your second hand in a shape while the other drives. Two fingers copy, three paste, thumb and pinky undo, index and pinky switch window (change them in the lists below). Both hands pinching together zoom; turn them to rotate.",
  "Open palm swipe left or right: the virtual desktop on that side. Hold four fingers up (thumb tucked) for Alt-Tab, move sideways to pick, drop them to switch.",
  "Thumbs up held: play or pause. Two fingers swiped sideways: next or previous song. An open palm held still, then turned like a dial: volume.",
  "Hold an L (thumb and index out) and talk; let go and what you said is typed where your cursor is (on this PC only).",
  "Hold one open palm up for a second to start, a fist for a second to stop. In hands on screen the fist stops only off a window (the taskbar or an empty spot), because a fist over a window closes it.",
  "Say “click that”, “double click that”, “right click that”, “drag this there” or “close those two” while you point.",
];

export default function HandsPlusPanel(props: { cfg: GestureCfg; save: (c: GestureCfg) => void }) {
  const [c, set] = usePlus();
  const ck = (k: keyof PlusCfg, label: string) => <Check on={c[k] as boolean} label={label} onChange={(v) => set(k, v as never)} />;
  return (
    <Panel title="Hands on: more gestures" right="Both modes">
      <ul className="cam-hands">
        {HOW.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <Row label="Turning on and off" sub="Voice always works too: “hands on”, “hands off”, “mouse mode off”">
        <span className="cam-row">
          {ck("palmOn", "Open palm 1 s starts")}
          {ck("fistOff", "Fist 1 s stops")}
        </span>
      </Row>
      <Row label="The palm starts">
        <Seg<PalmStarts> label="The palm starts" value={c.palmStarts} options={[["screen", "Hands on screen"], ["mouse", "Mouse mode"]]} onChange={(v) => set("palmStarts", v)} />
      </Row>
      <Row label="Clicking" sub="Fewer missed and fewer accidental clicks">
        <span className="cam-row">
          {ck("guard", "Ignore moving and edge clicks")}
          {ck("soft", "Catch light pinches")}
          {ck("airTap", "Air tap clicks")}
          {ck("right", "Thumb + middle right-clicks")}
          {ck("scroll", "Two-finger scroll")}
          {ck("snapAll", "Snap right-clicks and drags too")}
        </span>
      </Row>
      <Row label="Losing your hand" sub="Mouse mode: the cursor glides and waits half a second, a drag stays down, nothing clicks">
        {ck("keep", "Hold through a lost hand")}
      </Row>
      <Row label="Two hands">
        <span className="cam-row">
          {ck("shortcuts", "Second hand shortcuts")}
          {ck("zoom", "Pinch both to zoom")}
        </span>
      </Row>
      <Row label="Rotate keys" sub="Pressed per turn while zooming (empty: no rotate). Photos uses Ctrl+R">
        <span className="cam-row">
          <input className="input" key={`cw${c.rotCw}`} defaultValue={c.rotCw} onBlur={(e) => set("rotCw", e.target.value.trim().toLowerCase())} aria-label="Rotate clockwise keys" placeholder="ctrl+r" />
          <input className="input" key={`ccw${c.rotCcw}`} defaultValue={c.rotCcw} onBlur={(e) => set("rotCcw", e.target.value.trim().toLowerCase())} aria-label="Rotate counterclockwise keys" placeholder="ctrl+shift+r" />
        </span>
      </Row>
      <Row label="Windows, media, typing">
        <span className="cam-row">
          {ck("desktops", "Palm swipe: desktops")}
          {ck("altTab", "Four fingers: Alt-Tab")}
          {ck("media", "Media gestures")}
          {ck("dictate", "Hold L to dictate")}
          {ck("moves", "My hand moves")}
        </span>
      </Row>
      <Row label="On screen" sub="Only these two: no extra hand drawings">
        <span className="cam-row">
          {ck("hints", "Gesture hints panel")}
          {ck("flashes", "Recognized flashes")}
        </span>
      </Row>
      <Row label="Coaching" sub="When gestures keep failing, Argus suggests the right way (at most every 90 s)">
        <span className="cam-row">
          {ck("coach", "Coach me")}
          {ck("coachVoice", "Out loud")}
        </span>
      </Row>
      <Suspense fallback={null}>
        <HandMovesRows cfg={props.cfg} save={props.save} />
      </Suspense>
    </Panel>
  );
}
