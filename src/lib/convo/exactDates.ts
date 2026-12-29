// Exact answers about dates, days, clock times and time zones (Argus Brain 2, step 1.3). `t` is exact.ts plainForm():
// lower case, digits, "what is" written out. Whole-question rules only; null when it isn't one of these.
import { parseDuration } from "../voice/everyday.ts";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MON = `(${MONTHS.join("|")}|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)`;
const DAY_MS = 86_400_000;
const cap = (s: string) => s.replace(/(^|[^A-Za-z'])([a-z])/g, (_, a: string, c: string) => a + c.toUpperCase());
const at0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
/** Whole days from a to b (safe over clock changes). */
const between = (a: Date, b: Date) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY_MS);
const many = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

const long = (d: Date, now: Date) => `${cap(DAYS[d.getDay()])}, ${cap(MONTHS[d.getMonth()])} ${d.getDate()}${d.getFullYear() !== now.getFullYear() ? `, ${d.getFullYear()}` : ""}`;
const clock = (h: number, m: number) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;

/** The nth weekday of a month (n = -1: the last). */
function nth(y: number, month: number, day: number, n: number): Date {
  if (n < 0) { const last = new Date(y, month + 1, 0); return plus(last, -((last.getDay() - day + 7) % 7)); }
  const first = new Date(y, month, 1);
  return plus(first, ((day - first.getDay() + 7) % 7) + (n - 1) * 7);
}
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 19 * l) / 433);
  const month = Math.floor((h + l - 7 * m + 90) / 25);
  return new Date(y, month - 1, (h + l - 7 * m + 33 * month + 19) % 32);
}
const fixed = (m: number, d: number) => (y: number) => new Date(y, m - 1, d);
/** US holidays, by the names people use. */
const HOLIDAYS: [RegExp, string, (y: number) => Date][] = [
  [/^new year'?s? eve$/, "New Year's Eve", fixed(12, 31)], [/^(?:the )?new year(?:'?s)?(?: day)?$/, "New Year's Day", fixed(1, 1)], [/^valentine'?s?(?: day)?$/, "Valentine's Day", fixed(2, 14)], [/^(?:st|saint) patrick'?s?(?: day)?$/, "St. Patrick's Day", fixed(3, 17)],
  [/^april fools?'?s?(?: day)?$/, "April Fools' Day", fixed(4, 1)], [/^easter(?: sunday)?$/, "Easter", easter], [/^cinco de mayo$/, "Cinco de Mayo", fixed(5, 5)], [/^mother'?s'? day$/, "Mother's Day", (y) => nth(y, 4, 0, 2)], [/^memorial day$/, "Memorial Day", (y) => nth(y, 4, 1, -1)],
  [/^father'?s'? day$/, "Father's Day", (y) => nth(y, 5, 0, 3)], [/^juneteenth$/, "Juneteenth", fixed(6, 19)], [/^(?:independence day|(?:the )?(?:4th|fourth) of july)$/, "Independence Day", fixed(7, 4)], [/^labor day$/, "Labor Day", (y) => nth(y, 8, 1, 1)], [/^halloween$/, "Halloween", fixed(10, 31)],
  [/^veterans?'?s? day$/, "Veterans Day", fixed(11, 11)], [/^thanksgiving(?: day)?$/, "Thanksgiving", (y) => nth(y, 10, 4, 4)], [/^black friday$/, "Black Friday", (y) => plus(nth(y, 10, 4, 4), 1)], [/^christmas eve$/, "Christmas Eve", fixed(12, 24)], [/^christmas(?: day)?$/, "Christmas", fixed(12, 25)],
];

interface Named { d: Date; name: string }
/** "march 1st", "the 4th of july 2027", "christmas", "friday": the next one from today (`dir` 1) or the last (-1). */
function dateOf(s: string, now: Date, dir: 1 | -1 = 1): Named | null {
  const today = at0(now);
  const near = (make: (y: number) => Date) => {
    const y = today.getFullYear();
    const c = [y - 1, y, y + 1].map(make);
    return dir > 0 ? c.find((d) => d >= today)! : c.reverse().find((d) => d <= today)!;
  };
  let t = s.trim();
  if (t === "today" || t === "tomorrow" || t === "yesterday") return { d: plus(today, { today: 0, tomorrow: 1, yesterday: -1 }[t]), name: t };
  if (t === "the day after tomorrow") return { d: plus(today, 2), name: t };
  const yr = /^(.+?)(?: ,)?(?: in| of)? (\d{4})$/.exec(t);
  const year = yr && f4(yr[2]) ? Number(yr[2]) : null;
  if (year) t = yr![1];
  t = t.replace(/^(?:this|next) (?=[a-z]+(?: day| eve)?$)/, (m) => (DAYS.some((d) => s.includes(d)) ? m : ""));
  const h = HOLIDAYS.find(([re]) => re.test(t));
  if (h) return { d: year ? h[2](year) : near(h[2]), name: h[1] };
  const md = new RegExp(`^${MON} (?:the )?(\\d{1,2})(?:st|nd|rd|th)?$`).exec(t) ?? null;
  const dm = md ? null : new RegExp(`^(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MON}$`).exec(t);
  if (md || dm) {
    const mon = MONTHS.findIndex((m) => m.startsWith((md ? md[1] : dm![2]).slice(0, 3)));
    const day = Number(md ? md[2] : dm![1]);
    const make = (y: number) => new Date(y, mon, day);
    const d = year ? make(year) : near(make);
    if (!d || d.getMonth() !== mon || d.getDate() !== day) return null;
    return { d, name: `${cap(MONTHS[mon])} ${day}${year ? `, ${year}` : ""}` };
  }
  const wd = /^(this |this coming |last |on )?([a-z]+)$/.exec(t);
  const i = wd ? DAYS.indexOf(wd[2]) : -1;
  if (i < 0 || year) return null;
  const back = dir < 0 || wd![1] === "last ";
  const gap = back ? -((today.getDay() - i + 7) % 7 || 7) : (i - today.getDay() + 7) % 7 || 7;
  return { d: plus(today, gap), name: cap(DAYS[i]) };
}
const f4 = (y: string) => Number(y) >= 1000 && Number(y) <= 9999;

// ---------- time zones ----------

const PLACES: Record<string, string> = {
  "new york": "America/New_York", "new york city": "America/New_York", nyc: "America/New_York", boston: "America/New_York", miami: "America/New_York", atlanta: "America/New_York", washington: "America/New_York", "washington dc": "America/New_York", philadelphia: "America/New_York", orlando: "America/New_York", florida: "America/New_York",
  texas: "America/Chicago", dallas: "America/Chicago", houston: "America/Chicago", austin: "America/Chicago", minneapolis: "America/Chicago", nashville: "America/Chicago", "new orleans": "America/Chicago", colorado: "America/Denver", "salt lake city": "America/Denver", arizona: "America/Phoenix",
  california: "America/Los_Angeles", la: "America/Los_Angeles", "san francisco": "America/Los_Angeles", "san diego": "America/Los_Angeles", seattle: "America/Los_Angeles", portland: "America/Los_Angeles", "las vegas": "America/Los_Angeles", vegas: "America/Los_Angeles", hawaii: "Pacific/Honolulu", alaska: "America/Anchorage",
  montreal: "America/Toronto", ottawa: "America/Toronto", calgary: "America/Edmonton", rio: "America/Sao_Paulo", "rio de janeiro": "America/Sao_Paulo", argentina: "America/Argentina/Buenos_Aires", "buenos aires": "America/Argentina/Buenos_Aires", peru: "America/Lima", colombia: "America/Bogota",
  england: "Europe/London", uk: "Europe/London", "the uk": "Europe/London", britain: "Europe/London", scotland: "Europe/London", wales: "Europe/London", ireland: "Europe/Dublin", france: "Europe/Paris", germany: "Europe/Berlin", munich: "Europe/Berlin", frankfurt: "Europe/Berlin", hamburg: "Europe/Berlin", spain: "Europe/Madrid", barcelona: "Europe/Madrid", italy: "Europe/Rome", milan: "Europe/Rome", venice: "Europe/Rome", switzerland: "Europe/Zurich", geneva: "Europe/Zurich", austria: "Europe/Vienna", poland: "Europe/Warsaw", sweden: "Europe/Stockholm", norway: "Europe/Oslo", denmark: "Europe/Copenhagen", finland: "Europe/Helsinki", greece: "Europe/Athens", belgium: "Europe/Brussels", holland: "Europe/Amsterdam", "the netherlands": "Europe/Amsterdam", netherlands: "Europe/Amsterdam", portugal: "Europe/Lisbon", iceland: "Atlantic/Reykjavik", ukraine: "Europe/Kiev", turkey: "Europe/Istanbul",
  japan: "Asia/Tokyo", osaka: "Asia/Tokyo", kyoto: "Asia/Tokyo", korea: "Asia/Seoul", "south korea": "Asia/Seoul", china: "Asia/Shanghai", beijing: "Asia/Shanghai", india: "Asia/Kolkata", mumbai: "Asia/Kolkata", delhi: "Asia/Kolkata", "new delhi": "Asia/Kolkata", bangalore: "Asia/Kolkata", pakistan: "Asia/Karachi", thailand: "Asia/Bangkok", vietnam: "Asia/Ho_Chi_Minh", philippines: "Asia/Manila", "the philippines": "Asia/Manila", taiwan: "Asia/Taipei", israel: "Asia/Jerusalem", "tel aviv": "Asia/Jerusalem", dubai: "Asia/Dubai", "abu dhabi": "Asia/Dubai", "saudi arabia": "Asia/Riyadh",
  egypt: "Africa/Cairo", kenya: "Africa/Nairobi", nigeria: "Africa/Lagos", "south africa": "Africa/Johannesburg", "cape town": "Africa/Johannesburg", canberra: "Australia/Sydney", "new zealand": "Pacific/Auckland", wellington: "Pacific/Auckland",
};
let iana: Map<string, string> | null = null;
/** A spoken place → its time zone: the list above, then every city the system's zone list names. */
export function zoneOf(place: string): string | null {
  const p = place.trim();
  if (PLACES[p]) return PLACES[p];
  iana ??= new Map((Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone").filter((z) => z.includes("/")).map((z) => [z.split("/").pop()!.replace(/_/g, " ").toLowerCase(), z] as const) ?? []);
  return iana.get(p) ?? null;
}
/** Minutes a zone is ahead of UTC at a moment. */
function offset(zone: string, at: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}
const title = (p: string) => (/^(?:nyc|uk|la)$/.test(p) ? p.toUpperCase() : cap(p).replace(/^The Uk$/, "the UK").replace(/^The /, "the ").replace(/ Dc$/, " DC"));

/** "3 pm", "11:30 am", "noon", "17:45" → minutes after midnight. A bare "5" is null unless `loose`. */
export function clockOf(s: string): number | null {
  const t = s.trim();
  if (t === "noon" || t === "midday") return 720;
  if (t === "midnight") return 0;
  const m = /^(\d{1,2})(?:(?::| )(\d{2}))?\s*(am|pm|a m|p m|a\.m|p\.m|o'?clock)?$/.exec(t);
  if (!m || (!m[2] && !m[3])) return null;
  const pm = /^p/.test(m[3] ?? "");
  const am = /^a/.test(m[3] ?? "");
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59 || h > 23 || ((am || pm) && (h > 12 || h < 1))) return null;
  if (am || pm) h = (h % 12) + (pm ? 12 : 0);
  return h * 60 + min;
}
/** No am or pm said and it could be either. */
const vague = (s: string) => !/[ap]\.? ?m|noon|midday|midnight/.test(s) && Number(/^\s*(\d+)/.exec(s)?.[1] ?? 99) <= 12;

const DUR = "((?:\\d+(?:\\.\\d+)?|an?|half an?) (?:hours?|minutes?|seconds?|hrs?|mins?)(?:(?: and)? (?:\\d+(?:\\.\\d+)?|an?) (?:hours?|minutes?|mins?|half))?)";
const secs = (s: string) => parseDuration(s.replace(/\ban? half\b/, "30 minutes"));
/** Clock time `min` minutes from midnight, with the day when it isn't today. */
const timeSay = (min: number) => { const day = Math.floor(min / 1440); const m = ((min % 1440) + 1440) % 1440; return `${clock(Math.floor(m / 60), Math.floor(m % 60))}${day === 1 ? " tomorrow" : day === -1 ? " yesterday" : ""}`; };
const lasts = (min: number) => { const h = Math.floor(min / 60); const m = Math.round(min % 60); return [h ? many(h, "hour") : "", m ? many(m, "minute") : ""].filter(Boolean).join(" and ") || "0 minutes"; };

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The answer to a date or time question, or null. */
export function dateAnswer(t: string, now: Date): string | null {
  let m: RegExpExecArray | null;
  const is = (re: RegExp) => (m = re.exec(t));
  const today = at0(now);
  const mins = now.getHours() * 60 + now.getMinutes();
  /** The clock `s` seconds from now, with the day when it isn't today. */
  const moment = (s: number) => {
    const d = new Date(now.getTime() + s * 1000);
    const n = between(today, d);
    return `${clock(d.getHours(), d.getMinutes())}${n === 0 ? "" : n === 1 ? " tomorrow" : n === -1 ? " yesterday" : ` on ${Math.abs(n) < 7 ? cap(DAYS[d.getDay()]) : long(d, now)}`}`;
  };

  if (is(/^what (?:day|weekday|day of the week|date) (?:is (?:it|this)|is today|is it today)$|^what is (?:(?:the )?(?:day(?: of the week)?|date) today|the day(?: of the week)?|today)$/)) return `It's ${long(now, now)}.`;
  if (is(/^what (?:is the (?:current )?)?year(?: is it| are we in)?$/)) return `It's ${now.getFullYear()}.`;
  if (is(/^what (?:is the (?:current )?)?month(?: is it| are we in)?$/)) return `It's ${cap(MONTHS[now.getMonth()])}.`;
  if (is(/^is (?:(\d{4})|this|it|this year) (?:a )?leap year(?: this year)?$/)) { const y = Number(m![1] ?? now.getFullYear()); return leap(y) ? `Yes, ${y} is a leap year.` : `No, ${y} isn't a leap year.`; }
  if (is(new RegExp(`^how many days (?:are |is )?(?:there )?(?:in|does) (?:(this month)|(?:the month of )?${MON}(?:(?: of| in)? (\\d{4}))?)(?: have)?$`))) {
    const y = Number(m![3] ?? now.getFullYear());
    const mon = m![1] ? now.getMonth() : MONTHS.findIndex((x) => x.startsWith(m![2].slice(0, 3)));
    const n = new Date(y, mon + 1, 0).getDate();
    return `${cap(MONTHS[mon])}${m![3] ? ` ${y}` : ""} has ${n} days.${mon === 1 && !m![3] ? ` That's for ${y}.` : ""}`;
  }
  if (is(/^how many days (?:are |is )?(?:there )?in (?:a|the|this|(\d{4})) ?(?:year)?$/) && (m![1] || /year$/.test(t))) { const y = Number(m![1] ?? now.getFullYear()); return m![1] || /this year$/.test(t) ? `${y} has ${leap(y) ? 366 : 365} days.` : "365, or 366 in a leap year."; }
  if (is(/^how many days (?:are |do we have )?(?:left|remaining) (?:in|of) (?:the|this) (year|month)$/)) { const end = m![1] === "year" ? new Date(now.getFullYear(), 11, 31) : new Date(now.getFullYear(), now.getMonth() + 1, 0); const n = between(today, end); return n ? `${many(n, "day")} after today.` : `Today is the last day of the ${m![1]}.`; }

  // "How many days until March 1st", "how long until Christmas", "how far away is Easter".
  if (is(/^how (many days|many weeks|many months|long|far away|far off|soon) (?:is it |are there |is there |do we have |away )?(?:until|till|til|to|before|is) (?:it is )?(.+)$/)) {
    const x = dateOf(m![2], now);
    if (x) {
      const n = between(today, x.d);
      if (n === 0) return `${cap(x.name)} is today.`;
      if (n < 0) return x.name === "yesterday" ? null : `${x.name} was ${many(-n, "day")} ago.`;
      const w = Math.floor(n / 7);
      const rest = n % 7;
      if (m![1] === "many weeks") return `${w ? many(w, "week") : ""}${w && rest ? " and " : ""}${rest || !w ? many(rest, "day") : ""} until ${x.name}.`;
      return m![1] === "many months" ? null : `${many(n, "day")} until ${x.name}.`;
    }
  }
  if (is(/^how (?:many days|long) (?:ago was|has it been since|is it since|since|have passed since) (.+)$/)) { const x = dateOf(m![1], now, -1); if (x) { const n = -between(today, x.d); return n >= 0 ? (n ? `${cap(x.name)} was ${many(n, "day")} ago.` : `${cap(x.name)} is today.`) : null; } }

  // "What day of the week is July 4th 2027", "when is Thanksgiving", "what's the date this Friday".
  if (is(/^(?:what (?:day|weekday)(?: of the week)?|what date|when) (?:is|was|will|does|did) (?:it )?(.+?)(?: (?:fall|land|be|fall on|land on|on|this year))*$/) || is(/^what (?:is|was|will be) the (?:date|day)(?: of| on| for)? (.+)$/) || is(/^what (?:is|was) (tomorrow|yesterday)'s date$/)) {
    const said = m![1].replace(/^(?:be )/, "");
    const next = /^next ([a-z]+)$/.exec(said);
    if (next && DAYS.includes(next[1])) { const a = dateOf(next[1], now)!; return `This ${a.name} is ${cap(MONTHS[a.d.getMonth()])} ${a.d.getDate()}, and the one after is ${cap(MONTHS[plus(a.d, 7).getMonth()])} ${plus(a.d, 7).getDate()}.`; }
    const x = dateOf(said, now, /^(?:what|when)(?: day| date)?(?: of the week)? (?:was|did)/.test(t) ? -1 : 1);
    if (x) return DAYS.includes(x.name.toLowerCase()) ? `${/^last/.test(said) ? "Last " : ""}${x.name} ${x.d < today ? "was" : "is"} ${cap(MONTHS[x.d.getMonth()])} ${x.d.getDate()}.` : `${cap(x.name)} ${x.d < today ? "was" : "is"} ${x.name.match(/^[A-Z][a-z]+ \d/) ? "a " + cap(DAYS[x.d.getDay()]) : long(x.d, now)}.`;
  }
  // "What was the date two weeks ago", "what's the date in 10 days", "what day is it 3 days from now".
  if (is(/^what (?:is|was|will|will be)?\s?(?:the )?(?:date|day)(?: is it| was it| will it be| be)?(?: in)? (\d+|a) (days?|weeks?)( ago| from (?:now|today))?$/)) { const n = (m![1] === "a" ? 1 : Number(m![1])) * (/^w/.test(m![2]) ? 7 : 1); const ago = / ago/.test(m![3] ?? ""); if (ago || m![3] || / in (?:\d|a )/.test(t)) return n < 40000 ? `${ago ? "It was" : "That's"} ${long(plus(today, ago ? -n : n), now)}.` : null; }

  // Time zones.
  if (is(/^(?:what (?:is the )?time (?:is it |is it now )?in|what is the current time in|time in) ([a-z .']+)$/)) { const z = zoneOf(m![1].replace(/\./g, "")); if (z) return `It's ${place(now, z, mins)} in ${title(m![1])}.`; }
  if (is(/^(?:if|when) it is (.+?) (?:in ([a-z .]+?) ?,? ?|here ,? ?)what (?:is the )?time (?:is it |would it be |will it be )?(?:in ([a-z .]+)|here)$/)) {
    const c = clockOf(m![1]);
    const zones = [m![2], m![3]].map((p) => (p ? zoneOf(p.trim()) : Intl.DateTimeFormat().resolvedOptions().timeZone));
    if (c !== null && !vague(m![1]) && zones[0] && zones[1]) return `${cap(timeSay(c + offset(zones[1], now) - offset(zones[0], now)).replace("tomorrow", "the next day").replace("yesterday", "the day before")).replace("The Next Day", "the next day").replace("The Day Before", "the day before").replace(/\b(A|P)m\b/, "$1M")}${m![3] ? ` in ${title(m![3].trim())}` : " here"}.`;
  }
  if (is(/^what is the time difference between ([a-z .]+?) and ([a-z .]+)$/)) { const [a, b] = [m![1], m![2]].map((p) => (p === "here" ? Intl.DateTimeFormat().resolvedOptions().timeZone : zoneOf(p))); if (a && b) { const d = offset(b, now) - offset(a, now); const [na, nb] = [m![1], m![2]].map((p) => (p === "here" ? p : title(p))); return d ? `${nb === "here" ? "Here" : nb} is ${lasts(Math.abs(d))} ${d > 0 ? "ahead of" : "behind"} ${na}.` : `None: they're on the same time.`; } }

  // Clock sums.
  if (is(/^(?:how (?:long|much time|many (?:hours|minutes))) (?:is it |is there |do i have |is left )?(?:until|till|til|to|before) (.+)$/)) {
    const c = clockOf(m![1]);
    if (c === null) return null;
    // Real minutes, so the nights the clocks change come out right.
    const till = (day: number, min: number) => Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, 0, min).getTime() - now.getTime()) / 60000);
    const at = vague(m![1]) ? [c % 720, (c % 720) + 720] : [c];
    const gap = [0, 1].flatMap((day) => at.map((x) => till(day, x))).filter((x) => x > 0).sort((x, y) => x - y)[0];
    return /^how many minutes/.test(t) ? `${many(gap, "minute")}.` : `${cap(lasts(gap).slice(0, 1)) + lasts(gap).slice(1)}.`;
  }
  if (is(new RegExp(`^what time (?:will it be|is it|would it be) (?:in ${DUR}|${DUR} from now)$`))) { const s = secs(m![1] ?? m![2]); return s ? `It'll be ${moment(s)}.` : null; }
  if (is(new RegExp(`^what time was it ${DUR} ago$`))) { const s = secs(m![1]); return s ? `It was ${moment(-s)}.` : null; }
  if (is(new RegExp(`^what (?:is|time is) ${DUR} (after|before|past) (.+)$`))) {
    const s = secs(m![1]);
    const c = clockOf(m![3]);
    if (s && c !== null && !vague(m![3])) return `That's ${timeSay(c + (m![2] === "before" ? -s : s) / 60).replace("tomorrow", "the next day").replace("yesterday", "the day before")}.`;
  }
  return null;
}

/** "4:05 AM on Tuesday" (the day only when it isn't the same there). */
function place(now: Date, zone: string, mins: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", weekday: "long", hour: "numeric", minute: "numeric" }).formatToParts(now).map((x) => [x.type, x.value]));
  void mins;
  return `${clock(Number(p.hour), Number(p.minute))}${p.weekday.toLowerCase() !== DAYS[now.getDay()] ? ` on ${p.weekday}` : ""}`;
}
