// Camera page → Gestures → Hands on screen: glowing hands on every monitor that grab, move, resize, minimize and close
// windows (spec 2026-12-27-jarvis-next.md, "Hands on screen"). Turn it on or off, see how each action works, and
// choose what's allowed (tap, flick, fist-crush, resize, full screen and edge snapping), the hand size, the both-hands
// gesture and auto-off.
import { lazy, Suspense, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT } from "../../lib/camera/settings";
import { decodeHandScreen, DEFAULT_HANDSCREEN, type HandScreenCfg, type HandSize } from "../../lib/camera/handscreen/activate";
import type { HsView } from "../../lib/camera/handscreen/run";
import { loadPersonal } from "../../lib/camera/handscreen/setup";
import type { Summary } from "../../lib/camera/handscreen/meter";
import { Check, Panel, Row, Seg } from "./CamParts";
import { setCamera } from "./useCamera";

const HandsFpsRow = lazy(() => import("./HandsFpsRow"));
const HandsSnapRow = lazy(() => import("./HandsSnapRow"));

const HOW = [
  "Pinch (thumb + index) over a window and move: it follows your hand across all your monitors. Let go to drop it.",
  "Pinch on a browser's tabs to drag a tab out, like with the mouse.",
  "Pinch the same window with both hands, then pull apart or push together to resize it.",
  "Flick a held window down to minimize it, or up to make it full screen. Letting go as you flick is fine.",
  "Drag a window to the top of any monitor for full screen, to a side for half, to a corner for a quarter. An outline shows where it goes; between two monitors, pause at the edge.",
  "A full-screen window you grab and let go where it was goes back to full screen. A quick double pinch on a title bar toggles full screen.",
  "While holding a window (or just after), say “maximize”, “half left”, “half right” or “restore”.",
  "Let go of a window while still sweeping sideways and it jumps to the next monitor.",
  "Make a fist over a window and hold it still for half a second to close it. With unsaved work it asks first: thumbs up saves, a fist closes (the app asks to save), an open hand cancels.",
  "A quick pinch clicks.",
  "Say “put it back” (or press the button) to return the last window you moved, resized or minimized. A closed window can’t be undone.",
];

function useCfg(): [HandScreenCfg, <K extends keyof HandScreenCfg>(k: K, v: HandScreenCfg[K]) => void] {
  const [c, setC] = useState<HandScreenCfg>(DEFAULT_HANDSCREEN);
  useEffect(() => {
    let alive = true;
    const load = () => void api.settingsAll().then((raw) => alive && setC(decodeHandScreen(raw))).catch(() => {});
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    return () => {
      alive = false;
      void un.then((f) => f()).catch(() => {});
    };
  }, []);
  const set = <K extends keyof HandScreenCfg>(k: K, v: HandScreenCfg[K]) => {
    setC((o) => ({ ...o, [k]: v }));
    void setCamera(`handScreen.${k}`, v);
  };
  return [c, set];
}

function useView(): HsView {
  const [v, setV] = useState<HsView>({ on: false, msg: "", left: 0, hands: 0, fps: "" });
  useEffect(() => {
    let un: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/handscreen/run").then((r) => {
      if (alive) un = r.onHandScreen(setV);
    });
    return () => {
      alive = false;
      un?.();
    };
  }, []);
  return v;
}

/** The last session's measured speed (kept on this computer only), re-read when hands on screen turns on or off. */
function useLastSession(on: boolean): string {
  const [line, setLine] = useState("");
  useEffect(() => {
    let alive = true;
    void import("../../lib/camera/handscreen/meter").then((m) => {
      const all = m.loadSessions();
      const s: Summary | undefined = all[all.length - 1];
      if (alive) setLine(s ? `Last session (${Math.round(s.secs)} s): ${m.meterText(s)}` : "");
    });
    return () => {
      alive = false;
    };
  }, [on]);
  return line;
}

