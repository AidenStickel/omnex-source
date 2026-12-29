// Argus's popup cards at run time (main window; started and stopped with Argus Talk, talkRt.ts). Shows the cards
// cards.ts builds beside Argus through showPanel(), only while Argus is the companion, the "HUD panels" setting is
// on and the card's group is on (Companion page, Argus: talk):
//   welcome  "wake up, daddy's home": welcome card, now playing (live, with Stop), while you were away, system
//   timers   a countdown per timer or reminder (ops1bMore.ts scheduleRang), then a done card with a chime
//   answers  the conversation layer's replies (convo/chatRun.ts), quick facts and weather (voice steps)
//   alerts   a download finished, Guardian warnings and low disk (guardian/watch.ts), the camera turned on or off
//   activity "What I'm doing": on "what are you doing?" and by itself while multi-step work runs
// A card's Stop button comes back here as HUD_ACTION_EVENT; Open and Dismiss are handled in the companion window.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { VoiceController } from "../../voice/controller";
import type { Step } from "../../voice/commands";
import type { RunResult } from "../../voice/registry";
import { DOWNLOAD_DONE_EVENT, type DlSnapshot } from "../../downloads";
import { chime } from "../../useDownloads";
import { handsLive } from "../hands/live";
import type { GAlert } from "../guardian/types";
import { activityCard, alertCard, answerCard, awayCard, busyNow, CARD_ID, cardForStep, doingSay, downloadAlert, guardianAlert, nowPlayingCard, songTitle, systemCard, timerCard, timerDoneCard, timerInfo, welcomeCard, type ActivityIn, type AwayItem } from "./cards";
import { KIND_TTL } from "./cardModel";
import { HUD_ACTION_EVENT, panelForStep, type Panel } from "./hud";
import { hidePanel, showPanel } from "./panels";
import { parsePlace } from "./settings";
import { songNow, songPlaying, songVolume } from "./song";
import { talk } from "./state";
import { duckNow } from "./welcomePlan";
import { isSpeaking } from "../../voice/v3/speechMeter";
import { parseWeather, weatherSay } from "./weather";

export type CardGroup = "welcome" | "timers" | "answers" | "alerts" | "activity";
const KEY = { welcome: "cardsWelcome", timers: "cardsTimers", answers: "cardsAnswers", alerts: "cardsAlerts", activity: "cardsActivity" } as const;

/** Cards of this group show now. */
export const cardsOn = (g: CardGroup) => talk.argus && talk.s.panels && talk.s[KEY[g]];
const show = (g: CardGroup, p: Panel) => void (cardsOn(g) && showPanel(p));

let ctl: VoiceController | null = null;
let getCtl: (() => Promise<VoiceController>) | null = null;
const ctlOf = async () => (ctl ??= getCtl ? await getCtl() : null);
const offline = () => (typeof navigator !== "undefined" && navigator.onLine === false) || !!ctl?.env.offline;

// ---------------------------------------------------------------- start / stop

let stops: (() => void)[] = [];
/** `voice`: the voice controller (talkRt.ts passes its own; it tells "What I'm doing" about plans and questions). */
export function startCards(voice?: () => Promise<VoiceController>) {
  if (stops.length) return;
  if (voice) (getCtl = voice), void ctlOf().catch(() => {});
  const a = listen<{ id: string; action: string }>(HUD_ACTION_EVENT, (e) => void onAction(e.payload?.action ?? ""));
  const d = listen<{ name: string; ok: boolean; error?: string | null }>(DOWNLOAD_DONE_EVENT, (e) => show("alerts", downloadAlert(e.payload ?? {})));
  const t = window.setInterval(() => void activityTick(), 1000);
  stops = [() => void a.then((f) => f()), () => void d.then((f) => f()), () => window.clearInterval(t)];
  // More panels when something happens (morePanelsRun.ts): downloads, a full graphics card, a new song, reminders.
  void import("./morePanelsRun").then((m) => (stops.length ? stops.push(m.watchMore()) : undefined)).catch(() => {});
}

export function stopCards() {
  stops.forEach((f) => f());
  stops = [];
  stopNowPlaying();
}

async function onAction(action: string) {
  if (action === "stop") (await import("./welcomeRun")).stopWelcome();
  // Awareness cards: "Look" (what went wrong) and the show-and-act button (aware/actions.ts).
  else if (action.startsWith("act:")) await (await import("../aware/actions")).runAct(action.slice(4)).catch(() => {});
  // Spotify's popup card: Like, Skip (spotify/runtime.ts).
  else if (action.startsWith("sp:")) await (await import("../../spotify/runtime")).cardAction(action.slice(3)).catch(() => {});
}

// ---------------------------------------------------------------- "wake up, daddy's home"

