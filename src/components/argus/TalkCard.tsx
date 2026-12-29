// Companion page, Argus section: the "Argus: talk" card (owner's answers 1, 2, 3, 4, 8 and 18, 2026-12-27).
// How often it speaks up, its personality, briefings, conversations (keep talking, talk over it, only my voice,
// whisper mode), fast spoken answers, HUD panels and popup cards, the four monitors and moving Argus with the camera (look + gesture,
// fingers, point, follow my eyes; 2026-12-27) and the welcome-home song (WelcomeSong.tsx). Loaded with the page (lazy).
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { COMPANION_SETTINGS_EVENT } from "../../lib/companion/settings";
import { SWITCH_PREFIX } from "../../lib/voice/v3/switches";
import { decodeTalk, encodeTalk, parsePlace, parsePrint, talkKey, VOICEPRINT_KEY, type TalkSettings } from "../../lib/argus/talk/settings";
import { showPanel } from "../../lib/argus/talk/panels";
import { LOOK_GESTURES } from "../../lib/argus/talk/camMove";
import { ENROLL_EVENT, ENROLL_KEY } from "../../lib/argus/talk/talkOps";
import { Options, Row, Seg, Toggle } from "../companion/HomeParts";
import { Sel } from "../companion/p2/P2Parts";

const EnrollVoice = lazy(() => import("./EnrollVoice").then((m) => ({ default: m.EnrollVoice })));
const ConvoFull = lazy(() => import("./ConvoCard").then((m) => ({ default: m.ConvoFull })));
const WelcomeSong = lazy(() => import("./WelcomeSong").then((m) => ({ default: m.WelcomeSong })));
const BrainRows = lazy(() => import("./BrainRows").then((m) => ({ default: m.BrainRows })));
const MorePanelsRows = lazy(() => import("./MorePanelsRows").then((m) => ({ default: m.MorePanelsRows })));
const BARGE_KEY = `${SWITCH_PREFIX}bargeIn`;

function useTalk() {
  const [raw, setRaw] = useState<Record<string, string>>({});
  const load = useCallback(() => void api.settingsAll().then(setRaw).catch(() => {}), []);
  useEffect(() => {
    load();
    const un = listen(COMPANION_SETTINGS_EVENT, load);
    return () => void un.then((f) => f());
  }, [load]);
  const s = decodeTalk(raw);
  const setRawKey = async (k: string, v: string) => {
    setRaw((r) => ({ ...r, [k]: v }));
    await api.settingsSet(k, v).catch(() => {});
    await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
  };
  const set = <K extends keyof TalkSettings>(k: K, v: TalkSettings[K]) => void setRawKey(talkKey(k), encodeTalk(v));
  return { s, raw, set, setRawKey };
}

const PRO: [TalkSettings["proactivity"], string, string][] = [["matters", "When it matters", "Important things and your briefings"], ["very", "Very proactive", "Tips, reminders and remarks too"], ["asked", "Only when asked", "Silent unless something is critical"]];
const STYLE: [TalkSettings["personality"], string, string][] = [["adaptive", "Adapts to me", "Formal at work, relaxed in games"], ["butler", "Dry British butler", "Polite, unflappable, a little witty"], ["professional", "Strictly professional", "Short and precise, no jokes"]];
const MON: [TalkSettings["monitors"], string, string][] = [["stay", "Stays where I put it", ""], ["follow", "Follows my attention", "Where you look (camera) or the window you use"], ["home", "Home monitor, visits others", "Comes over to show you something, then goes back"]];

const CAM_SCREENS: [number, string][] = [[-1, "Main screen"], [1, "Monitor 1"], [2, "Monitor 2"], [3, "Monitor 3"], [4, "Monitor 4"]];

