// Argus awareness at run time (main window; started and stopped with Argus Talk, talkRt.ts, loaded lazily). Once a
// minute: the calendar (the feed is read every 10 minutes), every 10 minutes: email and messages, every 30 minutes:
// severe weather and news on followed topics (online only). Rust's watcher (src-tauri/src/argus/aware.rs) sends the
// screen, network and drive signals as `omnex://argus-aware`. Each item goes through rules.ts decide(): a popup card
// beside Argus, a spoken line only when the proactivity setting allows it, held for later while the owner is away,
// never twice. Argus reports only; he never fixes, sends or changes anything here.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../../api";
import { TELL_EVENT } from "../../companion/events";
import { quietNow } from "../../voice/v3/quiet";
import type { CardButton, CardRow } from "../talk/cardModel";
import type { Unprompted } from "../talk/gate";
import { ttlFor } from "../talk/cardModel";
import type { Panel } from "../talk/hud";
import { showPanel } from "../talk/panels";
import { parsePlace } from "../talk/settings";
import { AWAY_SECS } from "../talk/say";
import { gateLog, talk } from "../talk/state";
import { speakText } from "../talk/talkAnswer";
import type { CalEvent } from "../mind/calendar";
import { mind } from "../mind/state";
import { AWARE_CHANGED, AWARE_DEFAULTS, decodeAware, topicList, type AwareSettings } from "./settings";
import { addr, calendarDue, calendarItem, decide, newsItem, newsRoom, pcItem, Seen, severeUrl, severeWeather, topicHits, triage, triageItem, triageRows, weatherItem, type AwareItem, type PcSignal } from "./rules";
import { fromBuild, fromCrash, fromText, fromTitle, newLines, SAME_SIGNAL_MS, screenLine, screenPriority, screenRoom, type BuildEnd, type ScreenSignal } from "./screen";
import { awareLive } from "./state";

const EVENT = "omnex://argus-aware";
const SEEN_KEY = "omnex.argus.awareSeen";
const TICK_MS = 60_000;

let s: AwareSettings = AWARE_DEFAULTS;
let timer = 0;
let ticks = 0;
let stops: (() => void)[] = [];
const seen = new Seen(loadSeen());
const texts = new Map<string, string>();
let lastScreenAt = 0;
let cal: { at: number; events: CalEvent[] } = { at: 0, events: [] };
let place: { name: string; lat: number; lon: number; city: string } | null = null;

function loadSeen(): [string, number][] {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(SEEN_KEY) ?? "[]");
  } catch {
    return [];
  }
}
function saveSeen() {
  seen.prune(Date.now());
  try {
    globalThis.localStorage?.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    // no storage: remembered until Omnex closes
  }
}

const name = () => talk.s.callName || talk.userName;
const to = () => addr(talk.s.address, name());
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const alertsOn = () => talk.argus && talk.s.panels && talk.s.cardsAlerts;

/** Shows (and maybe says) one item. True when it was shown, said or kept for later. */
function deliver(it: AwareItem, more: { rows?: CardRow[]; buttons?: CardButton[] } = {}): boolean {
  if (!talk.argus) return false;
  const now = Date.now();
  seen.add(it.key, now);
  saveSeen();
  const u: Unprompted = { source: `aware-${it.source}`, priority: it.priority, kind: "alert" };
  const d = decide(u, { proactivity: talk.s.proactivity, now, quiet: quietNow(now), fullscreen: talk.fullscreen, away: talk.idle >= AWAY_SECS }, gateLog.last);
  if (d.hold) {
    gateLog.hold(it.text, u, now);
    return true;
  }
  if (d.card && alertsOn()) {
    const buttons = more.buttons ?? (it.open ? [{ label: "Open", action: `open:${it.open}` }] : undefined);
    const p: Panel = { id: `aware-${it.source}`, kind: "alert", title: it.title, body: it.text, level: it.level, lines: [], ttlMs: Math.max(ttlFor("alert", it.level), more.rows ? 20_000 : 0), ...(more.rows ? { rows: more.rows } : {}), ...(buttons ? { buttons } : {}) };
    showPanel(p);
  }
  if (d.speak) {
    gateLog.note(u, now);
    void emit(TELL_EVENT, { op: "say", arg: it.text }).catch(() => {});
    void speakText(it.text).catch(() => {});
  }
  return d.card || d.speak;
}

