// Companion page, Look 1 "Live Stage" (owner's pick, docs/companion-concepts/p1a.png): header with the name line,
// "Companion on" and "Test it"; tabs Home · Lessons · Knowledge · Skills · Memory. Home holds the live preview and
// every companion setting. Lessons, Knowledge, Skills and Memory arrive in Parts 2 and 3 of this update.
import { lazy, Suspense, useState } from "react";
import { CHARACTERS, CHARACTER_IDS } from "../lib/companion/characters";
import { Behavior, Check, Commands, HowToCall, Options, Panel, Row, Seg, Toggle, WhenShows, WhereLives } from "../components/companion/HomeParts";
import { CharTile, StagePreview } from "../components/companion/StagePreview";
import { StatusPanel } from "../components/companion/StatusPanel";
import { PlayPanel } from "../components/companion/PlayPanel";
import { LyricsPanel } from "../components/companion/LyricsPanel";
import { CameraSection } from "../components/companion/CameraSection";
import { TALK_STEPS } from "../lib/companion/talk";
import { useCompanion } from "../components/companion/useCompanion";
import { AskLine, useChatTab } from "../components/companion/chat/AskLine";

// Part 1d: the Chat tab is the companion's own chat page, loaded when it opens.
const ChatTab = lazy(() => import("./CompanionChatPage").then((m) => ({ default: m.CompanionChatPage })));
import "../companion.css";

const TABS = ["Home", "Lessons", "Knowledge", "Skills", "Memory"] as const;
type Tab = (typeof TABS)[number];
const ROAM_LINE = { wander: "wanders the screen", edges: "sits on window edges", follow: "follows your mouse", stay: "stays put" };

const SOON: Record<Exclude<Tab, "Home">, { title: string; items: string[] }> = {
  Lessons: { title: "Narrated “show me” lessons", items: ["Ask “show me how a heart pumps” and get a narrated, animated lesson in a floating window", "Animated diagrams, 3D models, slides and live simulations", "Play, pause, back, next, speed: by button or by voice", "A lesson library with instant replay, export as video or a web page"] },
  Knowledge: { title: "Offline knowledge first", items: ["Answers check your downloaded wikis, your files and learned pages before the AI", "A small source line under every lesson", "Optional downloads: Wikipedia, top articles, science and how-to wikis", "A full-text and meaning index of your wikis (a setting)"] },
  Skills: { title: "Companion skills", items: ["Control the PC, browse and research, write and code, run Omnex", "Asks first only for risky things", "Point at or click on the screen (a setting)", "Joins the Self-improve autopilot"] },
  Memory: { title: "Shared memory", items: ["Uses Omnex's shared memory, so it remembers what you told any AI", "See and edit what it learned about you", "A bigger local brain slot (Qwen4-35B-A3B) for lessons and hard questions"] },
};

