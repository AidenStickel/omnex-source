// Argus Guardian: the background watch (main window only; started by voiceRun.ts, lazily). Every 10 s: idle time
// and the camera's presence (away tracker). Every 30 s (10 s while a game runs): a health snapshot through the
// rules and the gaming watch. Every minute: new unsigned programs. Two minutes after start and then every 30
// minutes: startup items. Every 15 minutes: failed sign-ins. Each alert goes through the proactivity rule: said by
// Argus, shown in the bubble, logged, or saved for "While you were away". With the companion off, things that
// would be said go to Omnex's notification center instead. Nothing leaves this PC.
import { api } from "../../api";
import { notifications } from "../../notify";
import { quietNow } from "../../voice/v3/quiet";
import { AwayTracker, briefingText, type AwayEvent } from "./away";
import { guardianApi } from "./api";
import { GameWatch } from "./gaming";
import { alertStep, deliverHow, healthAlerts, newAlertState, type Delivery } from "./rules";
import { newProgramAlerts, signinAlerts, startupAlerts } from "./security";
import { decodeGuardian, GUARDIAN_CHANGED, GUARDIAN_DEFAULTS, proactivityOf, type GuardianCfg, type Proactivity } from "./settings";
import { summaryLines } from "./summary";
import type { GAlert, Health, LogKind } from "./types";

const TICK_MS = 10_000;
const SIGNIN_SEEN = "omnex.guardian.signinSeen";

let timer = 0;
let ticks = 0;
let cfg: GuardianCfg = GUARDIAN_DEFAULTS;
let pro: Proactivity = "matters";
let last: Health | null = null;
let lastHealthAt = 0;
let alerts = newAlertState();
const game = new GameWatch();
const away = new AwayTracker();
let armed = false;
let presence: "arrive" | "leave" | undefined;
let people: { mode: string; people: number; who: string } | undefined;
let pending = 0;
const offs: (() => void)[] = [];

export const guardianHealth = () => last;
export const awayState = () => ({ state: away.state, since: away.since, armed });
export const pendingStartup = () => pending;

async function loadCfg() {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  cfg = decodeGuardian(raw);
  pro = proactivityOf(raw);
}

async function companion() {
  const [{ live }, talk] = await Promise.all([import("../../companion/live"), import("../../companion/talk")]);
  return { on: live.on, aloud: talk.chatterAloud() };
}

/** Says, shows, logs or saves one line. */
async function deliver(how: Delivery, kind: LogKind, a: { key?: string; level: GAlert["level"]; text: string }, keep = true) {
  const told = how === "say" || how === "bubble";
  if (keep) await guardianApi.logAdd(kind, a.level, a.text, told).catch(() => {});
  if (!told) return;
  // Argus's alert card beside him (popup cards, 2026-12-27): warnings and low disk, not info lines.
  void import("../talk/cardsRt").then((m) => m.guardianShown(a)).catch(() => {});
  const c = await companion().catch(() => ({ on: false, aloud: false }));
  if (!c.on) {
    await notifications.add("info", "Argus Guardian", a.text).catch(() => {});
    return;
  }
  const { bubble, tell, voiceCtl } = await import("../../companion/cmdKit");
  bubble(a.text);
  if (a.level !== "info") tell("play", "worried");
  if (how === "say" && c.aloud) await (await voiceCtl()).speak(a.text).catch(() => {});
}

const quiet = async () => quietNow() || !(await companion().catch(() => ({ aloud: false }))).aloud;

async function send(kind: LogKind, list: GAlert[]) {
  if (!list.length) return;
  const q = await quiet();
  for (const a of list) await deliver(deliverHow(a.level, pro, { quiet: q, away: away.state === "away" }), kind, a);
}

async function healthTick(now: number) {
  const h = await guardianApi.health().catch(() => null);
  if (!h) return;
  last = h;
  lastHealthAt = now;
  const g = game.step(h, cfg, now);
  if (g.wrap) await guardianApi.logAdd("game", "info", g.wrap, true).catch(() => {});
  const r = alertStep(alerts, [...healthAlerts(h, cfg), ...g.alerts], now);
  alerts = r.state;
  await send("health", r.fresh.filter((a) => !a.key.startsWith("game:")));
  await send("game", r.fresh.filter((a) => a.key.startsWith("game:")));
}