export function HandScreenPanel() {
  const v = useView();
  const [c, set] = useCfg();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const last = useLastSession(v.on);
  const own = loadPersonal();
  const hands = async (what: "setup" | "reset") => {
    setBusy(true);
    const r = await import("../../lib/camera/handscreen/run");
    setMsg(what === "setup" ? await r.setupHands("button") : r.resetHands());
    setBusy(false);
  };
  const go = async (turnOn: boolean) => {
    setBusy(true);
    const r = await import("../../lib/camera/handscreen/run");
    setMsg(turnOn ? await r.startHandScreen("button") : await r.stopHandScreen("button"));
    setBusy(false);
  };
  const undo = async () => {
    setMsg(await (await import("../../lib/camera/handscreen/run")).undoHand());
  };
  const turnOn = c.gesture ? "Say “hands on” or hold both open hands up for a second." : "Say “hands on” or press the button.";
  return (
    <Panel title="Hands on screen" right={v.on ? `On · ${v.hands} hand${v.hands === 1 ? "" : "s"}` : "Off"}>
      <p className="cam-muted">Your hands show up on every monitor as glowing outlines, and you can grab windows with them. {turnOn} Say “hands off” or drop your hands out of view for {c.autoOffSecs} seconds to stop. While it's on, other gestures and the finger mouse pause.</p>
      <div className="cam-row">
        {v.on ? (
          <button className="btn btn-danger" disabled={busy} onClick={() => void go(false)}>Hands off</button>
        ) : (
          <button className="btn btn-primary" disabled={busy} onClick={() => void go(true)}>Hands on</button>
        )}
        <button className="btn" disabled={busy} title="Returns the last window a hand moved, resized or minimized. Closed windows can't be undone." onClick={() => void undo()}>Put it back</button>
      </div>
      <p className="cam-muted" role="status">{v.on ? v.msg || msg : msg || v.msg}</p>
      {v.on && v.fps && <p className="cam-muted">{v.fps}</p>}
      <Suspense fallback={null}>
        <HandsFpsRow />
      </Suspense>
      <Row label="Set up for your hands" sub={own ? `Done ${new Date(own.at).toLocaleDateString()}. Or say “reset my hands”.` : "Half a minute: your pinch and how far you reach. Or say “set up my hands”."}>
        <span className="cam-row">
          <button className="btn" disabled={busy} onClick={() => void hands("setup")}>{own ? "Set up again" : "Set up my hands"}</button>
          {own && <button className="btn" disabled={busy} onClick={() => void hands("reset")}>Reset</button>}
        </span>
      </Row>
      <ul className="cam-hands">
        {HOW.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <Row label="Both open hands turn it on" sub="Held up for about a second">
        <Check on={c.gesture} label="Both open hands turn it on" onChange={(x) => set("gesture", x)} />
      </Row>
      <Row label="Actions">
        <span className="cam-row">
          <Check on={c.tap} label="Quick pinch clicks" onChange={(x) => set("tap", x)} />
          <Check on={c.resize} label="Two-hand resize" onChange={(x) => set("resize", x)} />
          <Check on={c.flick} label="Flick to minimize" onChange={(x) => set("flick", x)} />
          <Check on={c.jump} label="Throw to the next monitor" onChange={(x) => set("jump", x)} />
          <Check on={c.crush} label="Fist to close" onChange={(x) => set("crush", x)} />
        </span>
      </Row>
      <Suspense fallback={null}>
        <HandsSnapRow c={c} set={set} />
      </Suspense>
      <Row label="How hands follow" sub="Fast keeps a dragged window right under your hand">
        <Seg<HandScreenCfg["feel"]> label="How hands follow" value={c.feel} options={[["fast", "Fast"], ["steady", "Steady"]]} onChange={(x) => set("feel", x)} />
      </Row>
      <Row label="Kinder targets" sub="A slow pointer sticks a little to title bars, edges and the minimize and maximize buttons">
        <Check on={c.sticky} label="Pointer sticks to targets" onChange={(x) => set("sticky", x)} />
      </Row>
      <Row label="Hand size on screen">
        <Seg<HandSize> label="Hand size on screen" value={c.size} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} onChange={(x) => set("size", x)} />
      </Row>
      <Row label="Speed meter" sub="Checks a second and delays, at the bottom left of your main screen while it's on">
        <Check on={c.meter} label="Show the speed meter" onChange={(x) => set("meter", x)} />
      </Row>
      {last && <p className="cam-muted">{last}</p>}
      <Row label="Turn off with no hands for" sub="Seconds">
        <Seg<number> label="Turn off with no hands for" value={c.autoOffSecs} options={[[3, "3 s"], [4, "4 s"], [6, "6 s"], [10, "10 s"]]} onChange={(x) => set("autoOffSecs", x)} />
      </Row>
      <p className="cam-muted">Your own reach from the setup maps your hands to the screens; without it, the finger mouse's corner calibration (Settings → Hands-free mouse). It never touches Omnex's own windows, the desktop, the taskbar or a full-screen game. Changes apply the next time you turn it on.</p>
    </Panel>
  );
}