export function CompanionPage() {
  const { s, set, setOn, test } = useCompanion();
  const [tab, setTab] = useState<Tab>("Home");
  const [chip, setChip] = useState("auto");
  const [chat, setChat] = useChatTab();
  const ch = CHARACTERS[s.character];
  const name = s.name || ch.name;
  const sub = `${name} · ${ROAM_LINE[s.roam]}${s.mode ? ` · ${s.mode} mode` : ""} · listening for “Hey Omnex” or “Hey ${s.name || ch.wakeNames[0]}” · local only · Windows + Mac`;
  // Part 1c: "Show status" pops the status card next to the companion and says the short summary.
  const showStatus = async () => {
    if (!s.on) await setOn(true);
    window.setTimeout(() => void import("../lib/companion/ops1c").then(async (m) => m.say((await m.run1c("status", "card")).say)), s.on ? 0 : 2500);
  };
  const whatsNew = async () => {
    if (!s.on) await setOn(true);
    window.setTimeout(() => void import("../lib/companion/tourRun").then(async (m) => m.offer(true)), s.on ? 0 : 2500);
  };
  // Owner, 2026-12-26: one button for when it's stuck or not doing what you want (straight, awake, visible, forgiven,
  // back on the main screen). Turns it on first if it's off.
  const reset = async () => {
    if (!s.on) await setOn(true);
    window.setTimeout(() => void Promise.all([import("@tauri-apps/api/event"), import("../lib/companion/events")]).then(([ev, m]) => ev.emit(m.TELL_EVENT, { op: "reset" })), s.on ? 0 : 2500);
  };
  return (
    <div className="cp-page">
      <header className="cp-head">
        <div className="grow">
          <h1>Companion</h1>
          <p className="cp-sub">{sub}</p>
        </div>
        <label className="cp-onbtn">
          <Toggle on={s.on} onChange={(v) => void setOn(v)} label="Companion on" /> Companion on
        </label>
        <button className="btn" onClick={() => void reset()} title="Stuck, hiding, asleep, sideways or not doing what you want? This puts it back to normal on your main screen.">↺ Reset</button>
        <button className="btn" onClick={() => void whatsNew()} title="The companion shows you what's new in this version">What's new</button>
        <button className="btn btn-primary" onClick={() => void test()}>▶ Test it</button>
      </header>
      <nav className="cp-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={!chat && tab === t} className={!chat && tab === t ? "on" : ""} onClick={() => (setTab(t), setChat(false))}>
            {t}
          </button>
        ))}
        {/* Part 1d: the companion's own chat page. */}
        <button role="tab" aria-selected={chat} className={chat ? "on" : ""} onClick={() => setChat(true)}>
          Chat
        </button>
      </nav>
      {chat ? (
        <Suspense fallback={null}>
          <ChatTab />
        </Suspense>
      ) : tab === "Home" ? (
        <div className="cp-grid">
          <div className="cp-colw">
            <Panel title="Live preview" right="drag it anywhere">
              <StagePreview s={s} chip={chip} onChip={setChip} onSize={(n) => void set("size", n)} onWhy={(v) => void set("showWhy", v)} />
              <AskLine character={s.character} name={s.name} />
            </Panel>
            <Panel title="Character">
              <div className="cp-picks">
                {CHARACTER_IDS.map((id) => (
                  <CharTile key={id} id={id} name={CHARACTERS[id].name} on={s.character === id} onPick={() => void set("character", id)} />
                ))}
                <p className="muted small cp-onechar">CRT Bot walks, waves, dances, and has 63 extra moves, 33 of them for the camera. More characters may come later.</p>
              </div>
            </Panel>
            <Panel title="Personality">
              <Seg label="Personality" value={s.personality} onChange={(v) => void set("personality", v)} options={[["buddy", "Friendly buddy"], ["calm", "Calm assistant"], ["playful", "Playful"], ["custom", "Custom"]]} />
              {s.personality === "custom" && <textarea className="input cp-txt" value={s.customText} onChange={(e) => void set("customText", e.target.value)} placeholder="Describe how it should talk…" aria-label="Custom personality" />}
            </Panel>
          </div>
          <div className="cp-colw">
            <Panel title="Where it lives"><WhereLives s={s} set={set} /></Panel>
            <Panel title="When it shows"><WhenShows s={s} set={set} /></Panel>
            <Panel title="How to call it"><HowToCall s={s} set={set} /></Panel>
            <Panel title="Commands"><Commands s={s} set={set} /></Panel>
            <Panel title="Behavior"><Behavior s={s} set={set} /></Panel>
            <Panel title="Status" right="AI usage and jobs"><StatusPanel s={s} set={set} onShow={() => void showStatus()} /></Panel>
            <Panel title="Play" right="right-click it for its menu"><PlayPanel s={s} set={set} /></Panel>
          </div>
          <div className="cp-colw">
            <Panel title="Speech bubble" right={<Seg label="Hide the bubble after" value={s.bubbleSecs} onChange={(v) => void set("bubbleSecs", v)} options={[[5, "5 s"], [10, "10 s"], [0, "Stay"]]} />}>
              <div className="cp-col">
                <Check on={s.bubbleSaid} label="Show what I said" onChange={(v) => void set("bubbleSaid", v)} />
                <Check on={s.bubbleAnswer} label="Show its answer" onChange={(v) => void set("bubbleAnswer", v)} />
                <Check on={s.bubbleThinking} label="Show “thinking…” dots" onChange={(v) => void set("bubbleThinking", v)} />
                <Check on={s.bubbleCaptions} label="Show lesson captions" onChange={(v) => void set("bubbleCaptions", v)} />
              </div>
            </Panel>
            <Panel title="Lyrics and captions" right="in his bubble"><LyricsPanel s={s} set={set} /></Panel>
            <Panel title="Screen vision">
              <Options label="Screen vision" value={s.vision} onChange={(v) => void set("vision", v)} options={[["off", "Off"], ["ask", "Ask each time"], ["look", "When I say “look”"], ["always", "Always allowed"]]} />
            </Panel>
            <CameraSection />
            <Panel title="Voice and brain">
              <Row label="How much it talks" sub={TALK_STEPS[s.talk]?.hint}>
                <span className="cp-talk">
                  <input type="range" min={0} max={3} step={1} value={s.talk} list="cp-talk-steps" onChange={(e) => void set("talk", Number(e.target.value))} aria-label="How much it talks" aria-valuetext={TALK_STEPS[s.talk]?.label} />
                  <span className="cp-talk-labels" aria-hidden>{TALK_STEPS.map((t, i) => <b key={t.label} className={i === s.talk ? "on" : ""}>{t.label}</b>)}</span>
                </span>
              </Row>
              <Row label="Voice" sub="Empty = the Voice page's voice"><input className="input cp-in" value={s.voice} onChange={(e) => void set("voice", e.target.value)} aria-label="Voice" placeholder="Omnex voice" /></Row>
              <Row label="Speak as it writes"><Toggle on={s.speakAsWrites} onChange={(v) => void set("speakAsWrites", v)} label="Speak as it writes" /></Row>
              <Row label="Speed" sub={`${s.speed.toFixed(1)}×`}><input type="range" min={0.5} max={2} step={0.1} value={s.speed} onChange={(e) => void set("speed", Number(e.target.value))} aria-label="Speed" /></Row>
              <Row label="Brain"><Seg label="Brain" value={s.brain} onChange={(v) => void set("brain", v)} options={[["auto", "Auto by task"], ["faster", "Faster"], ["smarter", "Smarter"]]} /></Row>
            </Panel>
            <Panel title="Animation">
              <Row label="Smoothness"><Seg label="Frame rate" value={s.fps} onChange={(v) => void set("fps", v)} options={[[12, "Classic 12 fps"], [24, "Smooth 24 fps"]]} /></Row>
              <Row label="Sleep after" sub="Idle minutes">
                <select className="input cp-in" value={s.sleepAfter} onChange={(e) => void set("sleepAfter", Number(e.target.value))} aria-label="Sleep after">
                  {[0, 2, 5, 10, 20, 30, 60].map((m) => <option key={m} value={m}>{m ? `${m} min` : "Never"}</option>)}
                </select>
              </Row>
              <Row label="Sounds"><Toggle on={s.soundsOn} onChange={(v) => void set("soundsOn", v)} label="Sounds" /></Row>
              <Row label="Volume" sub={`${Math.round(s.volume * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => void set("volume", Number(e.target.value))} aria-label="Volume" disabled={!s.soundsOn} /></Row>
            </Panel>
          </div>
        </div>
      ) : (
        <div className="cp-soon">
          <Panel title={`${tab} · coming in this update`}>
            <h3>{SOON[tab].title}</h3>
            <ul>{SOON[tab].items.map((i) => <li key={i}>{i}</li>)}</ul>
            <p className="muted small">Part 1 (the companion on your desktop and this Home tab) is here now; this tab arrives with Parts 2 and 3.</p>
          </Panel>
        </div>
      )}
    </div>
  );
}
