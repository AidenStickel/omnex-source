// Memory of you, part 1: your routine (owner's 7th answer, 2026-12-26). Plain day logs kept 8 weeks and simple
// rolling stats over them, no AI: when you usually sit down, when you take breaks, the music you play at each time
// of day, the days you usually play games and your usual focus hours. CRT Bot uses them to time greetings ("you're
// early today"), offer your usual music and stay quiet at your focus times. Pure: tests/ui/companionMemory.test.mjs.

export interface Day {
  /** Weekday, 0 = Sunday. */
  wd: number;
  /** Minute of the day you first sat down (camera or PC activity), or null. */
  start: number | null;
  /** Minute of the day you were last seen. */
  end: number | null;
  /** Minute of the day each break began (away 5 minutes to 3 hours). */
  breaks: number[];
  /** Game sessions (camera games and full-screen PC games). */
  games: number;
  /** Hour → minutes in focus mode or a focus timer. */
  focus: Record<string, number>;
  /** Hour → active minutes (the chart). */
  active: Record<string, number>;
  /** Songs that played, with the hour (at most 40 a day). */
  songs: { h: number; t: string }[];
}

export interface Routine {
  days: Record<string, Day>;
}

export const KEEP_DAYS = 56;
/** Stats look this far back. */
export const LOOK_DAYS = 28;
/** Away this long counts as a break (shorter is a glance away), up to 3 hours (longer is a new session). */
export const BREAK_MIN_MS = 5 * 60000;
export const BREAK_MAX_MS = 3 * 3600000;
/** Enough days before a "usual" counts. */
export const MIN_DAYS = 3;

export const emptyRoutine = (): Routine => ({ days: {} });
const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
const newDay = (d: Date): Day => ({ wd: d.getDay(), start: null, end: null, breaks: [], games: 0, focus: {}, active: {}, songs: [] });

function today(r: Routine, d: Date): Day {
  const k = dayKey(d);
  return (r.days[k] ??= newDay(d));
}

/** You're active now (a camera arrival or PC input this minute). Returns true when it's the day's first sit-down. */
export function noteActive(r: Routine, now: Date, minutes = 1): boolean {
  const day = today(r, now);
  const m = minuteOf(now);
  const first = day.start === null;
  if (first) day.start = m;
  day.end = m;
  const h = String(now.getHours());
  day.active[h] = Math.min(60, (day.active[h] ?? 0) + minutes);
  return first;
}

/** You came back after being away since `leftAt`. A break of 5 minutes to 3 hours on the same day is kept. */
export function noteBack(r: Routine, now: Date, leftAt: Date | null): { first: boolean; breakMin: number | null } {
  const first = noteActive(r, now, 0);
  if (!leftAt || first || dayKey(leftAt) !== dayKey(now)) return { first, breakMin: null };
  const away = now.getTime() - leftAt.getTime();
  if (away < BREAK_MIN_MS || away > BREAK_MAX_MS) return { first, breakMin: null };
  const b = minuteOf(leftAt);
  today(r, now).breaks.push(b);
  return { first, breakMin: b };
}

export function noteSong(r: Routine, now: Date, title: string) {
  const t = title.trim().slice(0, 120);
  if (!t) return;
  const day = today(r, now);
  if (day.songs[day.songs.length - 1]?.t === t) return;
  day.songs.push({ h: now.getHours(), t });
  if (day.songs.length > 40) day.songs.shift();
}

export function noteGame(r: Routine, now: Date) {
  today(r, now).games++;
}

export function noteFocus(r: Routine, now: Date, minutes = 1) {
  const day = today(r, now);
  const h = String(now.getHours());
  day.focus[h] = Math.min(60, (day.focus[h] ?? 0) + minutes);
}

/** Drops days older than 8 weeks. */
export function prune(r: Routine, now: Date, keep = KEEP_DAYS) {
  const cut = dayKey(new Date(now.getTime() - keep * 86400000));
  for (const k of Object.keys(r.days)) if (k < cut) delete r.days[k];
}