// ---------------------------------------------------------------- calendar, mail, weather, news

async function calendarTick(now: number) {
  mind.awareCal = talk.argus && s.calendar;
  if (!s.calendar || !talk.argus) return;
  const [{ loadMind }, inbox] = await Promise.all([import("../mind/api"), import("../mind/inboxOps")]);
  const { s: ms } = await loadMind();
  if (now - cal.at > 10 * 60_000) cal = { at: now, events: await inbox.calendarRange(now - 3_600_000, now + 26 * 3_600_000).catch(() => cal.events) };
  for (const d of calendarDue(cal.events, ms.remindMin, seen, now)) deliver(calendarItem(d, talk.s.address, name()));
}

async function mailTick(now: number) {
  if (!s.mail || !talk.argus) return;
  const [{ mindApi, loadMind }, { parseMail }, { messages }] = await Promise.all([import("../mind/api"), import("../mind/mail"), import("../mind/toasts")]);
  const { s: ms } = await loadMind();
  const st = await mindApi.mailStatus().catch(() => null);
  const mails = st?.configured && !offline() ? (await mindApi.mailFetch(12).catch(() => [])).map(parseMail) : [];
  if (mails.length) mind.mails = mails;
  const msgs = ms.toasts ? messages(await mindApi.toasts(80).catch(() => []), now - 2 * 3_600_000) : [];
  const t = triage(mails, msgs, seen, now);
  const it = triageItem(t, talk.s.address, name());
  for (const k of t.keys) seen.add(k, now);
  if (it) deliver(it, { rows: triageRows(t).map((text) => ({ text, open: "companion" })), buttons: [{ label: "Open", action: "open:companion" }, { label: "Dismiss", action: "dismiss" }] });
  else saveSeen();
}

/** The owner's place: Talk's saved city (lat/lon), else the Mind card's city looked up once. */
async function placeNow(): Promise<typeof place> {
  const p = parsePlace(talk.s.location);
  if (p) return { ...p, city: p.name.split(",")[0] };
  const [{ mindApi, loadMind }, live] = await Promise.all([import("../mind/api"), import("../mind/live")]);
  const city = (await loadMind()).s.city.trim();
  if (!city) return null;
  if (place?.name === city) return place;
  const g = live.parsePlace(await mindApi.feed(live.geoUrl(city)).catch(() => ""));
  place = g ? { name: city, lat: g.lat, lon: g.lon, city: g.name } : null;
  return place;
}

async function weatherTick(now: number) {
  if (!s.weather || !talk.argus || offline()) return;
  const where = await placeNow();
  if (!where) return;
  const us = talk.s.units === "f";
  const { mindApi } = await import("../mind/api");
  const sev = severeWeather(await mindApi.feed(severeUrl(where.lat, where.lon, us)).catch(() => ""), us);
  if (!sev) return;
  const it = weatherItem(sev, where.city, talk.s.address, name(), now);
  if (!seen.has(it.key, now)) deliver(it);
}

async function newsTick(now: number) {
  const topics = topicList(s.topics);
  if (!s.news || !topics.length || !talk.argus || offline()) return;
  const [{ mindApi, loadMind }, live] = await Promise.all([import("../mind/api"), import("../mind/live")]);
  const feed = live.NEWS_FEEDS[(await loadMind()).s.news] ?? live.NEWS_FEEDS.bbc;
  const hits = topicHits(live.headlines(await mindApi.feed(feed).catch(() => ""), 30), topics, seen, now).slice(0, newsRoom(seen, now));
  if (!hits.length) return;
  for (const h of hits.slice(1)) seen.add(h.key, now);
  deliver(newsItem(hits[0], talk.s.address, name()), hits.length > 1 ? { rows: hits.map((h) => ({ text: h.title })) } : {});
}

