// Argus Mind calendar (answer 10): reads the owner's calendar feed (.ics address from Google, iCloud, Outlook…),
// keeps events Argus adds by voice on this PC, and reminds before each one. All plain code: an iCalendar reader
// (with daily / weekly / monthly / yearly repeats), "tomorrow at 3 pm" reading, and the spoken agenda.
// Tests: tests/ui/argusMindInbox.test.mjs.

export interface CalEvent { id: string; title: string; start: number; end: number; allDay: boolean; where: string; local?: boolean }

const DAY = 86_400_000;

/** "20261227T150000Z", "20261227T150000" (local), "20261227" (all day) → ms. */
export function icsTime(v: string): { at: number; allDay: boolean } | null {
  const m = v.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [y, mo, d, h, mi, s, z] = [+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0, m[7]];
  if (!m[4]) return { at: new Date(y, mo, d).getTime(), allDay: true };
  return { at: z ? Date.UTC(y, mo, d, h, mi, s) : new Date(y, mo, d, h, mi, s).getTime(), allDay: false };
}

const unfold = (ics: string) => ics.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
const unesc = (s: string) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

interface Rule { freq: string; interval: number; count: number; until: number; byday: number[] }
const WD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
function rule(v: string): Rule | null {
  const p = Object.fromEntries(v.split(";").map((kv) => kv.split("=") as [string, string]));
  if (!/^(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(p.FREQ ?? "")) return null;
  return { freq: p.FREQ, interval: Math.max(1, Number(p.INTERVAL) || 1), count: Number(p.COUNT) || 0, until: p.UNTIL ? icsTime(p.UNTIL)?.at ?? 0 : 0, byday: (p.BYDAY ?? "").split(",").map((d) => WD.indexOf(d.slice(-2))).filter((d) => d >= 0) };
}

/** Each start of a repeating event inside [from, to) (at most 400 steps). */
function repeats(start: number, r: Rule, from: number, to: number): number[] {
  const out: number[] = [];
  const s = new Date(start);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const d = new Date(s);
    if (r.freq === "DAILY") d.setDate(s.getDate() + i * r.interval);
    else if (r.freq === "WEEKLY") d.setDate(s.getDate() + i * 7 * r.interval);
    else if (r.freq === "MONTHLY") d.setMonth(s.getMonth() + i * r.interval);
    else d.setFullYear(s.getFullYear() + i * r.interval);
    const days = r.freq === "WEEKLY" && r.byday.length ? r.byday.map((wd) => { const x = new Date(d); x.setDate(d.getDate() + ((wd - s.getDay() + 7) % 7)); return x.getTime(); }).sort((a, b) => a - b) : [d.getTime()];
    for (const t of days) {
      if (t < start) continue;
      if ((r.until && t > r.until) || (r.count && n >= r.count) || t >= to) return out;
      n++;
      if (t >= from) out.push(t);
    }
  }
  return out;
}

