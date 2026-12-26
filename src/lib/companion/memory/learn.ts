// Memory of you (main window, loaded with the companion's voice bridge): learns your routine and keeps moments.
// Once a minute it notes whether you're at the PC (keyboard and mouse, or the camera's arrive / leave), what music
// plays, full-screen games and focus mode; the camera, the games, songs you liked and "remember that…" arrive as
// signals (memBus.ts). Now and then it brings a moment up, offers a due review quiz, and adds to the camera greeting
// ("You're early today! Want your usual lo-fi?"). Everything stays in this PC's local storage; with "Sync my memory"
// on, a copy rides along in the synced settings. Quiet hours, modes, full screen and your focus times keep him quiet.
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { quietNow } from "../../voice/v3/quiet";
import { bubble, loadCompanion, refreshFollow, voiceCtl } from "../cmdKit";
import { live } from "../live";
import { onMem, type MemSignal } from "../memBus";
import { decodeCompanion, type CompanionSettings } from "../settings";
import { decodePlus } from "../../camera/plus";
import { chatterAloud, talkLevel } from "../talk";
import { addMoment, dayStreak, gameMoments, mentionLine, moodMoment, noteMention, pickMention, STREAK_MARKS, toYou, type Moment } from "./moments";
import { dayKey, greetPlan, inFocusTime, noteActive, noteBack, noteFocus, noteGame, noteSong, usualBreaks } from "./routine";
import { emptyMem, MEM_KEY, MEM_SYNC_SETTING, mergeMem, parseMem, serializeMem, type MemData } from "./store";

/** Seen at the PC: input within this many seconds. */
const ACTIVE_SECS = 120;
/** Away this long (no input, no face) before coming back counts as sitting down again. */
const AWAY_MS = 5 * 60000;
const WIPED_KEY = "omnex.companion.memoryWiped";
export const MEM_CHANGED = "omnex:companion-memory";

let mem: MemData = emptyMem();
let loaded = false;
let dirty = false;
let timer = 0;
let un: (() => void) | null = null;
let s: CompanionSettings | null = null;
let lastActive = 0;
let lastSongCheck = 0;
let lastSong = "";
let pcGame: { since: number; seen: number } | null = null;
let lastSync = 0;
/** The latest sit-down (for the greeting): when, and whether it was the day's first. */
let arrival: { at: number; first: boolean } | null = null;
let lastGreet = 0;
/** When this stretch at the PC began (for the usual-break nudge). */
let activeSince = 0;
/** The camera's private mood log is on (moods may be remembered and brought up). */
let moodOn = false;

const store = () => (typeof localStorage === "undefined" ? null : localStorage);
const changed = () => {
  dirty = true;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MEM_CHANGED));
};

/** The memory as kept now (the Memory card reads it). */
export function memNow(): MemData {
  if (!loaded) load();
  return mem;
}

function load() {
  mem = parseMem(store()?.getItem(MEM_KEY));
  loaded = true;
}

export function saveNow() {
  if (!loaded) return;
  try {
    store()?.setItem(MEM_KEY, serializeMem(mem, Date.now()));
    dirty = false;
  } catch {
    // storage full or private mode: kept until Omnex closes
  }
}

/** Replaces the memory (the Memory card's delete buttons) and saves. */
export function setMem(f: (m: MemData) => MemData) {
  if (!loaded) load();
  mem = f(mem);
  changed();
  saveNow();
}

/** Forget everything: routine, moments and the synced copy. Omnex's shared memory isn't touched. */
export async function wipeMem() {
  mem = emptyMem();
  loaded = true;
  try {
    store()?.setItem(WIPED_KEY, String(Date.now()));
  } catch {
    // private mode
  }
  changed();
  saveNow();
  await api.settingsSet(MEM_SYNC_SETTING, "").catch(() => {});
}

/** A moment, when moments are on (also used by lessons). */
export function remember(m: Omit<Moment, "id" | "mentions" | "lastMention">) {
  if (s && !s.memMoments) return;
  if (!loaded) load();
  mem.moments = addMoment(mem.moments, m, Date.now());
  changed();
}

// ---------- signals ----------

function sitDown(now: number, leftAt: number | null): boolean {
  activeSince = now;
  const r = noteBack(mem.routine, new Date(now), leftAt ? new Date(leftAt) : null);
  if (r.first) {
    arrival = { at: now, first: true };
    streakMoment(now);
  } else arrival = { at: now, first: false };
  return r.first;
}

