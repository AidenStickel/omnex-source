// Argus's private day log, the questions (owner's answer 14, 2026-12-27; spec 2026-12-27-jarvis-next.md): "What did I
// work on Tuesday?", "When did I last play Stalker?", "How long did I game this week?". The log itself lives in Rust
// (src-tauri/src/argus/daylog.rs, this PC only, never synced); this reads which day or days a question means and
// words the answer from the sums, with plain code (no AI, zero tokens). Weeks start on Monday.
// Pure: tests in tests/ui/argusAware.test.mjs.

export interface Total { name: string; secs: number }
export interface Summary { from: string; to: string; totalSecs: number; apps: Total[]; projects: Total[]; games: Total[]; days: Total[] }
export interface Last { kind: "game" | "project" | "app"; name: string; day: string; at: number; secs: number }

export type DayAsk =
  | { kind: "day"; from: string; to: string; label: string }
  | { kind: "range"; from: string; to: string; label: string; focus: "games" | "work" | "all"; game?: string }
  | { kind: "last"; what: string; as?: "game" | "project" | "app" };

const DAY = 86_400_000;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "2026-12-27" for a local time. */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const midnight = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const addDays = (t: number, n: number) => {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
};
const longDate = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "long", day: "numeric" });

/** One day a phrase means: today, yesterday, "3 days ago", "Tuesday" / "last Tuesday", "December 20", "12/20". */
export function dayFromWords(text: string, now: number): { day: string; label: string } | null {
  const t = ` ${text.toLowerCase().replace(/[?.!,]/g, " ").replace(/\s+/g, " ")} `;
  const today = midnight(now);
  if (/ (the )?day before yesterday /.test(t)) return { day: dayKey(addDays(today, -2)), label: "the day before yesterday" };
  if (/ yesterday /.test(t)) return { day: dayKey(addDays(today, -1)), label: "yesterday" };
  if (/ today | so far /.test(t)) return { day: dayKey(today), label: "today" };
  const ago = t.match(/ (\d{1,2}|one|two|three|four|five|six) days? ago /);
  if (ago) {
    const n = Number(ago[1]) || ["", "one", "two", "three", "four", "five", "six"].indexOf(ago[1]);
    return { day: dayKey(addDays(today, -n)), label: `${n} day${n === 1 ? "" : "s"} ago` };
  }
  const wd = t.match(new RegExp(` (last |this |on |on last )?(${WEEKDAYS.join("|")}) `));
  if (wd) {
    const want = WEEKDAYS.indexOf(wd[2]);
    let back = (new Date(today).getDay() - want + 7) % 7;
    if (/last/.test(wd[1] ?? "") && back === 0) back = 7;
    const d = addDays(today, -back);
    return { day: dayKey(d), label: back === 0 ? "today" : `on ${wd[2][0].toUpperCase()}${wd[2].slice(1)}` };
  }
  const md = t.match(new RegExp(` (?:on )?(${MONTHS.join("|")}) (\\d{1,2})(?:st|nd|rd|th)? `)) ?? t.match(/ (?:on )?(\d{1,2})\/(\d{1,2}) /);
  if (md) {
    const month = Number.isNaN(Number(md[1])) ? MONTHS.indexOf(md[1]) : Number(md[1]) - 1;
    let d = new Date(new Date(today).getFullYear(), month, Number(md[2])).getTime();
    if (d > today) d = new Date(new Date(today).getFullYear() - 1, month, Number(md[2])).getTime();
    return { day: dayKey(d), label: `on ${longDate(d)}` };
  }
  return null;
}

