// Camera page (spec docs/superpowers/specs/2026-12-26-camera.md): the live preview and webcam picker on the left;
// on the right, Part 6's tabs: Live (the Gestures hub, then Show & ask), Gestures (the gesture manager), Face & body, Games, Scan & record
// (Scan, Record, Call) and Settings (its own sub-tabs). Loaded only when opened. The camera turns on while this page
// is open and off when you leave it (unless a feature may watch "whenever Omnex runs").
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CAMERA_TAB } from "../lib/camera/events";
import { AskPanel } from "../components/camera/AskPanel";
import { CallView } from "../components/camera/CallView";
import { CameraPreview } from "../components/camera/CameraPreview";
import { errText, Panel } from "../components/camera/CamParts";
import { RecordPanel } from "../components/camera/RecordPanel";
import { ScanPanel } from "../components/camera/ScanPanel";
import { SETTINGS_TAB_KEY, SettingsPanel } from "../components/camera/SettingsPanel";
import { GesturesPanel } from "../components/camera/GesturesPanel";
import { ReactPanel } from "../components/camera/ReactPanel";
import { useCameraPlus } from "../components/camera/usePlus";
import { useCameraSettings, useCameraState } from "../components/camera/useCamera";
import "../camera.css";
import "../pills-arguscam.css";
import { CamFacts } from "../components/camera/CamFacts";
import { useAdvanced, useTitleSlot } from "../components/companion/TitleSlot";
import { CAMERA_SETTINGS_EVENT } from "../lib/camera/settings";
import { CalibrateButton } from "../components/calibrate/CalibrateButton";
import { CAMERA_TABS, cameraTabFor, MEDIA_TABS, type CameraTab, type MediaTab } from "../lib/camera/pageTabs";

const CameraGames = lazy(() => import("../components/camera/CameraGames").then((m) => ({ default: m.CameraGames })));
// The Gestures hub (2026-12-27): a big section on the Live tab, loaded with it.
const GesturesHub = lazy(() => import("../components/camera/hub/GesturesHub").then((m) => ({ default: m.GesturesHub })));