export function TalkShort() {
  const { s, set } = useTalk();
  return (
    <>
      <Row label="Speaks up"><Sel label="Speaks up" value={s.proactivity} onChange={(v) => set("proactivity", v)} options={PRO.map(([v, t]) => [v, t])} /></Row>
      <Row label="Personality"><Sel label="Personality" value={s.personality} onChange={(v) => set("personality", v)} options={STYLE.map(([v, t]) => [v, t])} /></Row>
      <Row label="Briefings"><Toggle on={s.briefMorning || s.briefEvening} onChange={(v) => (set("briefMorning", v), set("briefEvening", v))} label="Morning and evening briefings" /></Row>
      <Row label="Monitors"><Sel label="Monitors" value={s.monitors} onChange={(v) => set("monitors", v)} options={MON.map(([v, t]) => [v, t])} /></Row>
    </>
  );
}

/** Pill Tabs Argus hub: "How Argus acts" (personality and how often it speaks up, as pill choices). */
const SHORT: Record<string, string> = { butler: "British butler", professional: "Professional", very: "Often" };
export function TalkActs() {
  const { s, set } = useTalk();
  return (
    <div className="agx-acts">
      <small className="muted">Personality</small>
      <Seg label="Personality" value={s.personality} onChange={(v) => set("personality", v)} options={STYLE.map(([v, t]) => [v, SHORT[v] ?? t])} />
      <small className="muted">Speaks up</small>
      <Seg label="Speaks up" value={s.proactivity} onChange={(v) => set("proactivity", v)} options={PRO.map(([v, t]) => [v, SHORT[v] ?? t])} />
    </div>
  );
}

/** Pill Tabs Argus hub (Simple mode): the HUD panels switch. */
export function TalkHud() {
  const { s, set } = useTalk();
  return <Row label="Show HUD panels" sub="Briefings, timers, PC stats and lesson steps beside Argus"><Toggle on={s.panels} onChange={(v) => set("panels", v)} label="Show HUD panels" /></Row>;
}

function City(props: { s: TalkSettings; set: ReturnType<typeof useTalk>["set"] }) {
  const place = parsePlace(props.s.location);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const find = async () => {
    const r = await invoke<{ name: string; lat: number; lon: number }[]>("argus_geocode", { name: q }).catch((e) => (setMsg(String(e)), null));
    if (!r) return;
    if (!r[0]) return setMsg(`Couldn't find ${q}.`);
    props.set("location", JSON.stringify(r[0]));
    setQ("");
    setMsg("");
  };
  return (
    <Row label="City" sub={place ? place.name : "For the weather; or say “my city is …”"}>
      <span className="row gap">
        <input className="input cp-in p2-sel" value={q} onChange={(e) => setQ(e.target.value.slice(0, 80))} onKeyDown={(e) => e.key === "Enter" && q.trim() && void find()} placeholder={place ? "Change city" : "City name"} aria-label="City for the weather" />
        <button className="btn btn-sm" disabled={!q.trim()} onClick={() => void find()}>Find</button>
      </span>
      {msg && <small className="muted">{msg}</small>}
    </Row>
  );
}