/** The weather line for the welcome card: only with the owner's city set and not offline. */
async function weatherLine(): Promise<string | null> {
  const place = parsePlace(talk.s.location);
  if (!place || offline()) return null;
  const f = talk.s.units === "f";
  const j = await invoke<unknown>("argus_weather", { lat: place.lat, lon: place.lon, fahrenheit: f }).catch(() => null);
  const w = j ? parseWeather(j, f ? "F" : "C") : null;
  return w ? `${place.name.split(",")[0]}: ${weatherSay(w, "").line}` : null;
}

/** The welcome routine's cards (welcomeRun.ts): shown while it runs, then each fades in its own time. */
export class WelcomeCards {
  private kept = new Map<string, Panel>();
  private np = 0;
  private npLen = 0;
  constructor(private line: string) {}

  private ended = false;
  private put(p: Panel) {
    if (!cardsOn("welcome")) return;
    if (this.ended) return void showPanel(timed(p));
    this.kept.set(p.id, p);
    showPanel(p);
  }

  /** The big welcome card, then again with the weather when it arrives. */
  welcome() {
    if (!cardsOn("welcome")) return;
    this.put(welcomeCard(this.line, new Date(), null, true));
    void weatherLine().then((w) => w && this.kept.has(CARD_ID.welcome) && this.put(welcomeCard(this.line, new Date(), w, true)));
  }

  /** Now playing, updated every second until the song stops (Stop, the fade, or its end). `playMs`: how long the
   *  routine plays it (the bar's length when the song is longer). */
  nowPlaying(playMs: number) {
    stopNowPlaying();
    if (!cardsOn("welcome")) return;
    const tick = () => {
      const n = songNow();
      if (!n || !songPlaying()) return void stopNowPlaying();
      this.npLen = n.len > 0 ? Math.min(n.len, playMs / 1000) : playMs / 1000;
      showPanel(nowPlayingCard(songTitle(n.path), n.pos, this.npLen, songVolume() * 100, !!ctl && duckedNow(ctl)));
    };
    tick();
    this.np = npTimer = window.setInterval(tick, 1000);
  }

  /** System status and while you were away (the away items were fetched when the routine started). */
  async status(away: Promise<{ items: AwayItem[] }>) {
    if (!cardsOn("welcome")) return;
    this.put(await systemNow(true));
    this.put(awayCard((await away.catch(() => ({ items: [] }))).items, true));
  }

  songEnd() {
    if (this.np === npTimer) stopNowPlaying();
  }

  /** The routine ended (or was stopped): the cards fade in their own time (welcome 20 s, system 20 s, away 30 s). */
  end() {
    this.ended = true;
    this.songEnd();
    for (const p of this.kept.values()) showPanel(timed(p));
    this.kept.clear();
  }
}

const timed = (p: Panel): Panel => ({ ...p, ttlMs: KIND_TTL[p.kind ?? "text"] || 15_000 });

let npTimer = 0;
function stopNowPlaying() {
  if (!npTimer) return;
  window.clearInterval(npTimer);
  npTimer = 0;
  hidePanel(CARD_ID.nowPlaying);
}
const duckedNow = (c: VoiceController) => duckNow(c.ui, isSpeaking());

/** PC health at a glance (the Guardian's last reading when it's fresh, else a new one) through its rules. */
async function systemNow(sticky: boolean): Promise<Panel> {
  const [watch, { guardianApi }, rules, gs, { api }] = await Promise.all([import("../guardian/watch"), import("../guardian/api"), import("../guardian/rules"), import("../guardian/settings"), import("../../api")]);
  const last = watch.guardianHealth();
  const h = last && Date.now() - last.at < 60_000 ? last : await guardianApi.health().catch(() => last);
  const cfg = gs.decodeGuardian(await api.settingsAll().catch(() => ({})));
  const alerts = h ? rules.healthAlerts(h, { ...cfg, on: true, health: true }) : [];
  return systemCard(h, alerts, sticky);
}

// ---------------------------------------------------------------- timers and reminders

const timers = new Map<string, { label: string; endsAt: number; handle: number }>();
let seq = 0;

/** A timer or reminder started (ops1bMore.ts scheduleRang: "timer", or the reminder's text). */
export function timerStarted(secs: number, text: string) {
  if (!(secs > 0)) return;
  const id = `timer-${++seq}`;
  const { reminder, label } = timerInfo(secs, text);
  const endsAt = Date.now() + secs * 1000;
  const handle = window.setTimeout(() => {
    timers.delete(id);
    if (!cardsOn("timers")) return void hidePanel(id);
    showPanel(timerDoneCard(id, label, reminder));
    chime(true);
  }, secs * 1000);
  timers.set(id, { label, endsAt, handle });
  show("timers", timerCard(id, label, endsAt, reminder));
}