/** A span of days: this week / last week (Monday to Sunday), this month, the last 7 days; else one day. */
export function rangeFromWords(text: string, now: number): { from: string; to: string; label: string } | null {
  const t = text.toLowerCase();
  const today = midnight(now);
  const monday = addDays(today, -((new Date(today).getDay() + 6) % 7));
  if (/\blast week\b/.test(t)) return { from: dayKey(addDays(monday, -7)), to: dayKey(addDays(monday, -1)), label: "last week" };
  if (/\b(this|the) week\b|\bso far this week\b/.test(t)) return { from: dayKey(monday), to: dayKey(today), label: "this week" };
  if (/\b(past|last) (7|seven) days\b/.test(t)) return { from: dayKey(addDays(today, -6)), to: dayKey(today), label: "in the last seven days" };
  if (/\bthis month\b/.test(t)) {
    const first = new Date(today);
    first.setDate(1);
    return { from: dayKey(first.getTime()), to: dayKey(today), label: "this month" };
  }
  const d = dayFromWords(text, now);
  return d ? { from: d.day, to: d.day, label: d.label } : null;
}

const clean = (s: string) => s.replace(/[?.!]+$/, "").replace(/^(the|my) /, "").trim();
const TIME_WORDS = /\s+(today|yesterday|this week|last week|this month|so far|on \w+day|last \w+day|\w+day|in the last seven days)$/;

/** Which question about the day this is, or null. */
export function parseDayAsk(text: string, now: number): DayAsk | null {
  const t = text.toLowerCase().replace(/[?!]/g, "").replace(/\s+/g, " ").trim();
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^when (?:did i last|was the last time i) (play(?:ed)?|work(?:ed)? on|use[d]?|open(?:ed)?|code[d]? on) (.+)$/))) {
    const what = clean(m[2]);
    if (!what) return null;
    return { kind: "last", what, as: /^play/.test(m[1]) ? "game" : /work|code/.test(m[1]) ? "project" : undefined };
  }
  if ((m = t.match(/^how (?:long|much|many hours) did i play (.+)$/)) && !/^(games?|video games)\b/.test(m[1])) {
    const rest = m[1];
    const r = rangeFromWords(rest, now) ?? rangeFromWords("today", now)!;
    const game = clean(rest.replace(TIME_WORDS, ""));
    return game ? { kind: "range", ...r, focus: "games", game } : null;
  }
  if ((m = t.match(/^how (?:long|much|many hours) (?:did i|have i) (?:game|gamed|play games|play video games|spend gaming|been gaming|play)\b(.*)$/))) {
    return { kind: "range", ...(rangeFromWords(m[1], now) ?? rangeFromWords("today", now)!), focus: "games" };
  }
  if ((m = t.match(/^how (?:long|much|many hours) (?:did i|have i) (?:work|worked|code|coded|spend working|been working)\b(.*)$/))) {
    return { kind: "range", ...(rangeFromWords(m[1], now) ?? rangeFromWords("today", now)!), focus: "work" };
  }
  if ((m = t.match(/^how (?:long|much time) (?:was i|have i been|did i spend|did i use) on (?:the|my) (?:pc|computer)\b(.*)$/))) {
    return { kind: "range", ...(rangeFromWords(m[1], now) ?? rangeFromWords("today", now)!), focus: "all" };
  }
  if ((m = t.match(/^what (?:did i|have i) (?:work on|worked on|do|done|get done|been doing|been working on)(?: on (?:my|the) (?:pc|computer))?\b(.*)$/))) {
    const r = rangeFromWords(m[1], now) ?? rangeFromWords("today", now)!;
    return r.from === r.to ? { kind: "day", ...r } : { kind: "range", ...r, focus: "all" };
  }
  return null;
}

// ---------------------------------------------------------------- answers

/** "3 hours 10 minutes", "45 minutes", "under a minute". */
export function span(secs: number): string {
  const m = Math.round(secs / 60);
  if (m < 1) return "under a minute";
  const h = Math.floor(m / 60);
  const r = m % 60;
  const w = (n: number, u: string) => `${n} ${u}${n === 1 ? "" : "s"}`;
  return h ? (r ? `${w(h, "hour")} ${w(r, "minute")}` : w(h, "hour")) : w(r, "minute");
}