function onSignal(e: MemSignal) {
  if (!s) return;
  const now = e.at;
  const learn = s.memLearn;
  switch (e.kind) {
    case "presence":
      if (!learn) return;
      if (e.ev === "arrive") {
        const away = lastActive && now - lastActive >= AWAY_MS ? lastActive : null;
        sitDown(now, away);
        lastActive = now;
      } else lastActive = now;
      break;
    case "game:end":
      if (learn) noteGame(mem.routine, new Date(now));
      for (const m of gameMoments(e, now)) remember(m);
      break;
    case "song":
      if (e.liked) remember({ kind: "song", text: `you liked ${e.title}`, at: now, weight: 2, key: `song:${e.title.toLowerCase()}` });
      break;
    case "told":
      remember({ kind: "told", text: toYou(e.text), at: now, weight: 2, memId: e.memId, key: e.memId ? `told:${e.memId}` : undefined });
      break;
    case "forgot":
      mem.moments = mem.moments.filter((m) => m.memId !== e.memId);
      break;
    case "lesson":
      remember(e.guided ? { kind: "first", text: `you finished the “${e.title}” lesson`, at: now, weight: 2, key: `guided:${e.topic}` } : { kind: "lesson", text: `you learned about ${e.title}${e.of ? ` and got ${e.score} of ${e.of} on the quiz` : ""}`, at: now, weight: 3, key: `lesson:${e.topic}` });
      break;
    default:
      return;
  }
  changed();
}

function streakMoment(now: number) {
  const today = dayKey(new Date(now));
  const days = Object.entries(mem.routine.days).filter(([, d]) => d.start !== null).map(([k]) => k);
  const n = dayStreak(days, today);
  const tag = `${today}:${n}`;
  if (!STREAK_MARKS.includes(n) || mem.marks.includes(tag)) return;
  mem.marks = [...mem.marks, tag].slice(-50);
  remember({ kind: "streak", text: `you hung out with me ${n} days in a row`, at: now, weight: n >= 7 ? 4 : 3, key: `days:${n}:${today}` });
}

/** Yesterday's mood log (only with the camera's mood log on) as a moment, once a day. */
function moodCheck(now: number) {
  const y = dayKey(new Date(now - 86400000));
  if (!moodOn || mem.moodDays.includes(y)) return;
  mem.moodDays = [...mem.moodDays, y].slice(-30);
  try {
    const m = moodMoment(JSON.parse(store()?.getItem("omnex.camera.moodLog") ?? "{}")[y], new Date(`${y}T18:00:00`).getTime());
    if (m) remember(m);
  } catch {
    // no mood log
  }
}

// ---------- the minute tick ----------

async function tick() {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  s = decodeCompanion(raw);
  moodOn = decodePlus(raw).moodLog;
  const now = Date.now();
  if (!loaded) load();
  if (s.memLearn) {
    const sense = await invoke<{ idleSecs: number; game: boolean; fullscreen: boolean }>("companion_sense").catch(() => null);
    const active = !!sense && sense.idleSecs < ACTIVE_SECS;
    if (active) {
      const back = lastActive && now - lastActive >= AWAY_MS ? lastActive : null;
      const first = !lastActive || back ? sitDown(now, back) : false;
      noteActive(mem.routine, new Date(now));
      lastActive = now;
      if (first && s.memGreet) window.setTimeout(() => void pcGreeting(), 20000);
      if (live.mode === "focus") noteFocus(mem.routine, new Date(now));
      if (now - lastSongCheck > 60000) {
        lastSongCheck = now;
        const { nowPlaying } = await import("../../camera/botKit");
        const t = await nowPlaying().catch(() => "");
        if (t && t !== lastSong) noteSong(mem.routine, new Date(now), t);
        lastSong = t;
      }
      changed();
    }
    // A full-screen PC game for 5+ minutes is a game session.
    if (sense?.game) {
      pcGame ??= { since: now, seen: 0 };
      if (now - pcGame.since >= 5 * 60000 && !pcGame.seen) (pcGame.seen = 1), noteGame(mem.routine, new Date(now)), changed();
    } else if (pcGame && now - pcGame.since > 5 * 60000) pcGame = null;
    moodCheck(now);
  }
  if (lastActive && now - lastActive < ACTIVE_SECS * 1000) await maybeMention(now);
  if (dirty) saveNow();
  if (s.memSync && now - lastSync > 10 * 60000) {
    lastSync = now;
    await api.settingsSet(MEM_SYNC_SETTING, serializeMem(mem, now)).catch(() => {});
  }
}

/** He keeps quiet: quiet hours or muted, a mode, full screen or a game, a lesson, busy voice, or a focus time. */
async function quietWhy(): Promise<boolean> {
  if (!s || !live.on || quietNow() || live.mode === "focus" || live.mode === "game" || live.mode === "night" || live.lesson || live.game || live.tour) return true;
  if (s.memFocusQuiet && inFocusTime(mem.routine, new Date())) return true;
  const ph = (await voiceCtl()).ui.phase;
  if (!["wake", "asleep", "off"].includes(ph)) return true;
  const { currentGame } = await import("../../camera/games/host");
  return !!currentGame();
}

async function say(text: string) {
  bubble(text);
  live.lastSaid = text;
  if (chatterAloud()) await (await voiceCtl()).speak(text).catch(() => {});
}