/** "Cancel the timers": every countdown card goes. */
export function timersCancelled() {
  for (const [id, t] of timers) {
    window.clearTimeout(t.handle);
    hidePanel(id);
  }
  timers.clear();
}

// ---------------------------------------------------------------- answers, alerts, finished commands

/** A reply from the conversation layer (chatRun.ts). */
export function answerShown(question: string, answer: string) {
  show("answers", answerCard(question, answer));
  // Answers & lookups: the key facts or list beside it, when the answer has them.
  void import("./morePanelsRun").then((m) => m.showMore("answers", { answer: { q: question, a: answer } })).catch(() => {});
}

/** A Guardian line that was said or shown (watch.ts deliver); info lines don't pop up. */
export function guardianShown(a: { key?: string; level: GAlert["level"]; text: string }) {
  if (a.level !== "info") show("alerts", guardianAlert(a));
}

/** Any alert by other parts of Omnex. */
export function alertShown(key: string, title: string, text: string, level: GAlert["level"] = "info", open?: string) {
  show("alerts", alertCard(key, title, text, level, open));
}

/** Every finished voice command (registry ranHooks, hooked by talkRt.ts). */
export function onStep(st: Step, r: RunResult) {
  if (!talk.argus || !talk.s.panels) return;
  if (st.action === "timers_cancel") return timersCancelled();
  if (st.action === "whats_playing") void import("./morePanelsRun").then((m) => m.showMore("music")).catch(() => {});
  const c = cardForStep(st.action, st.args as Record<string, unknown>, r.say ?? "");
  if (c) return show(c.group, c.card);
  // The countdown card covers a new timer; the rest keep their plain panel (PC stats, search results, times).
  if (st.action === "timer" && cardsOn("timers")) return;
  const p = panelForStep(st.action, r.say ?? "");
  if (p) showPanel(p);
}

// ---------------------------------------------------------------- what I'm doing

let extra: { downloads: string[]; queue: ActivityIn["queue"]; at: number } = { downloads: [], queue: null, at: 0 };
let shown: "busy" | "asked" | null = null;
let askedUntil = 0;

/** What he is doing and what waits on the owner (the full HUD asks too, passing the voice controller). */
export async function activityNow(fresh = false, c?: VoiceController): Promise<ActivityIn> {
  if (c && !ctl) ctl = c;
  const now = Date.now();
  if (fresh || now - extra.at > 3000) {
    const [snap, q] = await Promise.all([invoke<DlSnapshot>("downloads_list").catch(() => null), invoke<{ counts?: Record<string, number> }>("automation_status").catch(() => null)]);
    extra = { downloads: (snap?.active ?? []).filter((j) => j.state === "running" || j.state === "queued").map((j) => j.name), queue: q?.counts ? { running: q.counts.running ?? 0, queued: q.counts.queued ?? 0 } : null, at: now };
  }
  const ui = ctl?.ui;
  const n = songPlaying() ? songNow() : null;
  return {
    phase: ui?.phase ?? "off", plan: ui?.plan ?? [], status: ui?.status ?? "", ask: ui?.ask?.question ?? null, countdown: ui?.countdown ?? null,
    hands: handsLive.working, handsPending: handsLive.pending, song: n ? songTitle(n.path) : null,
    timers: [...timers.values()].map((t) => ({ label: t.label, endsAt: t.endsAt })).sort((a, b) => a.endsAt - b.endsAt),
    downloads: extra.downloads, queue: extra.queue, now,
  };
}

/** Each second: the work card shows while multi-step work runs (and 8 s after), and stays live while asked for. */
async function activityTick() {
  if (!cardsOn("activity")) {
    if (shown) (shown = null), hidePanel(CARD_ID.activity);
    return;
  }
  const quick = { phase: ctl?.ui.phase ?? "off", plan: ctl?.ui.plan ?? [], hands: handsLive.working };
  const now = Date.now();
  if (!busyNow(quick) && shown !== "busy" && askedUntil <= now) return void (shown = null);
  const a = await activityNow();
  if (busyNow(a)) {
    shown = "busy";
    showPanel(activityCard(a, 0));
  } else if (askedUntil > now) {
    shown = "asked";
    showPanel(activityCard(a, askedUntil - now));
  } else {
    shown = null;
    showPanel(activityCard(a, 8000));
  }
}

/** "What are you doing?": the card (live for its 15 s) and the spoken answer. */
export async function doingNow(): Promise<string> {
  await ctlOf().catch(() => null);
  const a = await activityNow(true);
  if (cardsOn("activity")) {
    askedUntil = Date.now() + KIND_TTL.activity;
    shown = "asked";
    showPanel(activityCard(a, KIND_TTL.activity));
  }
  return doingSay(activityCard(a, 0).rows ?? [], talk.s.address, talk.s.callName || talk.userName);
}
