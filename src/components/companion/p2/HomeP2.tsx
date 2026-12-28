// Companion page P2 "Stage hero + cards" (owner's pick; redesign 2026-12). One strict grid: the Live Stage and
// "Right now" side by side (2fr / 1fr, same height), then the settings as even cards, four per row on wide screens,
// each three or four rows tall; "All settings" opens the card's full panel (the earlier panels, unchanged).
// Adding a card: one entry in CARDS (related cards sit next to each other); the CSS keeps the last row filled.
import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { CHARACTERS, CHARACTER_IDS, charName } from "../../../lib/companion/characters";
import { HOLO_ID, HOLO_NAME, HOLO_SIZE, HOLO_VOICE, isHolo } from "../../../lib/companion/holo/id";
import { HoloPreview, HoloTile } from "../HoloCanvas";
import type { CompanionSettings } from "../../../lib/companion/settings";
import { NAVIGATE } from "../../../lib/api";
import { useCameraSettings } from "../../camera/useCamera";
import { AskLine } from "../chat/AskLine";
import { CameraSection } from "../CameraSection";
import { Behavior, Check, Commands, HowToCall, Options, Row, Seg, Toggle, WhenShows, WhereLives, learnedLine, type SetFn } from "../HomeParts";
import { PlayPanel } from "../PlayPanel";
import { CharTile, StagePreview } from "../StagePreview";
import { StatusPanel } from "../StatusPanel";
import { LyricsPanel } from "../LyricsPanel";
import { GamesPanel } from "../GamesPanel";
import { GamesShort } from "./P2Games";
import { GAMES_PANEL } from "../../../lib/camera/events";
import { TALK_STEPS } from "../../../lib/companion/talk";
import { Drawer, P2Card, RightNow, Sel } from "./P2Parts";
import { CalibrateButton } from "../../calibrate/CalibrateButton";
import { MoodsFull, MoodsShort } from "./P2Moods";
import { PERSONALITY, StageTop } from "./StageTop";
import { PhoneFull, PhoneShort } from "./P2Phone";
import "../../../companionP2.css";

/** Tune everything: its card face and full panel load only when the page shows (the registry is big). */
const TuneShort = lazy(() => import("../tune/TunePanel").then((m) => ({ default: m.TuneShort })));
const TunePanel = lazy(() => import("../tune/TunePanel").then((m) => ({ default: m.TunePanel })));
/** Desktop and screen (climbing windows, screens, screen awareness): loads with the page, not at start-up. */
const DesktopShort = lazy(() => import("./P2Desktop").then((m) => ({ default: m.DesktopShort })));
const DesktopFull = lazy(() => import("./P2Desktop").then((m) => ({ default: m.DesktopFull })));
/** Memory of you and Lessons (owner's 7th and 10th answers): loaded when the page shows. */
const MemoryShort = lazy(() => import("./P2Memory").then((m) => ({ default: m.MemoryShort })));
const MemoryFull = lazy(() => import("./P2Memory").then((m) => ({ default: m.MemoryFull })));
const LessonsShort = lazy(() => import("./P2Lessons").then((m) => ({ default: m.LessonsShort })));
const LessonsFull = lazy(() => import("./P2Lessons").then((m) => ({ default: m.LessonsFull })));
/** Argus Hands: operating apps on screen and games by voice (loaded with the page). */
const HandsShort = lazy(() => import("../../argus/HandsCard").then((m) => ({ default: m.HandsShort })));
const HandsFull = lazy(() => import("../../argus/HandsCard").then((m) => ({ default: m.HandsFull })));
// Argus Mind (spec 2026-12-27-argus-jarvis, part 5): memory, inbox, research, building, self-improvement.
const MindShort = lazy(() => import("../../argus/mind/MindCard").then((m) => ({ default: m.MindShort })));
const MindFull = lazy(() => import("../../argus/mind/MindCard").then((m) => ({ default: m.MindFull })));
/** Argus Control: lights, protocols, performance and smart home (owner's answers 5, 11, 7c, 12). */
const ControlShort = lazy(() => import("../../argus/ControlCard").then((m) => ({ default: m.ControlShort })));
const ControlFull = lazy(() => import("../../argus/ControlCard").then((m) => ({ default: m.ControlFull })));
/** Argus Guardian (health, security, away, games): loaded when the page shows. */
const GuardianShort = lazy(() => import("../../argus/GuardianCard").then((m) => ({ default: m.GuardianShort })));
const GuardianFull = lazy(() => import("../../argus/GuardianFull").then((m) => ({ default: m.GuardianFull })));
/** Argus section: talk (proactivity, personality, briefings, conversation, HUD panels, monitors). */
const TalkShort = lazy(() => import("../../argus/TalkCard").then((m) => ({ default: m.TalkShort })));
const TalkFull = lazy(() => import("../../argus/TalkCard").then((m) => ({ default: m.TalkFull })));
/** Argus awareness: live awareness, screen watching, show and act, the private day log (spec 2026-12-27-jarvis-next). */
const AwareShort = lazy(() => import("../../argus/AwareCard").then((m) => ({ default: m.AwareShort })));
const AwareFull = lazy(() => import("../../argus/AwareCard").then((m) => ({ default: m.AwareFull })));
/** Spotify (spec 2026-12-27-spotify): connect, now playing, playlists and its settings. */
const SpotifyShort = lazy(() => import("../../argus/SpotifyCard").then((m) => ({ default: m.SpotifyShort })));
const SpotifyFull = lazy(() => import("../../argus/SpotifyCard").then((m) => ({ default: m.SpotifyFull })));
const ConvoShort = lazy(() => import("../../argus/ConvoCard").then((m) => ({ default: m.ConvoShort })));
const ConvoFull = lazy(() => import("../../argus/ConvoCard").then((m) => ({ default: m.ConvoFull })));

