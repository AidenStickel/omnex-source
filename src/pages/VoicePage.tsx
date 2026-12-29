// Voice, Launcher look (owner's pick: Concept 3 "Launcher", docs/Omnex_Voice_Page_5_Concepts.pdf).
// Everything voice in one search-first column: the command box (runs through the voice controller, like
// the voice panel's typed box), live service chips, ten tiles that each slide a sheet up (Back or Esc),
// the last command and what is waiting for your OK. Logic: src/lib/voicePage.ts; data: useVoiceData.ts;
// parts still being built elsewhere: components/voicepage/adapters.tsx. Voice Studio stays its own page.
import { lazy, Suspense, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { LauncherSheet, LauncherTile } from "../components/launcher/Launcher";
import { CalibrateButton } from "../components/calibrate/CalibrateButton";
import { voiceController } from "../components/VoiceControl";
import { answerOmnexMade, answerSuggestion, setOmnexOn } from "../components/voicepage/adapters";
import { CommandsBody } from "../components/voicepage/CommandsSheet";
import { BoxResults, CommandBox, LastCommand, ServiceChips, VoiceHeader, WaitingList, type WaitItem } from "../components/voicepage/HomeParts";
import { ActivitySheet, MemorySheet, TestSheet } from "../components/voicepage/InfoSheets";
import { CreateSheet, ListeningSheet, SettingsSheet, VoicesSheet } from "../components/voicepage/SetupSheets";
import { useVoiceData } from "../components/voicepage/useVoiceData";
import type { VoiceUi } from "../lib/voice/controller";
import type { LearnedCommand } from "../lib/voice/learned";
import { VOICE_LISTEN, VOICE_PAGE_SHEET_KEY } from "../lib/voice/events";
import { VOICE_UPDATE_COMMANDS } from "../lib/voice/learned";
import { mainVoiceLabel, VOICE_LIBRARY_OPEN, VOICE_LIBRARY_OPEN_KEY } from "../lib/voice/library";
import {
  askFirstActions, filterRows, headerLine, listeningLine, NO_ROW_FILTER, plural, searchSections, serviceChips, sheetTitle, VP_HOME, VP_TILES, vpView,
  type CommandRow, type RowFilter, type SheetId,
} from "../lib/voicePage";
import { MODEL_SLOTS_OPEN } from "../lib/modelSlotsApi";
import "../launcher.css";
import "../voicePage.css";
import "../pills-arguscam.css";

/** What the page needs from the voice controller (the real one by default; tests pass a stand-in). */
export interface PageController {
  ui: VoiceUi;
  subscribe: (l: (u: VoiceUi) => void) => () => void;
  handleTyped: (text: string) => Promise<void>;
  confirm: () => Promise<void>;
  cancelPending: (msg?: string) => Promise<void>;
  undoEntry?: (id: number) => Promise<void>;
}

const SHEETS = new Set<string>(VP_TILES.map((t) => t.id));
/** The Models sheet (model slots): loaded when opened. */
const ModelSlots = lazy(() => import("../components/voice/ModelSlots"));
/** The model pickers on the home (Thinking, Hearing, Speaking) and the Mic & switches sheet. */
const ModelPickers = lazy(() => import("../components/voice/ModelQuickSwitch").then((m) => ({ default: m.ModelPickers })));
const SwitchesSheet = lazy(() => import("../components/voicepage/SwitchesSheet").then((m) => ({ default: m.SwitchesSheet })));
/** Voice extras: Analytics and Health (loaded when opened). */
const AnalyticsSheet = lazy(() => import("../components/voicepage/extras/AnalyticsSheet").then((m) => ({ default: m.AnalyticsSheet })));
const HealthSheet = lazy(() => import("../components/voicepage/extras/HealthSheet").then((m) => ({ default: m.HealthSheet })));

export function VoicePage(props: { controller?: PageController }) {
  const ctl = useMemo<PageController>(() => props.controller ?? voiceController(), [props.controller]);
  const [ui, setUi] = useState<VoiceUi>(ctl.ui);
  useEffect(() => ctl.subscribe(setUi), [ctl]);
  const data = useVoiceData();
  const [view, dispatch] = useReducer(vpView, VP_HOME);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<RowFilter>(NO_ROW_FILTER);
  const [editing, setEditing] = useState<LearnedCommand | "new" | null>(null);
  const boxRef = useRef<HTMLInputElement>(null);
  const sheetSearchRef = useRef<HTMLInputElement>(null);
  const open = (sheet: SheetId) => dispatch({ t: "open", sheet });

  // Opened from elsewhere: "open the voice library", the mic with voice control off.
  useEffect(() => {
    const want = sessionStorage.getItem(VOICE_PAGE_SHEET_KEY);
    sessionStorage.removeItem(VOICE_PAGE_SHEET_KEY);
    if (want && SHEETS.has(want)) open(want as SheetId);
    else if (sessionStorage.getItem(VOICE_LIBRARY_OPEN_KEY)) open("voices");
    const lib = () => open("voices");
    const models = () => open("models");
    window.addEventListener(VOICE_LIBRARY_OPEN, lib);
    window.addEventListener(MODEL_SLOTS_OPEN, models);
    return () => {
      window.removeEventListener(VOICE_LIBRARY_OPEN, lib);
      window.removeEventListener(MODEL_SLOTS_OPEN, models);
    };
  }, []);

  // Ctrl+F: the command box (or the sheet's search). Esc closes the sheet (a dialog over it closes first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        (view.sheet ? sheetSearchRef : boxRef).current?.focus();
      } else if (e.key === "Escape" && view.sheet && !document.querySelector(".modal-backdrop[aria-modal=true]")) dispatch({ t: "esc" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view.sheet]);

  const run = (text: string) => {
    void ctl.handleTyped(text);
    setQ("");
  };
  const toggle = async (r: CommandRow, on: boolean) => {
    if (r.key.startsWith("l:")) data.setStore(await setOmnexOn(data.store, r.say, on));
  };
  /** OK or No for a suggestion: one Omnex made by itself ("l:") or one the scan found ("s:"). */
  const answer = async (r: CommandRow, ok: boolean) => {
    if (r.key.startsWith("l:")) {
      const next = await answerOmnexMade(data.store, r.say, ok);
      if (next) data.setStore(next);
      return;
    }
    const s = data.suggestions.find((x) => `s:${x.key}` === r.key);
    if (s) await answerSuggestion(s, ok).then(data.reload);
  };
  const edit = (r: CommandRow) => {
    const c = data.store.commands.find((x) => `l:${x.phrase}` === r.key);
    if (c) {
      setEditing(c);
      open("create");
    }
  };

  // ---------- what waits for your OK: the controller's question, then Omnex's suggestions ----------
  const waiting: WaitItem[] = [];
  if (ui.phase === "confirm") {
    waiting.push({ key: "confirm", say: ui.plan.join(", then ") || ui.reply || "Confirm?", why: ui.heard ? `You said “${ui.heard}”` : "", onOk: () => void ctl.confirm(), onNo: () => void ctl.cancelPending() });
  }
  for (const r of data.rows) if (r.kind === "suggested") waiting.push({ key: r.key, say: r.say, why: r.why ?? "", onOk: () => void answer(r, true), onNo: () => void answer(r, false) });

  // ---------- tiles ----------
  const p = data.prefs;
  const c = data.counts;
  const active = c.all - c.suggested;
  const speaking: Record<string, string> = { natural: "Kokoro", local: "This computer's voices", cloud: "Cloud voice", off: "Silent" };
  const sub: Record<SheetId, string> = {
    commands: `${plural(active, "command")}${waiting.length ? ` · ${waiting.length} waiting` : ""}`,
    create: "new command · scan",
    listening: !p ? "…" : !p.enabled ? "off" : `${p.hearing === "local" ? "on this PC" : "cloud"} · ${p.start === "wake" ? "wake word" : "hotkey"}`,
    voices: !p ? "…" : p.speaking === "server" ? mainVoiceLabel(p) : speaking[p.speaking] ?? p.speaking,
    switches: "microphone · speaker · on/off",
    models: "thinking · hearing · speaking",
    memory: plural(data.macros.length, "routine"),
    activity: `${ui.log.length} this session`,
    analytics: "first try · speed · history",
    health: "services · data",
    test: "2-minute test",
    settings: `${askFirstActions().length} ask first`,
  };

  // ---------- the sheet ----------
  const sheet = view.sheet;
  let body: ReactNode = null;
  let sheetSub = "";
  let tools: ReactNode = null;
  if (sheet === "commands") {
    sheetSub = [plural(active, "command"), `${c.builtin} built-in`, `${c.mine} yours`, `${c.omnex} by Omnex`, c.suggested ? `${c.suggested} suggested` : ""].filter(Boolean).join(" · ");
    tools = (
      <>
        <input ref={sheetSearchRef} type="search" className="input ins-sheet-search" aria-label="Search commands" placeholder="Search commands" value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} />
        <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent(VOICE_UPDATE_COMMANDS))}>⟳ Update voice commands</button>
        <button className="btn btn-primary" onClick={() => { setEditing("new"); open("create"); }}>＋ New command</button>
      </>
    );
    body = <CommandsBody rows={data.rows} filter={filter} onFilter={setFilter} onToggle={(r, on) => void toggle(r, on)} onAnswer={(r, ok) => void answer(r, ok)} onEdit={edit} />;
  } else if (sheet === "create") {
    sheetSub = "Your own commands, the scanner and commands Omnex makes";
    body = <CreateSheet store={data.store} macros={data.macros} editing={editing} onEdit={setEditing} onSaved={data.setStore} />;
  } else if (sheet === "listening") {
    sheetSub = listeningLine(p, ui.wakePaused);
    body = <ListeningSheet />;
  } else if (sheet === "switches") {
    sheetSub = "Which microphone and speaker, mic boost, and a switch for every voice feature";
    body = <Suspense fallback={<p className="muted small">Loading…</p>}><SwitchesSheet /></Suspense>;
  } else if (sheet === "voices") {
    sheetSub = `Main voice: ${sub.voices}`;
    body = <VoicesSheet />;
  } else if (sheet === "models") {
    sheetSub = "A model for each voice task, recommended for this PC";
    body = <Suspense fallback={<p className="muted small">Loading…</p>}><ModelSlots bare /></Suspense>;
  } else if (sheet === "memory") {
    sheetSub = "What voice control remembers";
    body = <MemorySheet macros={data.macros} />;
  } else if (sheet === "activity") {
    sheetSub = "What voice control did";
    body = <ActivitySheet ui={ui} onUndo={ctl.undoEntry ? (id) => void ctl.undoEntry?.(id) : undefined} />;
  } else if (sheet === "analytics") {
    sheetSub = "How voice control is doing, from what it logs on this PC";
    body = <Suspense fallback={<p className="muted small">Loading…</p>}><AnalyticsSheet /></Suspense>;
  } else if (sheet === "health") {
    sheetSub = "Services, the start-up check and voice data";
    body = <Suspense fallback={<p className="muted small">Loading…</p>}><HealthSheet /></Suspense>;
  } else if (sheet === "test") {
    sheetSub = "How well Omnex hears you";
    body = <TestSheet enabled={!!p?.enabled} />;
  } else if (sheet === "settings") {
    sheetSub = "Risky actions, privacy and devices";
    body = <SettingsSheet />;
  }

  const sections = searchSections(q);
  const matches = q.trim() ? filterRows(data.rows, { ...NO_ROW_FILTER, q }).slice(0, 5) : [];
  return (
    <div className={`page vp-page ins-launch ${sheet ? "sheet-open" : ""}`}>
      <div className="ins-scroll" aria-hidden={!!sheet}>
        <div className="ins-col vp-col">
          <VoiceHeader line={data.prefs ? headerLine(c) : "Loading voice control…"} listening={listeningLine(p, ui.wakePaused)} live={ui.phase === "wake" || ui.micOn} onMic={() => window.dispatchEvent(new Event(VOICE_LISTEN))} action={<CalibrateButton tool="voice" small />} />
          <div className="vp-box-wrap">
            <CommandBox value={q} onChange={setQ} onRun={run} inputRef={boxRef} />
            <BoxResults sections={sections} rows={matches} onSection={(s) => { setQ(""); open(s); }} onPick={(say) => { setQ(say); boxRef.current?.focus(); }} />
            <ServiceChips chips={serviceChips(data.services)} onSetup={() => window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "pcsetup" }))} />
          </div>
          <div className="ins-tiles vp-tiles">
            {VP_TILES.map((t) => (
              <LauncherTile key={t.id} icon={t.icon} title={t.title} sub={sub[t.id]} badge={t.id === "commands" && waiting.length ? String(waiting.length) : undefined} onOpen={() => open(t.id)} />
            ))}
          </div>
          <Suspense fallback={null}><ModelPickers /></Suspense>
          <LastCommand heard={ui.heard} reply={ui.reply} times={ui.times} onAgain={() => run(ui.heard)} />
          <WaitingList items={waiting} />
        </div>
      </div>
      {sheet && (
        <LauncherSheet id="vp-sheet-title" icon={VP_TILES.find((t) => t.id === sheet)?.icon} title={sheetTitle(sheet)} sub={sheetSub} onBack={() => dispatch({ t: "back" })} tools={tools}>
          <div className="ins-sheet-body">{body}</div>
        </LauncherSheet>
      )}
    </div>
  );
}
