// Companion page P2: "Argus: awareness" (owner's answers 5, 8, 13 and 14, 2026-12-27; spec 2026-12-27-jarvis-next.md).
// Each live-awareness item on its own switch (calendar, inbox, PC and network, new devices, weather, news on followed
// topics), gentle screen watching, show and act, and the private day log: on or paused, each day's time with what it
// held, and deleting a day or everything. Loaded only when the Companion page shows (lazy).
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { AWARE_CHANGED, AWARE_DEFAULTS, awareKey, DAYLOG_KEY, decodeAware, daylogOn, encodeAware, type AwareSettings } from "../../lib/argus/aware/settings";
import { span, type Summary, type Total } from "../../lib/argus/aware/dayLog";
import { Check, Row, Toggle } from "../companion/HomeParts";

const SAY = ["What did I work on Tuesday?", "When did I last play Valorant?", "How long did I game this week?", "Pause my day log", "What's this? (holding something up)", "Take a look (after a problem on screen)"];
const ITEMS: [keyof AwareSettings, string][] = [
  ["calendar", "Calendar and deadlines"],
  ["mail", "Important email and messages"],
  ["pc", "Internet and drive health"],
  ["devices", "New devices on my network"],
  ["weather", "Storms and severe weather"],
  ["news", "News on topics I follow"],
];

function useAware() {
  const [s, setS] = useState<AwareSettings>(AWARE_DEFAULTS);
  const [log, setLog] = useState(true);
  useEffect(() => void api.settingsAll().then((raw) => (setS(decodeAware(raw)), setLog(daylogOn(raw)))).catch(() => {}), []);
  const set = useCallback(<K extends keyof AwareSettings>(k: K, v: AwareSettings[K]) => {
    setS((p) => ({ ...p, [k]: v }));
    void api.settingsSet(awareKey(k), encodeAware(v)).then(() => window.dispatchEvent(new CustomEvent(AWARE_CHANGED))).catch(() => {});
  }, []);
  const setLogOn = useCallback((on: boolean) => {
    setLog(on);
    void api.settingsSet(DAYLOG_KEY, on ? "1" : "0").catch(() => {});
  }, []);
  return { s, set, log, setLogOn };
}

export function AwareShort() {
  const { s, set, log, setLogOn } = useAware();
  const on = ITEMS.filter(([k]) => s[k]).length;
  return (
    <>
      <Row label="Live awareness" sub={`${on} of ${ITEMS.length} on · follows how often Argus speaks up`}><span /></Row>
      <Row label="Screen watching" sub="Errors, crashes, finished builds"><Toggle on={s.screen} onChange={(v) => set("screen", v)} label="Screen watching" /></Row>
      <Row label="Show and act" sub="“What's this?” suggests what to do"><Toggle on={s.showAct} onChange={(v) => set("showAct", v)} label="Show and act" /></Row>
      <Row label="Day log" sub="This PC only, never synced"><Toggle on={log} onChange={setLogOn} label="Day log" /></Row>
    </>
  );
}