export function CameraPage() {
  const { s, set } = useCameraSettings();
  const { p, set: setPlus } = useCameraPlus();
  const state = useCameraState();
  const video = useRef<HTMLVideoElement | null>(null);
  const [want, setWant] = useState(true);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<CameraTab>("live");
  const [media, setMedia] = useState<MediaTab>("scan");
  const [settingsKey, setSettingsKey] = useState(0);
  const [calling, setCalling] = useState(false);
  const [caption, setCaption] = useState("");
  const [saved, setSaved] = useState(0);
  /** What the hub shows ("practice:thumbsUp" from voice); the key opens it again on each request. */
  const [hubView, setHubView] = useState({ view: "", key: 0 });
  // Pill Tabs: in Clean Slate the section tabs and buttons sit on the Camera hub's title row.
  const { slot } = useTitleSlot();
  const adv = useAdvanced();

  // The preview: the camera is on while the page is open and "Turn camera on" was pressed (on by default).
  useEffect(() => {
    if (!want || calling) return;
    let alive = true;
    void (async () => {
      try {
        const m = await import("../lib/camera/stream");
        const st = await m.acquire("page");
        if (!alive) return m.release("page");
        setErr("");
        if (video.current && video.current.srcObject !== st) {
          video.current.srcObject = st;
          await video.current.play().catch(() => {});
        }
      } catch (e) {
        if (alive) setErr(errText(e));
      }
    })();
    return () => {
      alive = false;
      if (video.current) video.current.srcObject = null;
      void import("../lib/camera/stream").then((m) => m.release("page"));
    };
  }, [want, calling]);
  // Another camera or size: the stream was reopened, so show the new one.
  useEffect(() => {
    if (!state.on || !want || !video.current) return;
    void import("../lib/camera/stream").then((m) => {
      const st = m.currentStream();
      if (st && video.current && video.current.srcObject !== st) {
        video.current.srcObject = st;
        void video.current.play().catch(() => {});
      }
    });
  }, [state.on, state.users.length, want]);
  useEffect(() => {
    const go = (e: Event) => {
      const t = (e as CustomEvent<string>).detail;
      if (t === "call") setCalling(true);
      if (t === "preview") return setWant(true);
      // Old tab names ("ask", "scan", "record", "moves"…) open their new place.
      const to = cameraTabFor(t);
      if (!to) return;
      setTab(to.tab);
      if (to.media) setMedia(to.media);
      if (to.hub) setHubView((h) => ({ view: to.hub ?? "", key: h.key + 1 }));
      if (to.settings) {
        try {
          localStorage.setItem(SETTINGS_TAB_KEY, to.settings);
        } catch {
          // private mode
        }
        setSettingsKey((k) => k + 1);
      }
    };
    window.addEventListener(CAMERA_TAB, go);
    return () => window.removeEventListener(CAMERA_TAB, go);
  }, []);
  const toggle = async (on: boolean) => {
    const m = await import("../lib/camera/stream");
    if (on) {
      // Lift a force-off BEFORE the preview asks for the camera (live 2026-12-26: "turn camera button not working"),
      // then let presence, gestures and the rest start again as their settings say.
      m.allowAgain();
      setErr("");
      void import("@tauri-apps/api/event").then((ev) => ev.emit(CAMERA_SETTINGS_EVENT, {})).catch(() => {});
    } else m.release("page");
    setWant(on);
  };
  // "Force off" (owner, 2026-12-26): the camera, presence and gesture tracking, a recording and a call all stop now,
  // and stay off (even after a restart) until "Turn camera on".
  const forceOff = () => {
    setWant(false);
    setCalling(false);
    void import("../lib/camera/stream").then((m) => m.forceOff());
  };
  const on = state.on && want;
  /** The section tabs: on the title row (Settings is the hub's gear there, so its tab shows only while open). */
  const tabRow = (title: boolean) => (
    <nav className={title ? "px-tabs cam-ptabs" : "cam-tabs"} role="tablist" aria-label="Camera sections">
      {CAMERA_TABS.filter(([id]) => !title || id !== "settings" || tab === "settings").map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
          {label}
        </button>
      ))}
    </nav>
  );
  /** Calibrate, Teach a new gesture and Force camera off (full: every button with its words). */
  const buttons = (full: boolean) => (
    <>
      {full && <CalibrateButton tool="camera" />}
      <button className="btn" onClick={() => void import("../lib/calibrate/events").then((m) => m.openCalibration("gesture"))} title="Show a hand shape of your own a few times, name it and pick a command">
        ✨ Teach a new gesture
      </button>
      <button className="btn btn-danger" onClick={forceOff} aria-label="Force camera off" title="Stops the camera and all tracking (presence, gestures, recording, calls) right now. It stays off, even after a restart, until you press “Turn camera on”.">
        ⏻{full ? " Force camera off" : ""}
      </button>
    </>
  );
  return (
    <div className="cam-page">
      <header className="cam-head">
        <div className="grow">
          <h1>Camera</h1>
          <p className="cam-sub">Your webcam for the companion: it sees you, answers what you show it, scans, records and calls. Everything runs on this PC.</p>
        </div>
        {!slot && buttons(true)}
      </header>
      {slot && createPortal(<>{tabRow(true)}{buttons(adv)}</>, slot)}
      <div className="cam-grid">
        <div className="cam-left">
          <CameraPreview videoRef={video} s={s} set={set} on={on} users={state.users} error={err} onToggle={toggle} caption={caption} />
          <CamFacts s={s} />
          {tab === "live" && <AskPanel videoRef={video} on={on} s={s} />}
        </div>
        <div className="cam-right">
          {!slot && tabRow(false)}
          {tab === "live" && (
            <Suspense fallback={<p className="cam-muted">Loading gestures…</p>}>
              <GesturesHub key={hubView.key} view={hubView.view} on={on} onCameraOn={() => void toggle(true)} onManager={() => setTab("gestures")} />
            </Suspense>
          )}
          {tab === "gestures" && <GesturesPanel s={s} set={set} on={on} onCameraOn={() => void toggle(true)} />}
          {tab === "face" && <ReactPanel s={s} p={p} set={setPlus} setCam={set} />}
          {tab === "games" && (
            <Suspense fallback={<p className="cam-muted">Loading the games…</p>}>
              <CameraGames />
            </Suspense>
          )}
          {tab === "media" && (
            <>
              <nav className="cam-tabs cam-subtabs" role="tablist" aria-label="Scan and record">
                {MEDIA_TABS.map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={media === id} className={media === id ? "on" : ""} onClick={() => setMedia(id)}>
                    {label}
                  </button>
                ))}
              </nav>
              {media === "scan" && <ScanPanel videoRef={video} on={on} s={s} onSaved={() => setSaved(saved + 1)} />}
              {media === "record" && <RecordPanel videoRef={video} on={on} s={s} set={set} onCaption={setCaption} />}
              {media === "call" && (
                <Panel title="Calls" right="face to face with CRT Bot">
                  <p className="cam-muted">A full-window call: CRT Bot sees you, looks at you and mirrors you, and you talk with your voice. Studio view shows you with CRT Bot in the corner for OBS.</p>
                  <div className="cam-row">
                    <button className="btn btn-primary" disabled={s.when.calls === "off"} onClick={() => setCalling(true)}>Call CRT Bot</button>
                  </div>
                  <p className="cam-muted"><b>Calls with your phone or Mac</b> over your private link, and <b>calls with other people</b> through a browser link, are coming later: they need video streaming over the link and a call server.</p>
                </Panel>
              )}
            </>
          )}
          {tab === "settings" && <SettingsPanel key={settingsKey} s={s} set={set} p={p} setPlus={setPlus} />}
        </div>
      </div>
      {calling && <CallView s={s} onEnd={() => setCalling(false)} />}
    </div>
  );
}
