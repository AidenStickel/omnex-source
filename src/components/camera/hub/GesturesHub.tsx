// Camera page home: the Gestures hub (spec docs/superpowers/specs/2026-12-27-gestures-hub.md, owner's answers): a
// big section with the "what can I do" guide grouped by activity, a practice area (free practice and a guided
// drill), gesture profiles (Music, Gaming, Lessons, Presenting and your own), what's happening now (actions switch
// by context; lock it if you like), the quick menu, and a button into the full gesture manager. Loaded only when
// the Camera page shows it. Gesture doctor (2026-12-27): a third tab that learns from your misses.
// Pill Tabs (Clean Slate A, 2026-12-28): two panels like the example: "What can I do?" (profile pills, group chips,
// the gesture rows; profile tools and the context lock in Advanced) and "Practice" (practice, or the gesture doctor).
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { CTXS, type GCtx } from "../../../lib/camera/gestureCfg";
import { CTX_LABEL, CTX_SHORT, resolveContext } from "../../../lib/camera/hub/context";
import { BUILT_INS, isBuiltIn, listProfiles, profileCtx } from "../../../lib/camera/hub/profiles";
import { lastCtxSignals } from "../../../lib/camera/hub/ctxNow";
import { askYes } from "../../../lib/ask";
import { LineIco } from "../../argus/LineIco";
import { useAdvanced } from "../../companion/TitleSlot";
import { Panel } from "../CamParts";
import { HubGuide } from "./HubGuide";
import { HubPractice } from "./HubPractice";
import { useHub } from "./useHub";
import "./hub.css";

// Gesture doctor (2026-12-27): its own chunk, loaded when its tab opens.
const DoctorPanel = lazy(() => import("./DoctorPanel").then((m) => ({ default: m.DoctorPanel })));

export const QUICK_KEYS = "Ctrl+Alt+G";

export function GesturesHub(props: { on: boolean; onCameraOn: () => void; onManager: () => void; view?: string }) {
  const hub = useHub();
  const adv = useAdvanced();
  const [view0, target0] = (props.view ?? "").split(/:(.*)/);
  const [tab, setTab] = useState<"practice" | "doctor">(view0 === "doctor" ? "doctor" : "practice");
  const [target, setTarget] = useState(target0 ?? "");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const prac = useRef<HTMLDivElement>(null);
  const { prof } = hub;
  const profiles = listProfiles(prof);
  const now = resolveContext({ ...lastCtxSignals(), force: prof.force, hint: profileCtx(prof) });
  const practice = (id: string) => (setTarget(id), setTab("practice"), prac.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }));
  // Opened for practice or the doctor (voice, a link): bring that panel into view.
  useEffect(() => {
    if (view0 === "practice" || view0 === "doctor") prac.current?.scrollIntoView?.({ block: "nearest" });
  }, [view0]);
  const cur = profiles.find((p) => p.active);
  return (
    <>
      <Panel
        title="What can I do?"
        icon={<LineIco n="hand" s={15} />}
        className="hub-what"
        right={
          <button className="link-btn hub-full" onClick={props.onManager} title="Active and Disabled lists, Try-it, delete and restore">
            Full manager
          </button>
        }
      >
        <div className="hub" aria-label="Gestures hub">
          <div className="cam-row hub-top">
            {profiles.length <= 6 ? (
              <span className="seg hub-pseg" role="group" aria-label="Gesture profile">
                {profiles.map((p) => (
                  <button key={p.id} className={p.active ? "on" : ""} aria-pressed={p.active} onClick={() => hub.switchTo(p.id)} title={p.blurb}>{p.name}</button>
                ))}
              </span>
            ) : (
              <label className="hub-field">
                <span>Profile</span>
                <select className="cam-sel" value={prof.active} onChange={(e) => hub.switchTo(e.target.value)} aria-label="Gesture profile">
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
            )}
            <span className="cam-muted hub-blurb">{cur?.blurb ?? BUILT_INS[0].blurb}</span>
          </div>
          {adv && (
            <div className="cam-row hub-top hub-tools">
              <label className="hub-field">
                <span>Right now</span>
                <select className="cam-sel" value={prof.force} onChange={(e) => hub.setForce(e.target.value as GCtx | "")} aria-label="Gesture context" title="A gesture's actions can switch by what's happening: music playing, a lesson, presenting, a game or the plain desktop. Lock one here, or leave it automatic.">
                  <option value="">Automatic ({CTX_LABEL[now]})</option>
                  {CTXS.map((c) => (
                    <option key={c} value={c}>Always: {CTX_SHORT[c]}</option>
                  ))}
                </select>
              </label>
              {naming ? (
                <>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && (hub.saveAs(name), setNaming(false), setName(""))} placeholder="Name, like Movie night" aria-label="New profile name" />
                  <button className="btn btn-sm" disabled={!name.trim()} onClick={() => (hub.saveAs(name), setNaming(false), setName(""))}>Save</button>
                  <button className="link-btn" onClick={() => setNaming(false)}>Cancel</button>
                </>
              ) : (
                <button className="link-btn" onClick={() => setNaming(true)}>Save as a new profile</button>
              )}
              {isBuiltIn(prof.active) && prof.active !== "normal" && prof.sets[prof.active] && (
                <button className="link-btn" onClick={() => void askYes(`Put ${cur?.name} back as it came?`).then((y) => y && hub.reset(prof.active))}>Reset this profile</button>
              )}
              {!isBuiltIn(prof.active) && (
                <button className="link-btn" onClick={() => void askYes(`Delete the profile “${cur?.name}”? My gestures comes back.`).then((y) => y && hub.remove(prof.active))}>Delete this profile</button>
              )}
              <span className="grow" />
              <button className="btn btn-sm" onClick={() => void import("../../../lib/camera/hub/quick").then((m) => m.openQuickMenu())} title="A small menu to change gestures from anywhere in Omnex">
                Quick menu ({QUICK_KEYS})
              </button>
            </div>
          )}
          <HubGuide hub={hub} onPractice={practice} />
        </div>
      </Panel>
      <div ref={prac}>
        <Panel
          title="Practice"
          icon={<LineIco n="target" s={15} />}
          className="hub-prac"
          right={
            <nav className="hub-ptabs" role="tablist" aria-label="Practice">
              <button role="tab" aria-selected={tab === "practice"} className={tab === "practice" ? "on" : ""} onClick={() => setTab("practice")}>Practice</button>
              <button role="tab" aria-selected={tab === "doctor"} className={tab === "doctor" ? "on" : ""} onClick={() => setTab("doctor")} title="Learns from your misses and fixes gestures that don't work every time">Gesture doctor</button>
            </nav>
          }
        >
          {tab === "doctor" ? (
            <Suspense fallback={<p className="cam-muted">Loading the gesture doctor…</p>}>
              <DoctorPanel hub={hub} on={props.on} onCameraOn={props.onCameraOn} />
            </Suspense>
          ) : (
            <HubPractice key={target} hub={hub} on={props.on} onCameraOn={props.onCameraOn} target={target} />
          )}
        </Panel>
      </div>
    </>
  );
}