/** Cards drawn in the top section (StageTop), so the grid doesn't repeat them. */
const TOP = new Set(["calling"]);
type Card = { key: string; title: string; icon: string; short: ReactNode; full: ReactNode };
const VISION: [CompanionSettings["vision"], string][] = [["off", "Off"], ["ask", "Ask each time"], ["look", "When I say “look”"], ["always", "Always allowed"]];

function Personality(props: { s: CompanionSettings; set: SetFn }) {
  return (
    <>
      <Seg label="Personality" value={props.s.personality} onChange={(v) => props.set("personality", v)} options={PERSONALITY} />
      {props.s.personality === "custom" && <textarea className="input cp-txt" value={props.s.customText} onChange={(e) => props.set("customText", e.target.value)} placeholder="Describe how it should talk…" aria-label="Custom personality" />}
    </>
  );
}

function Bubble(props: { s: CompanionSettings; set: SetFn; all?: boolean }) {
  const { s, set } = props;
  return (
    <>
      <Check on={s.bubbleSaid} label="Show what I said" onChange={(v) => set("bubbleSaid", v)} />
      <Check on={s.bubbleAnswer} label="Show its answer" onChange={(v) => set("bubbleAnswer", v)} />
      <Check on={s.bubbleThinking} label="Show “thinking…” dots" onChange={(v) => set("bubbleThinking", v)} />
      {props.all && <Check on={s.bubbleCaptions} label="Show lesson captions" onChange={(v) => set("bubbleCaptions", v)} />}
      <Row label="Hide after"><Seg label="Hide the bubble after" value={s.bubbleSecs} onChange={(v) => set("bubbleSecs", v)} options={[[5, "5 s"], [10, "10 s"], [0, "Stay"]]} /></Row>
    </>
  );
}

function VoiceBrain(props: { s: CompanionSettings; set: SetFn; all?: boolean }) {
  const { s, set } = props;
  return (
    <>
      <Row label="How much it talks" sub={props.all ? TALK_STEPS[s.talk]?.hint : undefined}>
        <span className="cp-talk">
          <input type="range" min={0} max={3} step={1} value={s.talk} onChange={(e) => set("talk", Number(e.target.value))} aria-label="How much it talks" aria-valuetext={TALK_STEPS[s.talk]?.label} />
          <span className="cp-talk-labels" aria-hidden>{TALK_STEPS.map((t, i) => <b key={t.label} className={i === s.talk ? "on" : ""}>{t.label}</b>)}</span>
        </span>
      </Row>
      <Row label="Voice" sub={props.all ? "Empty = the Voice page's voice" : undefined}><input className="input cp-in p2-sel" value={s.voice} onChange={(e) => set("voice", e.target.value)} aria-label="Voice" placeholder="Omnex voice" /></Row>
      <Row label="Speak as it writes"><Toggle on={s.speakAsWrites} onChange={(v) => set("speakAsWrites", v)} label="Speak as it writes" /></Row>
      {props.all && <Row label="Speed" sub={`${s.speed.toFixed(1)}×`}><input type="range" min={0.5} max={2} step={0.1} value={s.speed} onChange={(e) => set("speed", Number(e.target.value))} aria-label="Speed" /></Row>}
      <Row label="Brain"><Sel label="Brain" value={s.brain} onChange={(v) => set("brain", v)} options={[["auto", "Auto by task"], ["faster", "Faster"], ["smarter", "Smarter"]]} /></Row>
    </>
  );
}