function DayLog(props: { on: boolean; setOn: (v: boolean) => void }) {
  const [days, setDays] = useState<Total[] | null>(null);
  const [status, setStatus] = useState<{ days: number; bytes: number; now: string } | null>(null);
  const [open, setOpen] = useState<{ day: string; sum: Summary } | null>(null);
  const load = useCallback(() => {
    void invoke<Total[]>("argus_daylog_days").then(setDays).catch(() => setDays([]));
    void invoke<{ days: number; bytes: number; now: string }>("argus_daylog_status").then(setStatus).catch(() => {});
  }, []);
  useEffect(load, [load]);
  const show = (day: string) => void invoke<Summary>("argus_daylog_summary", { from: day, to: day }).then((sum) => setOpen({ day, sum })).catch(() => {});
  const del = (day: string) => void invoke("argus_daylog_delete_day", { day }).then(() => (setOpen(null), load())).catch(() => {});
  const clear = async () => {
    if (!(await askYes("Delete your whole day log? This can't be undone."))) return;
    void invoke("argus_daylog_clear").then(() => (setOpen(null), load())).catch(() => {});
  };
  const kb = status ? Math.max(1, Math.round(status.bytes / 1024)) : 0;
  return (
    <>
      <Row label="Day log" sub="Apps in front, projects (the folder in your editor's title), games and how long; no titles, keys or pictures"><Toggle on={props.on} onChange={props.setOn} label="Day log" /></Row>
      <p className="muted small">Kept on this PC only, in its own file ({kb} KB), never synced. {status?.now ? `Logging now: ${status.now}.` : props.on ? "Nothing in front right now." : "Paused."}</p>
      {days && days.length === 0 && <p className="muted small">Nothing logged yet.</p>}
      {days && days.length > 0 && (
        <ul className="cp-list" aria-label="Days in the log">
          {days.slice(0, 21).map((d) => (
            <li key={d.name}>
              <span className="grow">{d.name} <small className="muted">· {span(d.secs)}</small></span>
              <button className="btn btn-sm" onClick={() => show(d.name)}>Show</button> <button className="btn btn-sm" onClick={() => del(d.name)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="cp-box" aria-label={`Day log for ${open.day}`}>
          <strong>{open.day}</strong> <small className="muted">· {span(open.sum.totalSecs)} on the PC</small>
          {([["Projects", open.sum.projects], ["Programs", open.sum.apps], ["Games", open.sum.games]] as [string, Total[]][]).map(([t, list]) => list.length > 0 && (
            <p key={t} className="small"><b>{t}:</b> {list.slice(0, 6).map((x) => `${x.name} (${span(x.secs)})`).join(", ")}</p>
          ))}
        </div>
      )}
      {days && days.length > 0 && <button className="btn btn-sm" onClick={() => void clear()}>Delete everything</button>}
    </>
  );
}

export function AwareFull() {
  const { s, set, log, setLogOn } = useAware();
  const [topics, setTopics] = useState(s.topics);
  useEffect(() => setTopics(s.topics), [s.topics]);
  const [msg, setMsg] = useState("");
  const forget = () => void invoke("argus_aware_forget_devices").then(() => setMsg("Done: the next look learns your network again.")).catch((e) => setMsg(String(e?.message ?? e)));
  return (
    <>
      <h4>Live awareness</h4>
      <p className="muted small">Argus shows each as a card and speaks only when “How often Argus speaks up” allows it; quiet hours keep him silent. He only tells you: he never fixes, sends or changes anything by himself.</p>
      {ITEMS.map(([k, label]) => <Check key={k} on={s[k] as boolean} label={label} onChange={(v) => set(k, v as never)} />)}
      <Row label="Topics I follow" sub="Comma separated; empty = no news alerts">
        <input className="input cp-in p2-sel" value={topics} onChange={(e) => setTopics(e.target.value)} onBlur={() => set("topics", topics.trim())} aria-label="Topics I follow" placeholder="SpaceX, Nintendo" />
      </Row>
      <p className="muted small">Temperatures and low disk space come from the Guardian card. New devices are noticed from this PC's own network list; nothing is scanned. <button className="link-btn" onClick={forget}>Forget the devices I know</button></p>
      {msg && <p className="muted small" role="status">{msg}</p>}
      <h4>Screen watching</h4>
      <Row label="Notice problems on screen" sub="Window titles, a terminal's text, build tools ending and Windows' crash records; no pictures until you say “take a look”"><Toggle on={s.screen} onChange={(v) => set("screen", v)} label="Screen watching" /></Row>
      <h4>Show and act</h4>
      <Row label="Suggest what to do" sub="A game case: start it. A book: add it to your reading list. A part: search for it. Only after your yes."><Toggle on={s.showAct} onChange={(v) => set("showAct", v)} label="Show and act" /></Row>
      <h4>Day log</h4>
      <DayLog on={log} setOn={setLogOn} />
      <h4>Try saying</h4>
      <ul className="muted small">{SAY.map((t) => <li key={t}>“{t}”</li>)}</ul>
    </>
  );
}
