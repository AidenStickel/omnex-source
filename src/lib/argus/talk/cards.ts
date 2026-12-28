// Argus's popup cards, built (owner's four answers, 2026-12-27; spec 2026-12-27-argus-popups.md). Pure builders the
// main window's card runtime (cardsRt.ts) sends with showPanel():
//   "wake up, daddy's home": the big welcome card, now playing, while you were away, system status;
//   elsewhere: timers and reminders (a live countdown, then a done card), answers and weather, alerts (download
//   finished, Guardian warnings, the camera on/off, low disk) and "What I'm doing".
// Tests: tests/ui/argusPopups.test.mjs.
import { countdown, KIND_TTL, ttlFor, type CardRow, type Meter } from "./cardModel.ts";
import type { Panel } from "./hud.ts";
import type { GAlert, Health } from "../guardian/types.ts";

export const CARD_ID = { welcome: "welcome", nowPlaying: "now-playing", away: "welcome-away", system: "system", activity: "activity", answer: "answer", weather: "weather" } as const;

const clock = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const day = (d: Date) => d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
const failed = (say: string) => /^(That didn't work|I couldn't|There's no|I can't)/.test(say.trim());

// ---------------------------------------------------------------- "wake up, daddy's home"

/** The big welcome card: the welcome line (form of address already applied), the time and date, and the weather
 *  line when there is one (no city set or offline = no line). Stays while the routine runs (`sticky`). */
export function welcomeCard(line: string, now: Date, weather: string | null, sticky = false): Panel {
  return { id: CARD_ID.welcome, kind: "welcome", title: "Systems online", big: line, sub: `${clock(now)} · ${day(now)}`, lines: weather ? [weather] : [], ttlMs: sticky ? 0 : KIND_TTL.welcome };
}

const JUNK = /\s*[([][^)\]]*\b(official|audio|video|lyrics?|visuali[sz]er|hd|hq|4k|remaster(ed)?|explicit|clean|\d{3}\s?kbps|free download)\b[^)\]]*[)\]]/gi;

/** The song's title from its file name: no folder or extension, no "(Official Video)" or "[HD]", no track number,
 *  underscores as spaces, "Artist - Title" with a real dash. */
export function songTitle(path: string): string {
  let t = (path.trim().split(/[\\/]/).pop() ?? "").replace(/\.[a-z0-9]{2,5}$/i, "");
  t = t.replace(/_+/g, " ").replace(JUNK, "").replace(/\b\d{3}\s?kbps\b/gi, "");
  t = t.replace(/^\s*(track\s*)?\d{1,3}\s*[-.)]\s*/i, "").replace(/\s+-\s+/g, " – ").replace(/\s+/g, " ").trim();
  return t || "Welcome song";
}