const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "today at 9:40 PM", "yesterday at 9:40 PM", "on Tuesday at 9:40 PM", "on December 20". */
export function whenWords(at: number, now: number): string {
  const days = Math.round((midnight(now) - midnight(at)) / DAY);
  const clock = new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (days <= 0) return `today at ${clock}`;
  if (days === 1) return `yesterday at ${clock}`;
  if (days < 7) return `on ${new Date(at).toLocaleDateString("en-US", { weekday: "long" })} at ${clock}`;
  return `on ${longDate(at)}`;
}

/** "What did I work on Tuesday?": time on the PC, the projects, the main programs, the games, and the talks. */
export function dayAnswer(s: Summary, label: string, talks: number, to: string): string {
  if (s.totalSecs < 60) return `I don't have anything in your day log for ${label.replace(/^on /, "")}${to}.`;
  const out = [`${cap(label)} you were on the PC for ${span(s.totalSecs)}.`];
  const proj = s.projects.filter((p) => p.secs >= 60).slice(0, 3);
  if (proj.length) out.push(`You worked on ${list(proj.map((p) => `${p.name} (${span(p.secs)})`))}.`);
  const apps = s.apps.filter((a) => a.secs >= 60).slice(0, 2);
  if (apps.length) out.push(`Mostly in ${list(apps.map((a) => a.name))}.`);
  const games = s.games.filter((g) => g.secs >= 60).slice(0, 2);
  if (games.length) out.push(`You played ${list(games.map((g) => `${g.name} for ${span(g.secs)}`))}.`);
  if (talks > 0) out.push(`We talked ${talks === 1 ? "once" : `${talks} times`}.`);
  return out.join(" ");
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** "How long did I game this week?" / "How long did I play Stalker this week?" / work / time on the PC. */
export function rangeAnswer(s: Summary, ask: Extract<DayAsk, { kind: "range" }>, to: string): string {
  const label = ask.label;
  if (ask.focus === "games") {
    if (ask.game) {
      const q = squash(ask.game);
      const g = s.games.find((x) => squash(x.name).includes(q) || (squash(x.name).length >= 4 && q.includes(squash(x.name))));
      return g && g.secs >= 60 ? `You played ${g.name} for ${span(g.secs)} ${label}.` : `You didn't play ${ask.game} ${label}${to}.`;
    }
    const total = s.games.reduce((a, g) => a + g.secs, 0);
    if (total < 60) return `You didn't game ${label}${to}.`;
    const top = s.games.filter((g) => g.secs >= 60).slice(0, 3).map((g) => `${g.name}, ${span(g.secs)}`);
    return `You gamed ${span(total)} ${label}${top.length > 1 ? `: ${list(top)}` : `, all of it ${s.games[0].name}`}.`;
  }
  if (ask.focus === "work") {
    const total = s.projects.reduce((a, p) => a + p.secs, 0);
    if (total < 60) return `I didn't see any project work ${label}${to}.`;
    return `You worked on projects for ${span(total)} ${label}: ${list(s.projects.filter((p) => p.secs >= 60).slice(0, 3).map((p) => `${p.name}, ${span(p.secs)}`))}.`;
  }
  if (s.totalSecs < 60) return `I don't have anything in your day log ${label}${to}.`;
  const apps = s.apps.filter((a) => a.secs >= 60).slice(0, 3).map((a) => a.name);
  const proj = s.projects.filter((p) => p.secs >= 60).slice(0, 3).map((p) => p.name);
  return `You were on the PC for ${span(s.totalSecs)} ${label}${proj.length ? `, working on ${list(proj)}` : ""}${apps.length ? `, mostly in ${list(apps)}` : ""}.`;
}

/** "When did I last play Stalker?" */
export function lastAnswer(l: Last | null, what: string, now: number, to: string): string {
  if (!l) return `I don't see ${what} in your day log${to}.`;
  const when = whenWords(l.at, now);
  if (l.kind === "game") return `You last played ${l.name} ${when}, for ${span(l.secs)} that day.`;
  if (l.kind === "project") return `You last worked on ${l.name} ${when}.`;
  return `You last used ${l.name} ${when}.`;
}