async function securityTick() {
  if (!cfg.security) return;
  if (cfg.startup && (ticks === 12 || ticks % 180 === 12)) {
    const s = await guardianApi.startup().catch(() => null);
    if (s) {
      pending = s.pending.length;
      await send("security", startupAlerts(s));
    }
  }
  if (cfg.newPrograms && ticks % 6 === 3) await send("security", newProgramAlerts(await guardianApi.newPrograms().catch(() => [])));
  if (cfg.signins && ticks % 90 === 6) {
    const s = await guardianApi.signins(24).catch(() => null);
    const since = Number(localStorage.getItem(SIGNIN_SEEN)) || Date.now() - 3600_000;
    if (s?.access === "ok") {
      localStorage.setItem(SIGNIN_SEEN, String(Math.max(since, ...s.failed.map((f) => f.at))));
      await send("security", signinAlerts(s, since));
    }
  }
}

/** "While you were away: …" for what was saved since `since` (then marked as told). */
async function briefSince(since: number): Promise<string> {
  const list = (await guardianApi.log(200).catch(() => [])).filter((e) => !e.briefed && e.at >= since);
  const text = briefingText(list);
  if (list.length) await guardianApi.logMark(list.map((e) => e.id)).catch(() => {});
  return text;
}

let lastAwaySince = 0;

async function onAway(events: AwayEvent[]) {
  for (const e of events) {
    if (e.type === "left") lastAwaySince = e.at;
    if (e.type === "intruder") await deliver("queue", "away", { level: "urgent", text: e.text });
    if (e.type === "back") {
      armed = false;
      // Answer 17: the briefing comes when you're back (silently in the bubble with "only when asked" or quiet).
      const text = cfg.away ? await briefSince(lastAwaySince) : "";
      if (text) await deliver(pro === "asked" || (await quiet()) ? "bubble" : "say", "away", { level: "info", text }, false);
    }
  }
}

async function tick() {
  ticks += 1;
  if (ticks % 6 === 0) await loadCfg();
  if (!cfg.on) return;
  const now = Date.now();
  const idle = await import("@tauri-apps/api/core").then((m) => m.invoke<{ idleSecs: number }>("voice3_idle")).catch(() => ({ idleSecs: 0 }));
  const ev = away.step({ idleSecs: idle.idleSecs, armed, presence, people, busy: !!game.playing || !!last?.fullscreen }, cfg, now);
  presence = undefined;
  await onAway(ev.events);
  const every = game.playing ? 10_000 : 30_000;
  if (now - lastHealthAt >= every - 1000) await healthTick(now);
  await securityTick();
}

export async function startGuardian() {
  if (timer) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  if (getCurrentWindow().label !== "main") return;
  await loadCfg();
  timer = window.setInterval(() => void tick().catch(() => {}), TICK_MS);
  window.addEventListener(GUARDIAN_CHANGED, () => void loadCfg());
  const { onMem } = await import("../../companion/memBus");
  offs.push(onMem((s) => void (s.kind === "presence" && (presence = s.ev))));
  // The camera's people view (face recognition tells the owner from others), when the camera loads it.
  void import("../../camera/people/peopleRun").then((m) => offs.push(m.onPeople((v) => void (people = { mode: v.mode, people: v.people, who: v.who }))));
}

export function stopGuardian() {
  window.clearInterval(timer);
  timer = 0;
  offs.splice(0).forEach((f) => f());
}

/** "Guard my PC" (on) / "stop guarding" (off). */
export async function setGuard(on: boolean): Promise<string> {
  if (!on && armed) {
    armed = false;
    const ev = away.step({ idleSecs: 0, armed: false }, cfg, Date.now());
    await onAway(ev.events);
    return "Stopped guarding.";
  }
  armed = on;
  if (on) {
    const ev = away.step({ idleSecs: 0, armed: true }, cfg, Date.now());
    await onAway(ev.events);
    return cfg.watchPresence ? "Guarding the PC. I'll note anyone who uses it and tell you when you're back." : "Guarding the PC. I'll save everything for when you're back.";
  }
  return "I wasn't guarding the PC.";
}

/** Lines for the status report (the Talk part reads this through report.ts). */
export async function summaryNow(): Promise<string[]> {
  if (!timer) await loadCfg();
  const h = last ?? (await guardianApi.health().catch(() => null));
  const log = await guardianApi.log(200).catch(() => []);
  return summaryLines(h, cfg, log.filter((e) => !e.briefed && e.level !== "info"), pending);
}

/** For the companion's "I'm back": the Guardian's part of "While you were away", without the lead-in. */
export async function awayLinesNow(since: number): Promise<string[]> {
  armed = false;
  const t = await briefSince(Math.min(since, lastAwaySince || since));
  return t ? [t.replace(/^While you were away: /, "")] : [];
}

/** "What happened while I was away": everything not yet told. */
export async function briefNow(): Promise<string> {
  return (await briefSince(0)) || "Nothing new from the Guardian.";
}