export function TalkFull() {
  const { s, raw, set, setRawKey } = useTalk();
  const [enroll, setEnroll] = useState(false);
  const print = parsePrint(raw[VOICEPRINT_KEY]);
  // "Learn my voice" (voice command) opens this step.
  useEffect(() => {
    const open = () => setEnroll(true);
    try {
      if (sessionStorage.getItem(ENROLL_KEY)) (sessionStorage.removeItem(ENROLL_KEY), setEnroll(true));
    } catch {
      // no storage: the event still works
    }
    window.addEventListener(ENROLL_EVENT, open);
    return () => window.removeEventListener(ENROLL_EVENT, open);
  }, []);
  return (
    <>
      <h4>Speaking up</h4>
      <Options label="How often Argus speaks up" value={s.proactivity} onChange={(v) => set("proactivity", v)} options={PRO} />
      <h4>Personality</h4>
      <Options label="Personality" value={s.personality} onChange={(v) => set("personality", v)} options={STYLE} />
      <h4>Briefings</h4>
      <Row label="Morning briefing" sub="The first time you're here after 5 am"><Toggle on={s.briefMorning} onChange={(v) => set("briefMorning", v)} label="Morning briefing" /></Row>
      <Row label="Evening wrap-up" sub="After 8 pm, or when you say “good night”"><Toggle on={s.briefEvening} onChange={(v) => set("briefEvening", v)} label="Evening wrap-up" /></Row>
      <Row label="Status report" sub="When you say “status report”"><Toggle on={s.briefStatus} onChange={(v) => set("briefStatus", v)} label="Status report" /></Row>
      <Row label="Weather" sub="From open-meteo (free, no account)"><Toggle on={s.briefWeather} onChange={(v) => set("briefWeather", v)} label="Weather in briefings" /></Row>
      {s.briefWeather && <><City s={s} set={set} /><Row label="Units"><Seg label="Temperature units" value={s.units} onChange={(v) => set("units", v)} options={[["f", "°F"], ["c", "°C"]]} /></Row></>}
      <h4>Conversation</h4>
      <Row label="Keep talking" sub="No wake word needed until a pause or “that's all”"><Toggle on={s.convo} onChange={(v) => set("convo", v)} label="Keep talking without the wake word" /></Row>
      {s.convo && <Row label="Pause that ends it" sub={`${s.convoSecs} s`}><input type="range" className="p2-range" min={4} max={30} step={1} value={s.convoSecs} onChange={(e) => set("convoSecs", Number(e.target.value))} aria-label="Seconds of silence that end a conversation" /></Row>}
      <Row label="Talk over it" sub="Speaking stops its reply; its own voice never does"><Toggle on={raw[BARGE_KEY] !== "0"} onChange={(v) => void setRawKey(BARGE_KEY, v ? "1" : "0")} label="Talk over replies" /></Row>
      <Row label="Only my voice" sub={print ? "Your voiceprint is saved on this PC" : "Learn your voice first"}><Toggle on={s.ownerOnly} onChange={(v) => set("ownerOnly", v)} label="Only obey my voice" /></Row>
      {s.ownerOnly && print && <Row label="How strict" sub={`${Math.round(s.ownerMatch * 100)}%`}><input type="range" className="p2-range" min={0.3} max={0.8} step={0.05} value={s.ownerMatch} onChange={(e) => set("ownerMatch", Number(e.target.value))} aria-label="How close a voice must be to yours" /></Row>}
      {enroll ? <Suspense fallback={null}><EnrollVoice onDone={() => setEnroll(false)} /></Suspense> : (
        <Row label="Voiceprint" sub="A few short lines; audio never leaves this PC">
          <span className="row gap">
            <button className="btn btn-sm" onClick={() => setEnroll(true)}>{print ? "Learn again" : "Learn my voice"}</button>
            {print && <button className="btn btn-sm btn-ghost" onClick={() => void setRawKey(VOICEPRINT_KEY, "")}>Forget</button>}
          </span>
        </Row>
      )}
      <Row label="Whisper mode" sub="You whisper or it's quiet hours: softer, shorter answers"><Toggle on={s.whisper} onChange={(v) => set("whisper", v)} label="Whisper mode" /></Row>
      <Suspense fallback={null}><BrainRows /></Suspense>
      <h4>Spoken answers</h4>
      <Row label="Fast local answers" sub="Quick questions to a small model, hard ones to a strong one (Ollama, thinking off)"><Toggle on={s.fastVoice} onChange={(v) => set("fastVoice", v)} label="Fast local answers" /></Row>
      {s.fastVoice && <>
        <Row label="Quick model"><input className="input cp-in p2-sel" value={s.quickModel} onChange={(e) => set("quickModel", e.target.value.trim())} aria-label="Quick model" /></Row>
        <Row label="Hard model"><input className="input cp-in p2-sel" value={s.hardModel} onChange={(e) => set("hardModel", e.target.value.trim())} aria-label="Hard model" /></Row>
      </>}
      <Suspense fallback={null}><ConvoFull /></Suspense>
      <Suspense fallback={null}><WelcomeSong /></Suspense>
      <h4>HUD panels</h4>
      <Row label="Panels beside Argus" sub="Briefings, timers, PC stats, results"><Toggle on={s.panels} onChange={(v) => set("panels", v)} label="HUD panels" /></Row>
      {s.panels && <>
        <Row label="Welcome home cards" sub="“Wake up, daddy's home”: welcome, now playing, while you were away, system status"><Toggle on={s.cardsWelcome} onChange={(v) => set("cardsWelcome", v)} label="Welcome home cards" /></Row>
        <Row label="Timers and reminders" sub="A live countdown, then a done card with a chime"><Toggle on={s.cardsTimers} onChange={(v) => set("cardsTimers", v)} label="Timer cards" /></Row>
        <Row label="Answers and weather" sub="His answer to a question beside him"><Toggle on={s.cardsAnswers} onChange={(v) => set("cardsAnswers", v)} label="Answer cards" /></Row>
        <Row label="Alerts" sub="Downloads, PC Guardian warnings, low disk, camera on or off"><Toggle on={s.cardsAlerts} onChange={(v) => set("cardsAlerts", v)} label="Alert cards" /></Row>
        <Row label="What I'm doing" sub="On “what are you doing?” and while multi-step work runs"><Toggle on={s.cardsActivity} onChange={(v) => set("cardsActivity", v)} label="What I'm doing card" /></Row>
        <Suspense fallback={null}><MorePanelsRows /></Suspense>
        <Row label="Try them"><button className="btn btn-sm" onClick={() => void import("../../lib/argus/talk/cards").then((m) => m.sampleCards(Date.now()).forEach((p) => showPanel(p)))}>Show sample cards</button></Row>
      </>}
      <h4>Full HUD</h4>
      <Row label="Full HUD" sub="“Argus, HUD on”: time, weather, system, tasks, cards, music and calendar over every monitor. Esc or “HUD off” hides it."><Toggle on={s.hud} onChange={(v) => set("hud", v)} label="Full HUD" /></Row>
      {s.hud && <>
        <Row label="HUD motion" sub="Reduced motion in Settings keeps it still"><Sel label="HUD motion" value={s.hudMotion} onChange={(v) => set("hudMotion", v)} options={[["subtle", "Subtle"], ["full", "Full"], ["off", "Still"]]} /></Row>
        <Row label="Try it"><button className="btn btn-sm" onClick={() => void import("../../lib/argus/hud/hudRt").then((m) => m.hudShow(!m.hudShown()))}>Show or hide the HUD</button></Row>
      </>}
      <h4>Four monitors</h4>
      <Options label="Monitors" value={s.monitors} onChange={(v) => set("monitors", v)} options={MON} />
      <h4>Move with the camera</h4>
      <Row label="Look + gesture" sub="Look at a monitor and do the gesture"><Toggle on={s.camLook} onChange={(v) => set("camLook", v)} label="Look and gesture moves Argus" /></Row>
      {s.camLook && <Row label="Gesture"><Sel label="Look gesture" value={s.camLookGesture} onChange={(v) => set("camLookGesture", v)} options={LOOK_GESTURES} /></Row>}
      <Row label="Fingers = monitor" sub="Hold up 1 to 4 fingers, counted left to right"><Toggle on={s.camFingers} onChange={(v) => set("camFingers", v)} label="Fingers pick the monitor" /></Row>
      <Row label="Point left or right" sub="One monitor that way; songs while music plays"><Toggle on={s.camPoint} onChange={(v) => set("camPoint", v)} label="Point moves Argus" /></Row>
      <Row label="Follow my eyes" sub="Goes to the monitor you look at by itself"><Toggle on={s.monitors === "follow"} onChange={(v) => set("monitors", v ? "follow" : "stay")} label="Follow my eyes" /></Row>
      <Row label="Camera is on monitor" sub="Look + gesture and follow need it"><Sel label="Camera is on monitor" value={s.camScreen < 1 ? -1 : s.camScreen} onChange={(v) => set("camScreen", v)} options={CAM_SCREENS} /></Row>
    </>
  );
}
