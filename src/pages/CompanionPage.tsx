// Companion page (redesign 2026-12: P2 "Stage hero + cards", components/companion/p2/HomeP2.tsx), from Look 1 "Live Stage" (owner's pick, docs/companion-concepts/p1a.png): header with the name line,
// "Companion on" and "Test it"; tabs Home · Lessons · Knowledge · Skills · Memory. Home holds the live preview and
// every companion setting. Lessons and Memory show the same full views as their Home cards (P2Lessons, P2Memory);
// Knowledge and Skills arrive later.
import { lazy, Suspense, useState } from "react";
import { charName, charWakeNames } from "../lib/companion/characters";
import { isHolo } from "../lib/companion/holo/id";
import { Panel, Toggle } from "../components/companion/HomeParts";
import { HomeP2 } from "../components/companion/p2/HomeP2";
import { useCompanion } from "../components/companion/useCompanion";
import { useChatTab } from "../components/companion/chat/AskLine";
import { TitleSlot, useAdvanced } from "../components/companion/TitleSlot";
import { LineIco } from "../components/argus/LineIco";
import { VOICE_LISTEN } from "../lib/voice/events";

// Part 1d: the Chat tab is the companion's own chat page, loaded when it opens.
const ChatTab = lazy(() => import("./CompanionChatPage").then((m) => ({ default: m.CompanionChatPage })));
// Memory of you and Lessons (owner's 7th and 10th answers): the same full views as their Home cards.
const MemoryTab = lazy(() => import("../components/companion/p2/P2Memory").then((m) => ({ default: m.MemoryFull })));
const LessonsTab = lazy(() => import("../components/companion/p2/P2Lessons").then((m) => ({ default: m.LessonsFull })));
import "../companion.css";
import "../pills-arguscam.css";

const TABS = ["Home", "Lessons", "Knowledge", "Skills", "Memory"] as const;
type Tab = (typeof TABS)[number];
const ROAM_LINE = { wander: "wanders the screen", edges: "sits on window edges", follow: "follows your mouse", stay: "stays put" };

const SOON: Record<"Knowledge" | "Skills", { title: string; items: string[] }> = {
  Knowledge: { title: "Offline knowledge first", items: ["Answers check your downloaded wikis, your files and learned pages before the AI", "A small source line under every lesson", "Optional downloads: Wikipedia, top articles, science and how-to wikis", "A full-text and meaning index of your wikis (a setting)"] },
  Skills: { title: "Companion skills", items: ["Control the PC, browse and research, write and code, run Omnex", "Asks first only for risky things", "Point at or click on the screen (a setting)", "Joins the Self-improve autopilot"] },
};

export function CompanionPage() {
  const { s, set, setOn, test } = useCompanion();
  const [tab, setTab] = useState<Tab>("Home");
  const [chip, setChip] = useState("auto");
  const [chat, setChat] = useChatTab();
  const adv = useAdvanced();
  const name = s.name || charName(s.character);
  const where = isHolo(s.character) ? "floats where you put it" : ROAM_LINE[s.roam];
  const sub = `${name} · ${where}${s.mode ? ` · ${s.mode} mode` : ""} · listening for “Hey Omnex” or “Hey ${s.name || charWakeNames(s.character)[0]}” · local only · Windows + Mac`;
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
    <div className="cp-page p2-page">
      <header className="cp-head">
        <div className="grow">
          <h1>Companion</h1>
          <p className="cp-sub">{sub}</p>
        </div>
        {/* Pill Tabs: these buttons sit on the Argus hub's title row (Simple: on, Reset, Talk; Advanced adds more). */}
        <TitleSlot>
          <label className="cp-onbtn">
            <Toggle on={s.on} onChange={(v) => void setOn(v)} label="Companion on" /> Companion on
          </label>
          <button className="btn" onClick={() => void reset()} title="Stuck, hiding, asleep, sideways or not doing what you want? This puts it back to normal on your main screen.">↺ Reset</button>
          {adv && <button className="btn" onClick={() => void whatsNew()} title="The companion shows you what's new in this version">What's new</button>}
          {adv && <button className="btn" onClick={() => void test()} title="Shows the companion and makes it wave">▶ Test it</button>}
          <button className="btn btn-primary" onClick={() => window.dispatchEvent(new Event(VOICE_LISTEN))} title="Listens for one command now, like the wake word">
            <LineIco n="mic" s={15} /> Talk to {name}
          </button>
        </TitleSlot>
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
        // Redesign 2026-12, P2 "Stage hero + cards": the stage and Right now on top, the settings as even cards.
        <HomeP2 s={s} set={set} chip={chip} setChip={setChip} showStatus={() => void showStatus()} adv={adv} />
      ) : tab === "Memory" || tab === "Lessons" ? (
        <div className="cp-soon">
          <Panel title={tab === "Memory" ? "Memory of you" : "Lessons"}>
            <Suspense fallback={null}>{tab === "Memory" ? <MemoryTab s={s} set={set} /> : <LessonsTab s={s} set={set} />}</Suspense>
          </Panel>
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