/** Events of an .ics feed that start in [from, to). */
export function parseIcs(ics: string, from: number, to: number): CalEvent[] {
  const out: CalEvent[] = [];
  for (const block of unfold(ics).split("BEGIN:VEVENT").slice(1)) {
    const body = block.split("END:VEVENT")[0];
    const f: Record<string, string> = {};
    for (const line of body.split("\n")) {
      const m = line.match(/^([A-Z-]+)(;[^:]*)?:(.*)$/);
      if (m && !(m[1] in f)) f[m[1]] = m[3];
    }
    if (/CANCELLED/i.test(f.STATUS ?? "")) continue;
    const st = icsTime(f.DTSTART ?? "");
    if (!st) continue;
    const en = icsTime(f.DTEND ?? "")?.at ?? st.at + (st.allDay ? DAY : 3_600_000);
    const len = Math.max(0, en - st.at);
    const r = f.RRULE ? rule(f.RRULE) : null;
    const starts = r ? repeats(st.at, r, from, to) : st.at >= from && st.at < to ? [st.at] : [];
    for (const s of starts) out.push({ id: `${f.UID ?? "e"}@${s}`, title: unesc(f.SUMMARY ?? "Busy"), start: s, end: s + len, allDay: st.allDay, where: unesc(f.LOCATION ?? "") });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------- "tomorrow at 3 pm"

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** A spoken date and time → ms, and the words left over (the title). Null when no day or time was said. */
export function parseWhen(text: string, now = Date.now()): { at: number; allDay: boolean; rest: string } | null {
  let t = ` ${text.toLowerCase()} `;
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  let day: Date | null = null;
  const take = (re: RegExp) => {
    const m = t.match(re);
    if (m) t = t.replace(m[0], " ");
    return m;
  };
  let m: RegExpMatchArray | null;
  if (take(/ (today|tonight) /)) day = new Date(base);
  else if (take(/ (tomorrow|tmrw) /)) day = new Date(base.getTime() + DAY);
  else if ((m = take(new RegExp(` (?:on |next |this )?(${DAYS.join("|")}) `)))) {
    day = new Date(base);
    const add = (DAYS.indexOf(m[1]) - base.getDay() + 7) % 7 || 7;
    day.setDate(base.getDate() + add);
  } else if ((m = take(new RegExp(` (?:on )?(${MONTHS.join("|")}) (\\d{1,2})(?:st|nd|rd|th)? `)))) {
    day = new Date(base.getFullYear(), MONTHS.indexOf(m[1]), +m[2]);
    if (day.getTime() < base.getTime()) day.setFullYear(day.getFullYear() + 1);
  } else if ((m = take(/ (?:on )?(\d{1,2})\/(\d{1,2}) /))) {
    day = new Date(base.getFullYear(), +m[1] - 1, +m[2]);
    if (day.getTime() < base.getTime()) day.setFullYear(day.getFullYear() + 1);
  }
  let hour: number | null = null;
  let min = 0;
  if (take(/ at noon | noon /)) hour = 12;
  else if (take(/ at midnight /)) hour = 0;
  else if ((m = take(/ at (\d{1,2})(?::(\d{2}))? ?(am|pm|a m|p m)? /))) {
    hour = +m[1] % 24;
    min = m[2] ? +m[2] : 0;
    const ap = m[3]?.replace(" ", "");
    if (ap === "pm" && hour < 12) hour += 12;
    if (ap === "am" && hour === 12) hour = 0;
    if (!ap && hour >= 1 && hour <= 7) hour += 12; // "at 3" means the afternoon
  }
  if (!day && hour === null) return null;
  const d = day ?? new Date(base);
  if (hour !== null) d.setHours(hour, min, 0, 0);
  if (!day && d.getTime() <= now) d.setDate(d.getDate() + 1);
  const rest = t.replace(/\b(add|put|to|on|in|into|my|the|calendar|schedule|an?|event|for)\b/g, " ").replace(/\s+/g, " ").trim();
  return { at: d.getTime(), allDay: hour === null, rest };
}

// ---------------------------------------------------------------- spoken agenda and reminders

const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** The days someone means: today, tomorrow, "friday" (the next one, or today), "this weekend", "this week". Times left
 *  today only, unless `wholeDay`. */
export function dayRange(when: string, now = Date.now(), wholeDay = false): { from: number; to: number; label: string } {
  const at = (days: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); };
  const today = new Date(now).getDay();
  const w = when.toLowerCase();
  if (/tomorrow/.test(w)) return { from: at(1), to: at(2), label: "tomorrow" };
  if (/weekend/.test(w)) { const sat = today === 0 ? -1 : 6 - today; return { from: Math.max(at(sat), wholeDay ? 0 : now), to: at(sat + 2), label: "this weekend" }; }
  if (/week/.test(w)) return { from: wholeDay ? at(0) : now, to: at(7), label: "this week" };
  const i = WEEK.findIndex((d) => w.includes(d));
  const gap = i < 0 ? 0 : (i - today + 7) % 7;
  if (gap) return { from: at(gap), to: at(gap + 1), label: `${WEEK[i][0].toUpperCase()}${WEEK[i].slice(1)}` };
  return { from: wholeDay ? at(0) : now, to: at(1), label: "today" };
}

/** For answering "am I free at 4": every event with when it ends, also ones going on now. */
export function busyLine(events: CalEvent[], label: string): string {
  if (!events.length) return `Nothing on your calendar ${label}.`;
  return `${label[0].toUpperCase()}${label.slice(1)}: ${events.slice(0, 12).map((e) => `${e.allDay ? "all day" : `${clock(e.start)} to ${clock(Math.max(e.end, e.start + 60_000))}`}, ${e.title}`).join("; ")}${events.length > 12 ? "; and more" : ""}.`;
}

export function agendaLine(events: CalEvent[], label: string): string {
  if (!events.length) return `Nothing on your calendar ${label}.`;
  const parts = events.slice(0, 5).map((e) => `${e.allDay ? "all day" : clock(e.start)}, ${e.title}${e.where ? ` at ${e.where}` : ""}`);
  return `${label[0].toUpperCase()}${label.slice(1)} you have ${events.length} event${events.length === 1 ? "" : "s"}: ${parts.join("; ")}${events.length > 5 ? `; and ${events.length - 5} more` : ""}.`;
}

/** Events whose reminder time has come (and that weren't reminded yet). */
export function dueReminders(events: CalEvent[], minutes: number, done: Set<string>, now = Date.now()): CalEvent[] {
  if (minutes <= 0) return [];
  return events.filter((e) => !e.allDay && !done.has(e.id) && e.start - minutes * 60_000 <= now && e.start > now - 60_000);
}

export const reminderLine = (e: CalEvent, now = Date.now()) => {
  const mins = Math.max(0, Math.round((e.start - now) / 60_000));
  return mins <= 1 ? `${e.title} is starting now.` : `${e.title} starts in ${mins} minutes${e.where ? `, at ${e.where}` : ""}.`;
};

/** Local events kept on this PC (settings key argus.mind.events): only future ones, at most 100. */
export function keepLocal(list: CalEvent[], now = Date.now()): CalEvent[] {
  return list.filter((e) => e.end > now).sort((a, b) => a.start - b.start).slice(0, 100);
}