const mmss = (s: number) => {
  const v = Math.max(0, Math.round(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
};
export const playTime = (pos: number, len: number) => `${mmss(pos)} / ${mmss(len)}`;

/** Now playing: the title, a progress bar (seconds played of the seconds the routine plays), the live volume and a
 *  Stop button. Stays until the song stops (cardsRt.ts takes it away). */
export function nowPlayingCard(title: string, pos: number, len: number, volumePct: number, ducked: boolean): Panel {
  const v = Math.round(Math.max(0, Math.min(100, volumePct)));
  return {
    id: CARD_ID.nowPlaying, kind: "nowPlaying", title: "Now playing", big: title, lines: [], ttlMs: 0,
    progress: { pos, len: Math.max(1, len) },
    meters: [{ label: "Volume", pct: v, value: `${v}%${ducked ? " · lowered while I talk" : ""}` }],
    buttons: [{ label: "Stop", action: "stop" }],
  };
}

export interface AwayItem { text: string; open: string }

/** While you were away: each thing that happened as a row that opens its page. */
export function awayCard(items: AwayItem[], sticky = false): Panel {
  const rows: CardRow[] = items.slice(0, 6).map((i) => ({ text: i.text, open: i.open }));
  return { id: CARD_ID.away, kind: "away", title: "While you were away", lines: [], rows, ...(rows.length ? {} : { status: "Nothing much happened." }), ttlMs: sticky ? 0 : KIND_TTL.away };
}

const gb = (mb: number) => (mb / 1024).toFixed(mb >= 10240 ? 0 : 1);
const pctOf = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : null);
const deg = (c: number | null | undefined) => (c == null ? "" : ` · ${Math.round(c)}°C`);
const driveName = (m: string) => m.replace(/[:\\/]+$/, "") || m;

/** System status: CPU, GPU, graphics memory, RAM and the fullest drives as bars, then "All systems nominal." or
 *  the first problem the Guardian's rules found (`alerts` = guardian/rules.ts healthAlerts). */
export function systemCard(h: Health | null, alerts: Pick<GAlert, "level" | "text" | "key">[], sticky = false): Panel {
  const base = { id: CARD_ID.system, kind: "system" as const, title: "System status", lines: [], ttlMs: sticky ? 0 : KIND_TTL.system, buttons: [{ label: "Details", action: "open:companion" }] };
  if (!h) return { ...base, status: "No readings yet." };
  const warn = new Set(alerts.filter((a) => a.level !== "info").map((a) => a.key.split(":")[0]));
  const m: Meter[] = [];
  if (h.cpuLoad !== null) m.push({ label: "CPU", pct: h.cpuLoad, value: `${Math.round(h.cpuLoad)}%${deg(h.cpuC)}`, warn: warn.has("cpuHeat") });
  const g = h.gpu;
  if (g) {
    m.push({ label: "GPU", pct: g.load, value: `${g.load != null ? `${Math.round(g.load)}%` : "—"}${deg(g.heatC ?? g.hotspotC)}`, warn: warn.has("gpuHeat") });
    if (g.usedMb != null && g.totalMb) m.push({ label: "VRAM", pct: pctOf(g.usedMb, g.totalMb), value: `${gb(g.usedMb)} / ${gb(g.totalMb)} GB`, warn: warn.has("gpuMem") || warn.has("hog") });
  }
  if (h.ramTotalMb > 0) m.push({ label: "RAM", pct: pctOf(h.ramUsedMb, h.ramTotalMb), value: `${gb(h.ramUsedMb)} / ${gb(h.ramTotalMb)} GB`, warn: warn.has("ram") });
  const disks = [...h.disks].filter((d) => d.totalGb > 0).sort((a, b) => a.freeGb / a.totalGb - b.freeGb / b.totalGb).slice(0, 6 - m.length);
  for (const d of disks) m.push({ label: `Drive ${driveName(d.mount)}`, pct: pctOf(d.totalGb - d.freeGb, d.totalGb), value: `${Math.round(d.freeGb)} GB free`, warn: alerts.some((a) => a.key === `disk:${d.mount}` && a.level !== "info") });
  const bad = alerts.find((a) => a.level === "urgent") ?? alerts.find((a) => a.level === "warn");
  return { ...base, meters: m.map((x) => (x.warn ? x : { label: x.label, pct: x.pct, value: x.value })), status: bad ? bad.text : "All systems nominal.", ...(bad ? { level: bad.level } : {}) };
}

// ---------------------------------------------------------------- timers and reminders

/** "5 minutes", "1 hour 30 minutes", "45 seconds". */
export function spanWords(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const w = (n: number, u: string) => `${n} ${u}${n === 1 ? "" : "s"}`;
  const parts = [h ? w(h, "hour") : "", m ? w(m, "minute") : "", !h && r ? w(r, "second") : ""].filter(Boolean);
  return parts.join(" ") || "0 seconds";
}

/** A timer (scheduleRang's text "timer") or a reminder (its text). */
export const timerInfo = (secs: number, text: string) => (text.trim().toLowerCase() === "timer" || !text.trim() ? { reminder: false, label: `${spanWords(secs)} timer` } : { reminder: true, label: text.trim() });

/** The live countdown (the companion window counts down to `endsAt` by itself). Stays until done. */
export function timerCard(id: string, label: string, endsAt: number, reminder: boolean): Panel {
  return { id, kind: "timer", title: reminder ? "Reminder" : "Timer", big: label, endsAt, lines: [], ttlMs: 0 };
}

/** The done card (a chime plays with it). */
export function timerDoneCard(id: string, label: string, reminder: boolean): Panel {
  return { id, kind: "timer", title: reminder ? "Reminder" : "Timer done", big: label, status: reminder ? "It's time." : "Time's up.", level: "warn", lines: [], ttlMs: 15_000 };
}

// ---------------------------------------------------------------- answers and weather

/** An answer to a question (the conversation layer's reply, or a quick fact). */
export function answerCard(question: string, answer: string, title = "Answer"): Panel {
  return { id: CARD_ID.answer, kind: "answer", title, sub: question, body: answer, lines: [], ttlMs: KIND_TTL.answer };
}

export function weatherCard(text: string): Panel {
  return { id: CARD_ID.weather, kind: "answer", title: "Weather", body: text, lines: [], ttlMs: 15_000 };
}

// ---------------------------------------------------------------- alerts

export function alertCard(key: string, title: string, text: string, level: "info" | "warn" | "urgent" = "info", open?: string): Panel {
  return { id: `alert-${key}`.slice(0, 40), kind: "alert", title, body: text, level, lines: [], ttlMs: ttlFor("alert", level), ...(open ? { buttons: [{ label: "Open", action: `open:${open}` }] } : {}) };
}

export const downloadAlert = (d: { name?: string; ok?: boolean; error?: string | null }) => {
  const name = (d.name ?? "").trim() || "A download";
  return d.ok === false ? alertCard(`dl-${name}`, "Download failed", `${name}: ${d.error || "it stopped."}`, "warn", "downloads") : alertCard(`dl-${name}`, "Download finished", `${name} is done.`, "info", "downloads");
};

/** A Guardian warning; a drive running out of room is "Low disk space" and opens Storage. */
export const guardianAlert = (a: { key?: string; level: "info" | "warn" | "urgent"; text: string }) =>
  a.key?.startsWith("disk:") ? alertCard(a.key, "Low disk space", a.text, a.level, "storage") : alertCard(`g-${a.key ?? "pc"}`, "PC Guardian", a.text, a.level, "companion");

export const cameraAlert = (on: boolean) => (on ? alertCard("camera", "Camera on", "Tracking your movement, gestures and expressions.", "info", "camera") : alertCard("camera", "Camera off", "It stays off until you turn it on.", "info", "camera"));

// ---------------------------------------------------------------- what I'm doing

export interface ActivityIn {
  /** The voice controller's phase, plan, status, question and power countdown. */
  phase: string;
  plan: string[];
  status: string;
  ask: string | null;
  countdown: number | null;
  /** Argus Hands: a task runs on screen / a paused task waits for "go ahead". */
  hands: boolean;
  handsPending: boolean;
  /** The welcome song's title while it plays. */
  song: string | null;
  timers: { label: string; endsAt: number }[];
  downloads: string[];
  queue: { running: number; queued: number } | null;
  now: number;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** His current tasks ("doing") and what waits on the owner ("waiting"). */
export function activityRows(a: ActivityIn): CardRow[] {
  const doing: CardRow[] = [];
  const waiting: CardRow[] = [];
  if (a.phase === "working") {
    if (a.plan.length) for (const s of a.plan.slice(0, 3)) doing.push({ text: s, tag: "doing" });
    else doing.push({ text: a.status.trim() || "Working on what you asked", tag: "doing" });
  }
  if (a.hands) doing.push({ text: "Doing a task on screen", tag: "doing" });
  if (a.song) doing.push({ text: `Playing ${a.song}`, tag: "doing" });
  for (const t of a.timers.slice(0, 2)) doing.push({ text: `${t.label}: ${countdown(t.endsAt - a.now)} left`, tag: "doing", open: "voicecontrol" });
  if (a.downloads.length) doing.push({ text: a.downloads.length === 1 ? `Downloading ${a.downloads[0]}` : `Downloading ${plural(a.downloads.length, "file")}`, tag: "doing", open: "downloads" });
  if (a.queue && a.queue.running + a.queue.queued > 0) doing.push({ text: `${plural(a.queue.running, "AI task")} running${a.queue.queued ? `, ${a.queue.queued} queued` : ""}`, tag: "doing", open: "automation" });
  if (a.ask) waiting.push({ text: `Your answer: ${a.ask}`, tag: "waiting" });
  else if (a.phase === "confirm") waiting.push({ text: a.countdown != null ? `Your OK (say cancel, ${a.countdown} s)` : "Your OK to go ahead", tag: "waiting" });
  else if (a.phase === "slot") waiting.push({ text: "A detail from you", tag: "waiting" });
  if (a.handsPending) waiting.push({ text: "A paused task: say “go ahead”", tag: "waiting" });
  return [...doing.slice(0, 6 - Math.min(2, waiting.length)), ...waiting.slice(0, 2)];
}

/** Multi-step work runs now (the card shows by itself while it does). */
export const busyNow = (a: Pick<ActivityIn, "phase" | "plan" | "hands">) => (a.phase === "working" && a.plan.length >= 2) || a.hands;

export function activityCard(a: ActivityIn, ttlMs: number): Panel {
  const rows = activityRows(a);
  return { id: CARD_ID.activity, kind: "activity", title: "What I'm doing", lines: [], rows, ...(rows.length ? {} : { status: "Nothing right now. All quiet." }), ttlMs };
}

/** The spoken answer to "what are you doing?". */
export function doingSay(rows: CardRow[], address: string, name: string): string {
  const to = address === "name" && name.trim() ? `, ${name.trim()}` : address === "none" ? "" : ", sir";
  const doing = rows.filter((r) => r.tag === "doing").map((r) => r.text.charAt(0).toLowerCase() + r.text.slice(1));
  const waiting = rows.filter((r) => r.tag === "waiting");
  if (!doing.length && !waiting.length) return `Nothing at the moment${to}. All quiet.`;
  const list = doing.length > 2 ? `${doing.slice(0, 2).join(", ")} and ${plural(doing.length - 2, "other thing")}` : doing.join(" and ");
  const a = doing.length ? `Right now: ${list}.` : "";
  const b = waiting.length ? ` I'm waiting on you for ${waiting.length === 1 ? "one thing" : `${waiting.length} things`}.` : "";
  return `${a}${b}`.trim();
}

// ---------------------------------------------------------------- finished voice commands

/** The card a finished voice command shows (camera on/off, weather, answers), or null (then the plain HUD panel
 *  for timers status, PC stats, search results… from hud.ts panelForStep, as before). */
export function cardForStep(action: string, args: Record<string, unknown>, say: string): { group: "alerts" | "answers"; card: Panel } | null {
  const op = String(args.op ?? "");
  const arg = String(args.arg ?? "");
  if (action === "camera" && op === "power") return { group: "alerts", card: cameraAlert(arg !== "off") };
  if (!say.trim() || failed(say)) return null;
  if ((action === "argus_mind" && (op === "weather" || op === "weathertomorrow")) || (action === "companion" && op === "weather")) return { group: "answers", card: weatherCard(say) };
  if (action === "argus_mind" && (op === "ask" || op === "fact")) return { group: "answers", card: answerCard(arg, say) };
  if (action === "argus_mind" && (op === "news" || op === "scores")) return { group: "answers", card: answerCard("", say, op === "news" ? "Headlines" : "Scores") };
  return null;
}

/** "Show sample cards" on the Companion page: one of each look (each fades in 12 s). */
export function sampleCards(now: number): Panel[] {
  const t = (p: Panel): Panel => ({ ...p, id: `sample-${p.id}`, ttlMs: 12_000 });
  return [
    t(welcomeCard("Welcome home, sir.", new Date(now), null)),
    t(nowPlayingCard("Sample song", 12, 33, 60, false)),
    t(timerCard("timer", "5 minutes timer", now + 300_000, false)),
    t(answerCard("What is the speed of light?", "About 300,000 kilometers per second.")),
    t(alertCard("sample", "Download finished", "Sample download is done.", "info", "downloads")),
  ];
}