// ---------------------------------------------------------------- signals from Rust

type Signal =
  | PcSignal
  | { kind: "front"; exe: string; title: string }
  | { kind: "text"; exe: string; title: string; text: string }
  | ({ kind: "build" } & BuildEnd)
  | { kind: "crash"; app: string; event: string };

const TITLES: Record<ScreenSignal["kind"], string> = { failed: "Build failed", error: "Error on screen", crash: "Crash", hang: "Not responding", finished: "Finished" };

function onScreen(sig: ScreenSignal | null) {
  if (!sig || !s.screen || !talk.argus) return;
  const now = Date.now();
  if (seen.has(sig.key, now, SAME_SIGNAL_MS) || !screenRoom(sig, lastScreenAt, now)) return;
  // A build tool's exit and its terminal often tell the same news within seconds: one line for both.
  const prev = awareLive.signal;
  if (prev && prev.kind === sig.kind && prev.what === sig.what && now - awareLive.signalAt < 30_000) return void seen.add(sig.key, now);
  lastScreenAt = now;
  if (sig.kind !== "finished") (awareLive.signal = sig), (awareLive.signalAt = now);
  const problem = sig.kind !== "finished";
  deliver(
    { key: sig.key, source: "screen", priority: screenPriority(sig), title: sig.kind === "failed" && sig.what === "the tests" ? "Tests failed" : TITLES[sig.kind], text: screenLine(sig, to()), level: problem ? "warn" : "info" },
    problem ? { rows: [{ text: sig.line }], buttons: [{ label: "Look", action: "act:look" }, { label: "Dismiss", action: "dismiss" }] } : {},
  );
}

function onSignal(p: Signal) {
  const now = Date.now();
  switch (p.kind) {
    case "net":
    case "disk":
    case "device": {
      if (p.kind === "device" ? !s.devices : !s.pc) return;
      const it = pcItem(p, talk.s.address, name(), now);
      if (it && !seen.has(it.key, now)) deliver(it);
      return;
    }
    case "front":
      return onScreen(fromTitle(p.exe, p.title));
    case "text": {
      const before = texts.get(p.exe);
      texts.set(p.exe, p.text);
      return onScreen(fromText(p.exe, newLines(before, p.text)));
    }
    case "build":
      return onScreen(fromBuild(p, now));
    case "crash":
      return onScreen(fromCrash(p, now));
  }
}

// ---------------------------------------------------------------- start / stop

async function load() {
  s = decodeAware(await api.settingsAll().catch(() => ({})));
  sync();
}

/** Tells Rust's watcher what to watch (nothing while Argus isn't out; the day log runs either way). */
function sync() {
  void invoke("argus_aware_active", { on: talk.argus, screen: s.screen, pc: s.pc, devices: s.devices }).catch(() => {});
  mind.awareCal = talk.argus && s.calendar;
}

async function tick() {
  ticks += 1;
  const now = Date.now();
  sync();
  await calendarTick(now).catch(() => {});
  if (ticks % 10 === 2) await mailTick(now).catch(() => {});
  if (ticks % 30 === 3) await weatherTick(now).catch(() => {});
  if (ticks % 30 === 4) await newsTick(now).catch(() => {});
}

export async function startAware() {
  if (timer) return;
  await load();
  timer = window.setInterval(() => void tick(), TICK_MS);
  const un = listen<Signal>(EVENT, (e) => e.payload && onSignal(e.payload));
  const onChange = () => void load();
  window.addEventListener(AWARE_CHANGED, onChange);
  stops = [() => void un.then((f) => f()), () => window.removeEventListener(AWARE_CHANGED, onChange)];
  window.setTimeout(() => void tick(), 15_000);
}

export function stopAware() {
  window.clearInterval(timer);
  timer = 0;
  stops.forEach((f) => f());
  stops = [];
  mind.awareCal = false;
  void invoke("argus_aware_active", { on: false, screen: false, pc: false, devices: false }).catch(() => {});
}