/** Earlier days within the look-back (today left out, so today never decides its own "usual"). */
export function pastDays(r: Routine, now: Date, look = LOOK_DAYS): Day[] {
  const t = dayKey(now);
  const cut = dayKey(new Date(now.getTime() - look * 86400000));
  return Object.keys(r.days).filter((k) => k < t && k >= cut).sort().map((k) => r.days[k]);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

export interface Usual {
  /** Minute of the day. */
  min: number;
  /** Days it's based on. */
  n: number;
  /** How much it varies (median distance from the usual, minutes). */
  spread: number;
  /** Based on this weekday only. */
  weekday: boolean;
}

/** Your usual start: the median over the same weekday when 3+ are known, else over every day (3+). */
export function usualStart(r: Routine, now: Date): Usual | null {
  const days = pastDays(r, now).filter((d) => d.start !== null);
  const same = days.filter((d) => d.wd === now.getDay());
  const use = same.length >= MIN_DAYS ? same : days;
  if (use.length < MIN_DAYS) return null;
  const xs = use.map((d) => d.start as number);
  const min = median(xs);
  return { min, n: xs.length, spread: median(xs.map((x) => Math.abs(x - min))), weekday: use === same };
}

/** Average active minutes per hour over the past days (24 numbers, for the chart). */
export function activeByHour(r: Routine, now: Date): number[] {
  const days = pastDays(r, now).filter((d) => d.start !== null);
  const out = new Array(24).fill(0);
  for (const d of days) for (const [h, m] of Object.entries(d.active)) out[Number(h)] += m;
  return out.map((v) => (days.length ? Math.round(v / days.length) : 0));
}

/** Hours you usually start a break: on 40%+ of the days (and 3+ times). */
export function usualBreaks(r: Routine, now: Date): number[] {
  const days = pastDays(r, now).filter((d) => d.start !== null);
  const count = new Array(24).fill(0);
  for (const d of days) for (const h of new Set(d.breaks.map((b) => Math.floor(b / 60)))) count[h]++;
  const need = Math.max(MIN_DAYS, Math.ceil(days.length * 0.4));
  return count.map((c, h) => (c >= need ? h : -1)).filter((h) => h >= 0);
}

export type Band = "morning" | "afternoon" | "evening" | "night";
export const bandOf = (h: number): Band => (h >= 5 && h < 12 ? "morning" : h >= 12 && h < 17 ? "afternoon" : h >= 17 && h < 22 ? "evening" : "night");

const GENRES: [RegExp, string][] = [
  [/\blo-?\s?fi\b/i, "lo-fi"], [/\bchillhop\b/i, "chillhop"], [/\bsynthwave\b/i, "synthwave"], [/\bjazz\b/i, "jazz"],
  [/\bclassical\b|\bmozart\b|\bbach\b|\bchopin\b|\bbeethoven\b/i, "classical music"], [/\bambient\b/i, "ambient music"],
  [/\bpiano\b/i, "piano music"], [/\bmetal\b/i, "metal"], [/\bk-?pop\b/i, "K-pop"], [/\bedm\b|\btechno\b|\bhouse mix\b/i, "electronic music"],
];

/** What a song counts as: a style when the title names one ("lo-fi"), else its artist, else the title. */
export function musicLabel(title: string): string {
  for (const [re, label] of GENRES) if (re.test(title)) return label;
  const artist = title.split(/\s+[-–—]\s+/)[0]?.trim();
  return (artist && artist !== title ? artist : title).slice(0, 40);
}

/** Your usual music for a time of day: played on 2+ days and 3+ times, the most played label. */
export function usualMusic(r: Routine, now: Date, band: Band = bandOf(now.getHours())): string | null {
  const plays = new Map<string, { n: number; days: number }>();
  for (const d of pastDays(r, now)) {
    const seen = new Set<string>();
    for (const s of d.songs) {
      if (bandOf(s.h) !== band) continue;
      const l = musicLabel(s.t);
      const p = plays.get(l) ?? { n: 0, days: 0 };
      p.n++;
      if (!seen.has(l)) (p.days++, seen.add(l));
      plays.set(l, p);
    }
  }
  let best: [string, number] | null = null;
  for (const [l, p] of plays) if (p.days >= 2 && p.n >= 3 && (!best || p.n > best[1])) best = [l, p.n];
  return best?.[0] ?? null;
}

/** Weekdays you usually play games: played on half or more of those days seen (and 2+ times). */
export function gameDays(r: Routine, now: Date): number[] {
  const seen = new Array(7).fill(0);
  const played = new Array(7).fill(0);
  for (const d of pastDays(r, now, KEEP_DAYS)) {
    if (d.start === null) continue;
    seen[d.wd]++;
    if (d.games > 0) played[d.wd]++;
  }
  return seen.map((s, wd) => (played[wd] >= 2 && played[wd] / s >= 0.5 ? wd : -1)).filter((wd) => wd >= 0);
}

/** Hours you usually focus: 20+ focus minutes on half or more of the days (3+ days; same weekday when known). */
export function focusHours(r: Routine, now: Date): number[] {
  const days = pastDays(r, now).filter((d) => d.start !== null);
  const same = days.filter((d) => d.wd === now.getDay());
  const use = same.length >= MIN_DAYS ? same : days;
  if (use.length < MIN_DAYS) return [];
  const out: number[] = [];
  for (let h = 0; h < 24; h++) if (use.filter((d) => (d.focus[String(h)] ?? 0) >= 20).length >= Math.ceil(use.length / 2)) out.push(h);
  return out;
}

export const inFocusTime = (r: Routine, now: Date) => focusHours(r, now).includes(now.getHours());

// ---------- words ----------

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const clockOf = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ""} ${h < 12 ? "AM" : "PM"}`;
};
const hourWord = (h: number) => clockOf(h * 60);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export type UsualWhat = "start" | "break" | "music" | "games" | "focus" | "all";

const WHAT: [RegExp, UsualWhat][] = [
  [/start|sit down|get here|begin|wake|log ?on|arrive|time/, "start"],
  [/break|lunch|rest|pause/, "break"],
  [/music|song|listen|playlist|tunes/, "music"],
  [/game|gaming|play/, "games"],
  [/focus|work|concentrate/, "focus"],
];
/** "What's my usual start time / music / break …" → what to answer. */
export const usualWhat = (w: string): UsualWhat => WHAT.find(([re]) => re.test(w))?.[1] ?? "all";

/** "What's my usual …" in words; "" when there isn't enough yet. */
export function usualLine(r: Routine, now: Date, what: UsualWhat): string {
  const parts: string[] = [];
  const want = (w: UsualWhat) => what === "all" || what === w;
  if (want("start")) {
    const u = usualStart(r, now);
    if (u) parts.push(`You usually sit down around ${clockOf(u.min)}${u.weekday ? ` on ${WD[now.getDay()]}s` : ""}.`);
  }
  if (want("break")) {
    const b = usualBreaks(r, now);
    if (b.length) parts.push(`You usually take a break around ${list(b.map(hourWord))}.`);
  }
  if (want("music")) {
    const bands: Band[] = what === "music" ? ["morning", "afternoon", "evening", "night"] : [bandOf(now.getHours())];
    const m = bands.map((b) => [b, usualMusic(r, now, b)] as const).filter(([, l]) => l);
    if (m.length) parts.push(m.map(([b, l]) => `${b === "night" ? "At night" : `In the ${b}`} you usually play ${l}.`).join(" "));
  }
  if (want("games")) {
    const g = gameDays(r, now);
    if (g.length) parts.push(`You usually play games on ${list(g.map((d) => `${WD[d]}s`))}.`);
  }
  if (want("focus")) {
    const f = focusHours(r, now);
    if (f.length) parts.push(`You usually focus around ${list(f.map(hourWord))}.`);
  }
  return parts.join(" ");
}

// ---------- greetings and offers ----------

export type Remark = "early" | "late" | null;

/** The first sit-down of the day against your usual start: early (45+ min before), late (60+ min after), or nothing. */
export function startRemark(r: Routine, now: Date): Remark {
  const u = usualStart(r, now);
  if (!u) return null;
  const diff = minuteOf(now) - u.min;
  if (diff <= -Math.max(45, 2 * u.spread)) return "early";
  if (diff >= Math.max(60, 2 * u.spread)) return "late";
  return null;
}

const EARLY = ["You're early today!", "Early start today!", "Up and at it early today."];
const LATE = ["Later start than usual today.", "A late start today. No rush.", "There you are! Later than usual today."];

export interface GreetPlan {
  remark: Remark;
  /** The routine part of the greeting ("" = none). */
  line: string;
  /** "Want your usual lo-fi?" ("" = none), and the music it offers. */
  offer: string;
  music: string | null;
  /** What to remember so the same offer isn't made twice: "day|band". */
  offered: string | null;
}

/** What a greeting adds: a remark on the first sit-down of the day, and the usual music for this time of day when
 *  nothing plays (once per day and time of day). Silent at your focus times when that setting is on. */
export function greetPlan(r: Routine, now: Date, c: { first: boolean; playing: boolean; offeredBefore: string[]; greet: boolean; suggest: boolean; focusQuiet: boolean }): GreetPlan {
  const out: GreetPlan = { remark: null, line: "", offer: "", music: null, offered: null };
  if (c.focusQuiet && inFocusTime(r, now)) return out;
  if (c.greet && c.first) {
    out.remark = startRemark(r, now);
    const pool = out.remark === "early" ? EARLY : out.remark === "late" ? LATE : [];
    if (pool.length) out.line = pool[now.getDate() % pool.length];
  }
  const tag = `${dayKey(now)}|${bandOf(now.getHours())}`;
  if (c.suggest && !c.playing && !c.offeredBefore.includes(tag)) {
    const m = usualMusic(r, now);
    if (m) Object.assign(out, { offer: `Want your usual ${m}?`, music: m, offered: tag });
  }
  return out;
}