function Animation(props: { s: CompanionSettings; set: SetFn; all?: boolean }) {
  const { s, set } = props;
  return (
    <>
      <Row label="Smoothness"><Sel label="Frame rate" value={s.fps} onChange={(v) => set("fps", v)} options={[[12, "Classic 12 fps"], [24, "Smooth 24 fps"]]} /></Row>
      <Row label="Sleep after" sub={props.all ? "Idle minutes" : undefined}><Sel label="Sleep after" value={s.sleepAfter} onChange={(v) => set("sleepAfter", v)} options={[0, 2, 5, 10, 20, 30, 60].map((m) => [m, m ? `${m} min` : "Never"] as [number, string])} /></Row>
      <Row label="Sounds"><Toggle on={s.soundsOn} onChange={(v) => set("soundsOn", v)} label="Sounds" /></Row>
      {props.all && <Row label="Volume" sub={`${Math.round(s.volume * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set("volume", Number(e.target.value))} aria-label="Volume" disabled={!s.soundsOn} /></Row>}
    </>
  );
}

function Seeing(props: { s: CompanionSettings; set: SetFn }) {
  const cam = useCameraSettings();
  const when: [string, string][] = [["off", "Off"], ["use", "While I use it"], ["always", "Whenever Omnex runs"]];
  return (
    <>
      <Row label="Screen vision"><Sel label="Screen vision" value={props.s.vision} onChange={(v) => props.set("vision", v)} options={VISION} /></Row>
      <Row label="Camera"><Sel label="Camera sees you" value={cam.s.when.presence as string} onChange={(v) => void cam.set("when.presence", v as never)} options={when} /></Row>
      <Row label="Gestures"><Sel label="Gestures" value={cam.s.when.gestures as string} onChange={(v) => void cam.set("when.gestures", v as never)} options={when} /></Row>
      <Row label="Calibrate" sub="Hands, face, moves; stop any time"><CalibrateButton tool="camera" small /></Row>
    </>
  );
}

/** Argus (the hologram): its size and its own voice (owner, 2026-12-27). */
function HoloRows(props: { s: CompanionSettings; set: SetFn; all?: boolean }) {
  const { s, set } = props;
  return (
    <>
      <Row label="Size" sub={`${s.holoSize} px`}><input type="range" className="p2-range" min={HOLO_SIZE.min} max={HOLO_SIZE.max} step={10} value={s.holoSize} onChange={(e) => set("holoSize", Number(e.target.value))} aria-label={`${HOLO_NAME} size`} /></Row>
      <Row label="Its voice" sub={props.all ? `Omnex speaks in this voice while ${HOLO_NAME} is out; CRT Bot brings your voice back. Empty = your Voice page voice.` : undefined}>
        <input className="input cp-in p2-sel" value={s.holoVoice} onChange={(e) => set("holoVoice", e.target.value.trim())} aria-label={`${HOLO_NAME}'s voice`} placeholder="Omnex voice" title={`Default: ${HOLO_VOICE} (Justin, British male)`} />
      </Row>
    </>
  );
}

const HOLO_LINE = `${HOLO_NAME} is a calm hologram: it floats where you put it, its rings follow your voice while it listens and turn into a glowing wave while it speaks.`;

export function cards(s: CompanionSettings, set: SetFn, showStatus: () => void, openCard: (k: string) => void = () => {}): Card[] {
  const holo = isHolo(s.character);
  const name = charName(s.character);
  const picks = [...CHARACTER_IDS.map((id) => <CharTile key={id} id={id} name={CHARACTERS[id].name} on={s.character === id} onPick={() => set("character", id)} />), <HoloTile key={HOLO_ID} on={holo} onPick={() => set("character", HOLO_ID)} />];
  return [
    { key: "character", title: "Character", icon: "◉", short: <><div className="p2-char">{picks}<small className="muted">{holo ? HOLO_LINE : `${name} walks, waves, dances and has 113 extra moves and 29 moods.`}</small></div>{holo ? <HoloRows s={s} set={set} /> : <Personality s={s} set={set} />}</>, full: <><div className="cp-picks">{picks}<p className="muted small cp-onechar">CRT Bot walks, waves, dances, and has 113 extra moves (33 of them for the camera) and 29 moods, each with its own face, colours, idle, walk, talk and reaction. {HOLO_LINE} It boots up when it wakes, tilts and leaves a light trail when you drag it, and ripples when you let go.</p></div>{holo && <><h4>{HOLO_NAME}</h4><HoloRows s={s} set={set} all /></>}<h4>Personality</h4><Personality s={s} set={set} /></> },
    ...(holo ? [{ key: "argustalk", title: `${HOLO_NAME}: talk`, icon: "◎", short: <Suspense fallback={null}><TalkShort /></Suspense>, full: <Suspense fallback={null}><TalkFull /></Suspense> }] : []),
    ...(holo ? [{ key: "aware", title: `${HOLO_NAME}: awareness`, icon: "◈", short: <Suspense fallback={null}><AwareShort /></Suspense>, full: <Suspense fallback={null}><AwareFull /></Suspense> }] : []),
    // Conversation (2026-12-27): Argus has it inside "Argus: talk"; CRT Bot gets its own card.
    ...(!holo ? [{ key: "convo", title: "Conversation", icon: "💭", short: <Suspense fallback={null}><ConvoShort /></Suspense>, full: <Suspense fallback={null}><ConvoFull argus={false} /></Suspense> }] : []),
    { key: "where", title: "Where and when", icon: "⌖", short: <><Row label="Where it lives"><Sel label="Where it lives" value={s.roam} onChange={(v) => set("roam", v)} options={[["wander", "Wander the screen"], ["edges", "Window edges"], ["follow", "Follow the mouse"], ["stay", "Stay put"]]} /></Row><Row label="Shows"><Sel label="When it shows" value={s.show} onChange={(v) => set("show", v)} options={[["hideGames", "Always, hide in games"], ["voiceOn", "While voice is on"], ["afterWake", "After the wake word"], ["always", "Always"]]} /></Row></>, full: <><h4>Where it lives</h4><WhereLives s={s} set={set} /><h4>When it shows</h4><WhenShows s={s} set={set} /></> },
    { key: "spotify", title: "Spotify", icon: "♫", short: <Suspense fallback={null}><SpotifyShort /></Suspense>, full: <Suspense fallback={null}><SpotifyFull /></Suspense> },
    { key: "control", title: "Control", icon: "⚡", short: <Suspense fallback={null}><ControlShort /></Suspense>, full: <Suspense fallback={null}><ControlFull /></Suspense> },
    { key: "desktop", title: "Desktop and screen", icon: "🖥", short: <Suspense fallback={null}><DesktopShort s={s} set={set} /></Suspense>, full: <Suspense fallback={null}><DesktopFull s={s} set={set} /></Suspense> },
    { key: "calling", title: "Calling it", icon: "🎤", short: <><Check on={s.callWake} label="Wake word" onChange={(v) => set("callWake", v)} /><Check on={s.callPtt} label="Push-to-talk key" onChange={(v) => set("callPtt", v)} /><Check on={s.callClick} label="Click on it" onChange={(v) => set("callClick", v)} /><Row label="Always listen"><Toggle on={s.alwaysListen} onChange={(v) => set("alwaysListen", v)} label="Always listen for my wake word" /></Row><CalibrateButton tool="voice" small /></>, full: <><HowToCall s={s} set={set} /><CalibrateButton tool="voice" small /><h4>Commands</h4><Commands s={s} set={set} /></> },
    { key: "bubble", title: "Speech bubble", icon: "💬", short: <Bubble s={s} set={set} />, full: <Bubble s={s} set={set} all /> },
    { key: "voice", title: "Voice and brain", icon: "🔊", short: <VoiceBrain s={s} set={set} />, full: <VoiceBrain s={s} set={set} all /> },
    { key: "seeing", title: "Seeing", icon: "◎", short: <Seeing s={s} set={set} />, full: <><h4>Screen vision</h4><Options label="Screen vision" value={s.vision} onChange={(v) => set("vision", v)} options={VISION} /><CameraSection /></> },
    { key: "play", title: "Play", icon: "★", short: <><Row label="Comments"><Sel label="Comments" value={s.comments} onChange={(v) => set("comments", v)} options={[[0, "Off"], [1, "Rarely"], [2, "Sometimes"], [3, "Often"]]} /></Row><Row label="When fed up"><Sel label="When fed up" value={s.fedUp} onChange={(v) => set("fedUp", v)} options={[["sulk", "Sulks"], ["storm", "Storms off"], ["pixel", "Throws a pixel"]]} /></Row><Row label="Play with windows"><Toggle on={s.winPlay} onChange={(v) => set("winPlay", v)} label="Play with windows" /></Row></>, full: <PlayPanel s={s} set={set} /> },
    { key: "status", title: "Status and check-ins", icon: "📊", short: <><Row label="Status card"><Sel label="Status card" value={s.cardTime} onChange={(v) => set("cardTime", v)} options={[["auto", "Hide after 20 s"], ["closed", "Until closed"]]} /></Row><Row label="Check-ins"><Sel label="Check-ins" value={s.checkIns} onChange={(v) => set("checkIns", v)} options={[["alerts", "Only alerts"], ["hourly", "Every hour"], ["back", "When I come back"]]} /></Row><Row label="Daily recap"><Sel label="Daily recap" value={s.recap} onChange={(v) => set("recap", v)} options={[["night", "On “good night”"], ["time", "At a set time"], ["ask", "Only when asked"]]} /></Row></>, full: <StatusPanel s={s} set={set} onShow={showStatus} /> },
    { key: "guardian", title: "Guardian", icon: "🛡", short: <Suspense fallback={null}><GuardianShort /></Suspense>, full: <Suspense fallback={null}><GuardianFull /></Suspense> },
    { key: "behavior", title: "Behavior", icon: "✦", short: <><Row label="Reacts by itself"><Toggle on={s.reactions} onChange={(v) => set("reactions", v)} label="Reacts by itself" /></Row><Row label="Liveliness" sub="Calm ↔ lively"><input type="range" min={0} max={1} step={0.05} value={s.liveliness} onChange={(e) => set("liveliness", Number(e.target.value))} aria-label="Liveliness" /></Row><Row label="What it learned" sub={learnedLine(s.likes)}><span /></Row></>, full: <Behavior s={s} set={set} /> },
    { key: "animation", title: "Animation", icon: "▶", short: <Animation s={s} set={set} />, full: <Animation s={s} set={set} all /> },
    { key: "moods", title: "Moods", icon: "☺", short: <MoodsShort onTune={() => openCard("tune")} />, full: <MoodsFull /> },
    { key: "answers", title: "Answers and names", icon: "✎", short: <><Row label="Answers"><Sel label="Answer length" value={s.replyLen} onChange={(v) => set("replyLen", v)} options={[["short", "Short"], ["normal", "Normal"], ["long", "Long"]]} /></Row><Row label="Its name"><input className="input cp-in p2-sel" value={s.name} onChange={(e) => set("name", e.target.value.slice(0, 24))} aria-label="Its name" placeholder={name} /></Row><Row label="It calls you"><input className="input cp-in p2-sel" value={s.userName} onChange={(e) => set("userName", e.target.value.slice(0, 30))} aria-label="It calls you" placeholder="Your name" /></Row></>, full: <Commands s={s} set={set} /> },
    { key: "updates", title: "Modes and updates", icon: "⟳", short: <><Row label="Confirms with"><Sel label="Confirms commands with" value={s.confirm} onChange={(v) => set("confirm", v)} options={[["short", "Word + animation"], ["sentence", "Full sentence"], ["animation", "Animation only"], ["sound", "Sound only"]]} /></Row><Row label="After an update"><Sel label="After an Omnex update" value={s.whatsNew} onChange={(v) => set("whatsNew", v)} options={[["ask", "Ask first"], ["auto", "Start the tour"], ["never", "Never"]]} /></Row><Row label="Mode" sub={s.mode ? `${s.mode} mode` : "Say “focus mode”…"}>{s.mode ? <button className="btn btn-sm" onClick={() => set("mode", "")}>End</button> : <span />}</Row></>, full: <Commands s={s} set={set} /> },
    { key: "hands", title: "Hands and games", icon: "✋", short: <Suspense fallback={null}><HandsShort /></Suspense>, full: <Suspense fallback={null}><HandsFull /></Suspense> },
    { key: "games", title: "Games", icon: "🎮", short: <GamesShort onMore={() => openCard("games")} />, full: <GamesPanel /> },
    { key: "lessons", title: "Lessons", icon: "✎", short: <Suspense fallback={null}><LessonsShort onMore={() => openCard("lessons")} /></Suspense>, full: <Suspense fallback={null}><LessonsFull s={s} set={set} /></Suspense> },
    { key: "memory", title: "Memory of you", icon: "◷", short: <Suspense fallback={null}><MemoryShort s={s} set={set} /></Suspense>, full: <Suspense fallback={null}><MemoryFull s={s} set={set} /></Suspense> },
    { key: "mind", title: "Argus mind", icon: "✧", short: <Suspense fallback={null}><MindShort onMore={() => openCard("mind")} /></Suspense>, full: <Suspense fallback={null}><MindFull /></Suspense> },
    { key: "phone", title: "Phone", icon: "📱", short: <PhoneShort s={s} set={set} />, full: <PhoneFull s={s} set={set} /> },
    { key: "lyrics", title: "Lyrics and captions", icon: "♪", short: <><Row label="When"><Sel label="Lyrics and captions" value={s.lyricsWhen} onChange={(v) => set("lyricsWhen", v)} options={[["off", "Off"], ["ask", "When I ask"], ["music", "Auto for music"], ["all", "Auto, music + videos"]]} /></Row><Row label="Display"><Sel label="Display" value={s.lyricsStyle} onChange={(v) => set("lyricsStyle", v)} options={[["karaoke", "Karaoke line"], ["scroll", "Scrolling captions"]]} /></Row><Row label="Text size" sub={`${s.lyricsSize}%`}><input type="range" className="p2-range" min={100} max={250} step={10} value={s.lyricsSize} onChange={(e) => set("lyricsSize", Number(e.target.value))} aria-label="Lyrics box size" /></Row><Row label="Sing along"><Toggle on={s.lyricsSing} onChange={(v) => set("lyricsSing", v)} label="Sing along" /></Row></>, full: <LyricsPanel s={s} set={set} /> },
    { key: "tune", title: "Tune everything", icon: "⚙", short: <Suspense fallback={null}><TuneShort onOpen={() => openCard("tune")} /></Suspense>, full: null },
  ];
}

export function HomeP2(props: { s: CompanionSettings; set: SetFn; chip: string; setChip: (c: string) => void; showStatus: () => void; adv?: boolean }) {
  const { s, set } = props;
  const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const list = cards(s, set, props.showStatus, setOpen);
  // "Show my game scores" and the right-click Games ring open the Games card.
  useEffect(() => {
    const show = () => setOpen("games");
    window.addEventListener(GAMES_PANEL, show);
    return () => window.removeEventListener(GAMES_PANEL, show);
  }, []);
  const card = list.find((c) => c.key === open);
  const name = s.name || charName(s.character);
  const adv = !!props.adv;
  return (
    <div className="p2">
      {/* Pill Tabs (Clean Slate A): the Live stage and protocols, then Calling it, How Argus acts and HUD / Tune. */}
      <StageTop
        s={s}
        set={set}
        adv={adv}
        openCard={setOpen}
        tune={<Suspense fallback={null}><TuneShort onOpen={() => setOpen("tune")} /></Suspense>}
        bubble={<Bubble s={s} set={set} />}
        stage={
          <>
            {isHolo(s.character) ? <HoloPreview size={s.holoSize} onSize={(n) => set("holoSize", n)} /> : <StagePreview s={s} chip={props.chip} onChip={props.setChip} onSize={(n) => set("size", n)} onWhy={(v) => set("showWhy", v)} />}
            <AskLine character={s.character} name={s.name} />
          </>
        }
      />
      <h2 className="agx-more">More settings</h2>
      <div className="p2-cards">
        <RightNow s={s} name={name} onStatus={props.showStatus} />
        {list.filter((c) => !TOP.has(c.key) && !(adv && c.key === "tune") && !(!adv && !isHolo(s.character) && c.key === "bubble")).map((c) => <P2Card key={c.key} title={c.title} icon={c.icon} onAll={() => setOpen(c.key)}>{c.short}</P2Card>)}
      </div>
      <p className="p2-foot muted small">Drag {name} on the stage to try a spot. The Camera page has every camera setting; <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "camera" }))}>open it</button>.</p>
      {card && (card.key === "tune" ? <Suspense fallback={null}><TunePanel onClose={close} /></Suspense> : <Drawer title={card.title} onClose={close}>{card.full}</Drawer>)}
    </div>
  );
}