/** One moment now and then (1 chance in 15 a minute, inside the day's budget), or a due review quiz once a day. */
async function maybeMention(now: number, force = false) {
  if (!s) return;
  const day = dayKey(new Date(now));
  // Your usual break time and 45+ minutes at the PC: a stretch offer (once a day; yes starts the stretch lesson).
  if (s.memSuggest && s.memLearn && !mem.offered.includes(`break|${day}`) && activeSince && now - activeSince >= 45 * 60000 && usualBreaks(mem.routine, new Date(now)).includes(new Date(now).getHours()) && !(await quietWhy())) {
    mem.offered = [...mem.offered, `break|${day}`].slice(-20);
    live.ask = { kind: "confirm", op: "memstretch", arg: "", until: now + 20000 };
    await refreshFollow(s);
    await say("It's about your usual break time. Want to do a quick stretch with me?");
    await listenForAnswer();
    return changed();
  }
  if ((!force && Math.random() > 1 / 15) || (await quietWhy())) return;
  if (s.lessonReview && !mem.offered.includes(`review|${day}`) && live.lessonsDue.length) {
    mem.offered = [...mem.offered, `review|${day}`].slice(-20);
    const topic = live.lessonsDue[0];
    live.ask = { kind: "confirm", op: "lessonreview", arg: topic, until: now + 20000 };
    await refreshFollow(s);
    await say(`It's time for a quick review of ${topic}. Want a short quiz?`);
    await listenForAnswer();
    return changed();
  }
  if (!s.memMoments) return;
  const m = pickMention(mem.moments, now, mem.budget, day, { often: s.memMention, talk: talkLevel(), moods: moodOn });
  if (!m) return;
  const r = noteMention(mem.moments, m.id, mem.budget, day, now);
  mem.moments = r.list;
  mem.budget = r.budget;
  live.lastMoment = { id: m.id, at: now };
  changed();
  await say(mentionLine(m, now));
}

async function listenForAnswer() {
  const ctl = await voiceCtl();
  if (ctl.ui.phase === "wake" || ctl.ui.phase === "asleep") void ctl.idle(true, "Yes or no?");
}

// ---------- greetings ----------

/** What the greeting adds now: the routine remark, the usual music offer, else maybe a moment. Sets up the yes /
 *  no for the offer. Called by the camera greeting (camera/actions.ts) and the keyboard-and-mouse one below. */
export async function memGreeting(): Promise<string> {
  s ??= await loadCompanion();
  if (!loaded) load();
  const now = Date.now();
  lastGreet = now;
  if (!s.memLearn && !s.memMoments) return "";
  const first = !!arrival && now - arrival.at < 60000 && arrival.first;
  const { nowPlaying } = await import("../../camera/botKit");
  const playing = !!(await nowPlaying().catch(() => ""));
  const p = greetPlan(mem.routine, new Date(now), { first, playing, offeredBefore: mem.offered, greet: s.memGreet && s.memLearn, suggest: s.memSuggest && s.memLearn, focusQuiet: s.memFocusQuiet });
  const parts = [p.line];
  if (p.offer && p.music && p.offered) {
    mem.offered = [...mem.offered, p.offered].slice(-20);
    live.ask = { kind: "confirm", op: "memmusic", arg: p.music, until: now + 25000 };
    parts.push(p.offer);
    void refreshFollow(s).then(listenForAnswer);
  } else if (s.memMoments && !(s.memFocusQuiet && inFocusTime(mem.routine, new Date(now)))) {
    const day = dayKey(new Date(now));
    const m = pickMention(mem.moments, now, mem.budget, day, { often: s.memMention, talk: talkLevel(), moods: moodOn });
    if (m) {
      const r = noteMention(mem.moments, m.id, mem.budget, day, now);
      mem.moments = r.list;
      mem.budget = r.budget;
      live.lastMoment = { id: m.id, at: now };
      parts.push(mentionLine(m, now));
    }
  }
  changed();
  return parts.filter(Boolean).join(" ");
}

/** The first sit-down of the day without a camera greeting (keyboard and mouse): a short hello with the extras. */
async function pcGreeting() {
  if (Date.now() - lastGreet < 10 * 60000 || (await quietWhy())) return;
  const extra = await memGreeting();
  if (!extra) return;
  const { hello } = await import("../../camera/meaning");
  await say(`${hello()} ${extra}`);
}

// ---------- start and stop ----------

export function startLearn() {
  if (timer) return;
  if (!loaded) load();
  void loadCompanion().then(async (c) => {
    s = c;
    if (c.memSync) {
      const raw = (await api.settingsAll().catch(() => ({}) as Record<string, string>))[MEM_SYNC_SETTING];
      if (raw) {
        mem = mergeMem(mem, parseMem(raw), Number(store()?.getItem(WIPED_KEY)) || 0);
        changed();
      }
    }
    un = onMem(onSignal, true);
  });
  void import("../lessons/progress").then((m) => m.refreshLive()).catch(() => {});
  timer = window.setInterval(() => void tick().catch(() => {}), 60000);
  window.setTimeout(() => void tick().catch(() => {}), 5000);
}

export function stopLearn() {
  window.clearInterval(timer);
  timer = 0;
  un?.();
  un = null;
  if (dirty) saveNow();
}
