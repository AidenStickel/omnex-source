// Text as a careful British butler would read it: numbers, times, dates, money, units, versions, phone numbers,
// short forms, symbols; addresses and files are in sayAddresses.ts. Loaded lazily by speakable.ts (the start-up
// bundle stays small). Only what is spoken changes, never what is shown. The voice server prepares text again; the
// output has no digits or symbols, so it leaves it alone. Words in the owner's pronunciation list are not touched.
// Cases: tests/fixtures/speakable.json. Tests: tests/ui/speakableSay.test.mjs.
import { cardinal, decade, digits, numberWords, ordinal, pairs, year } from "./sayNumbers.ts";
import { sayAddresses, spell } from "./sayAddresses.ts";
import { knownWords, refreshWords } from "./pronunciations.ts";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH = "(January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.?|Apr\\.?|Jun\\.?|Jul\\.?|Aug\\.?|Sept?\\.?|Oct\\.?|Nov\\.?|Dec\\.?)";
const month = (m: string) => MONTHS.find((x) => x.startsWith(m.slice(0, 3))) ?? m;
const DAYS: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Tues: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Thurs: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const date = (d: number, m: string, y?: string) => `the ${ordinal(d)} of ${m}${y ? ` ${year(+y)}` : ""}`;

const clock = (h: number, m: number) => (m ? `${cardinal(h)} ${m < 10 ? `oh ${cardinal(m)}` : cardinal(m)}` : h > 12 ? `${cardinal(h)} hundred` : `${cardinal(h)} o'clock`);
const halves = (h: number, m: number, half: string) => {
  if (h === 12 && !m) return half === "a" ? "midnight" : "midday";
  return `${m ? clock(h, m) : cardinal(h)} ${half} m`;
};

// unit -> [one, many]
const UNITS: Record<string, [string, string]> = {
  "%": ["percent", "percent"], kb: ["kilobyte", "kilobytes"], mb: ["megabyte", "megabytes"], gb: ["gigabyte", "gigabytes"], tb: ["terabyte", "terabytes"],
  ghz: ["gigahertz", "gigahertz"], mhz: ["megahertz", "megahertz"], hz: ["hertz", "hertz"], mbps: ["megabit per second", "megabits per second"], gbps: ["gigabit per second", "gigabits per second"],
  "mb/s": ["megabyte per second", "megabytes per second"], "gb/s": ["gigabyte per second", "gigabytes per second"], "tok/s": ["token per second", "tokens per second"],
  fps: ["frame per second", "frames per second"], "°c": ["degree Celsius", "degrees Celsius"], "°f": ["degree Fahrenheit", "degrees Fahrenheit"], "°": ["degree", "degrees"],
  "km/h": ["kilometre an hour", "kilometres an hour"], kph: ["kilometre an hour", "kilometres an hour"], mph: ["mile an hour", "miles an hour"], km: ["kilometre", "kilometres"],
  kg: ["kilogram", "kilograms"], ml: ["millilitre", "millilitres"], cm: ["centimetre", "centimetres"], mm: ["millimetre", "millimetres"],
  "m²": ["square metre", "square metres"], "km²": ["square kilometre", "square kilometres"], w: ["watt", "watts"], kw: ["kilowatt", "kilowatts"],
  ms: ["millisecond", "milliseconds"], s: ["second", "seconds"], sec: ["second", "seconds"], secs: ["second", "seconds"],
  min: ["minute", "minutes"], mins: ["minute", "minutes"], h: ["hour", "hours"], hr: ["hour", "hours"], hrs: ["hour", "hours"], x: ["times", "times"],
};
const UNIT = /(\b[Aa]n? )?(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)( ?)(%|°[CF]?|km\/h|[MG]B\/s|tok\/s|m²|km²|(?:[KMGT]B|[GM]?Hz|[MG]bps|fps|mph|kph|km|kg|ml|cm|mm|ms|kW|W|secs?|mins?|hrs?|h|s|x)(?![\w/]))( (?=[a-z]))?/gi;

const SHORT: [RegExp, string][] = [
  [/\be\.g\.,?/gi, "for example"], [/\bi\.e\.,?/gi, "that is"], [/\betc\.(?=\s*$|\s+[A-Z])/g, "et cetera."], [/\betc\b\.?/gi, "et cetera"],
  [/\bvs\b\.?/gi, "versus"], [/\bapprox\b\.?/gi, "approximately"], [/\bincl\b\.?/gi, "including"], [/\bavg\b\.?/gi, "average"],
  [/\bmax\.(?= [a-z])/gi, "maximum"], [/\bmin\.(?= [a-z])/gi, "minimum"], [/\bmin and max\b/gi, "minimum and maximum"], [/\bmin\/max\b/gi, "minimum and maximum"],
  [/\bDr\.?(?= [A-Z])/g, "Doctor"], [/\bMr\.?(?= [A-Z]| and )/g, "Mister"], [/\bMrs\.?(?= [A-Z]| and )/g, "Missus"], [/\bMs\.?(?= [A-Z]| and )/g, "Miz"], [/\bProf\.(?= [A-Z])/g, "Professor"],
  [/(?<=[A-Z][a-z]+ )St\.(?=\s*$| (?:The|It|I|He|She|They|We|You|There|This)\b)/g, "Street."], [/(?<=[A-Z][a-z]+ )St\b(?!\.? [A-Z])\.?(?!['\w])/g, "Street"], [/\bSt\.(?= [A-Z])/g, "Saint"], [/\bAve\b\.?/g, "Avenue"], [/(?<=[A-Z][a-z]+ )Rd\b\.?/g, "Road"],
  [/(?<![\w])w\/o(?![\w])/gi, "without"], [/(?<![\w])w\/(?=\s)/gi, "with"], [/\bN\/A\b/g, "not applicable"], [/\bno\.(?= ?\d)/gi, "number"],
  [/(?<![\w&#])#(?=\d)/g, "number "], [/(?<![\w&])#(?=[A-Za-z])/g, "hashtag "], [/\bFYI\b/g, "F Y I"], [/\bASAP\b/g, "as soon as possible"],
  [/\b([A-Z])\.\s?(?=[A-Z]\.)/g, "$1 "], [/\b([A-Z])\.(?= [A-Z][a-z])/g, "$1"],
  [/\b(?:Ctrl|Control)\s?\+\s?/g, "control "], [/\b(Alt|Shift|Win|Cmd)\s?\+\s?(\w+)/g, "$1 $2"],
  [/\bC\+\+/g, "C plus plus"], [/\b([CF])#/g, "$1 sharp"],
];

const SPELT = new Set("USB API CPU GPU PDF AI PC URL UI UX APK SSD HDD LLM HTML CSS GPT RTX GTX ID IP UK EU TV IO OS AMD AGI".split(" "));
const SAID: Record<string, string> = { OK: "okay", JSON: "jason", VRAM: "V ram", npm: "N P M" };

const SYMBOLS: [RegExp, string][] = [
  [/\s*(?:!=|≠)\s*/g, " does not equal "], [/\s*(?:>=|≥)\s*/g, " greater than or equal to "], [/\s*(?:<=|≤)\s*/g, " less than or equal to "],
  [/\s*(?:->|=>|→)\s*/g, " then "], [/(?<=[A-Za-z]{2}) > (?=[A-Za-z]{2})/g, " then "], [/\s*≈\s*/g, " is about "], [/±\s*/g, "plus or minus "], [/~\s?(?=[\d$£€])/g, "about "],
  [/\s*×\s*/g, " times "], [/(?<=\d) \* (?=\d)/g, " times "], [/\s*÷\s*/g, " divided by "], [/\s*==?\s*/g, " equals "],
  [/(?<=\d|\b[a-z]) - (?=\d[\d.]* equals\b)/g, " minus "], [/(?<=\s)\+(?=\s)|(?<=\d)\+(?=\d)/g, " plus "], [/(?<=\d)\+(?![\w+])/g, " plus"], [/(?<=\s)>(?=\s)/g, "greater than"], [/(?<=\s)<(?=\s)/g, "less than"],
  [/π\s?r²/g, "pi r squared"], [/π/g, "pi"], [/√\s?/g, "the square root of "], [/\s*&\s*/g, " and "],
];

function dates(t: string): string {
  return t
    .replace(/\b(Mon|Tues?|Wed|Thu(?:rs)?|Fri|Sat|Sun)\b\.?(?=,? (?:\d{1,2} )?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))/g, (_m, d: string) => DAYS[d])
    .replace(/\b(Mon|Tues?|Thu(?:rs)?|Fri)\b\.?(?= (?:at|morning|afternoon|evening|night)\b)/g, (_m, d: string) => DAYS[d])
    .replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (m, y, mo, d) => (+mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? date(+d, MONTHS[+mo - 1], y) : m))
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (m, a, b, y) => {
      const [d, mo] = +b > 12 ? [+b, +a] : [+a, +b];
      return mo >= 1 && mo <= 12 && d <= 31 ? date(d, MONTHS[mo - 1], y) : m;
    })
    .replace(new RegExp(`(?:\\b([Tt])he )?\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}(?![a-z])(?:,? (\\d{4}))?`, "g"), (_m, the: string | undefined, d, m, y) => `${the === "T" ? "T" : "t"}${date(+d, month(m), y).slice(1)}`)
    .replace(new RegExp(`\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?(?![\\d:%]|\\.\\d| ?(?:[ap]\\.?m\\b))(?:,? (\\d{4}))?`, "g"), (_m, m, d, y) => (+d >= 1 && +d <= 31 ? `${month(m)} the ${ordinal(+d)}${y ? ` ${year(+y)}` : ""}` : _m));
}

function times(t: string): string {
  return t
    .replace(/\b(\d{1,2}):(\d\d):(\d\d)\b/g, (_m, h, m, s) => `${cardinal(+h)} hour${+h === 1 ? "" : "s"} ${cardinal(+m)} minute${+m === 1 ? "" : "s"} and ${cardinal(+s)} second${+s === 1 ? "" : "s"}`)
    .replace(/\b(\d{1,2}(?::\d\d)?\s?(?:[ap]\.?m\.?)?)\s?[-–]\s?(?=\d{1,2}(?::\d\d\b|\s?[ap]\.?m\b))/gi, "$1 to ")
    .replace(/\b(\d{1,2})(?::([0-5]\d))?\s?([ap])(?:\.m\.|\.?m\b)/gi, (m, h, mm, half: string, at: number, all: string) => `${halves(+h, +(mm ?? 0), half.toLowerCase())}${m.endsWith(".") && /^(\s*$|\s+[A-Z])/.test(all.slice(at + m.length)) ? "." : ""}`)
    .replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_m, h, m) => clock(+h, +m))
    .replace(/\b(\d+)h ?(\d+)m(?:in)?\b/g, (_m, h, m) => `${cardinal(+h)} hour${+h === 1 ? "" : "s"} ${cardinal(+m)} minute${+m === 1 ? "" : "s"}`);
}

const SCALE: Record<string, string> = { k: "thousand", m: "million", b: "billion", bn: "billion" };
const CURRENCY: Record<string, [string, string, string, string]> = { $: ["dollar", "dollars", "cent", "cents"], "£": ["pound", "pounds", "penny", "pence"], "€": ["euro", "euros", "cent", "cents"] };

function money(t: string): string {
  return t.replace(/(?<=\d[kKM]?)\s?[-–]\s?(?=[$£€]\d)/g, " to ").replace(/(\b[Aa]n? )?([$£€]) ?(\d[\d,]*)(\.\d+)?(?: ?(k|K|M|bn|B)\b| (thousand|million|billion|trillion))?(?:\s?\/\s?(month|mo|year|yr|week|day|hour)\b)?/g, (_m, a: string | undefined, sign: string, whole: string, frac: string | undefined, short: string | undefined, scale: string | undefined, per: string | undefined) => {
    const [one, many, cent, cents] = CURRENCY[sign];
    const big = scale ?? (short ? SCALE[short.toLowerCase()] : "");
    const tail = per ? ` ${per === "hour" ? "an" : "a"} ${per === "mo" ? "month" : per === "yr" ? "year" : per}` : "";
    const n = Number(whole.replace(/,/g, ""));
    if (big) return `${a ?? ""}${numberWords(whole + (frac ?? ""))} ${big} ${a ? one : many}${tail}`;
    const c = frac && frac.length === 3 ? Number(frac.slice(1)) : 0;
    if (frac && frac.length !== 3) return `${a ?? ""}${numberWords(whole + frac)} ${many}${tail}`;
    if (!n && c) return `${a ?? ""}${cardinal(c)} ${c === 1 ? cent : cents}${tail}`;
    const main = `${numberWords(whole)} ${n === 1 ? one : many}`;
    const rest = !c ? "" : sign === "£" ? ` ${cardinal(c)}` : ` and ${cardinal(c)} ${c === 1 ? cent : cents}`;
    return `${a ?? ""}${main}${rest}${tail}`;
  });
}

const phone = (groups: string) =>
  groups
    .split(/[\s().-]+/)
    .filter(Boolean)
    .map((g, i) => (i === 0 && g === "0800" ? "oh eight hundred" : digits(g)))
    .join(", ");

function numbers(t: string): string {
  return (
    t
      // flight numbers, ratios, heights
      .replace(/\b([Ff]light) ([A-Z]{2})(?= ?\d)/g, (_m, f, code: string) => `${f} ${spell(code)}`)
      .replace(/(?<![\w:.])(\d{1,3}):(\d)(?![\d:])/g, "$1 to $2")
      .replace(/\b(\d+) ?ft (\d+) ?in\b\.?(?=\s*$|[.,;!?]| tall)/g, (_m, f, i) => `${cardinal(+f)} foot ${cardinal(+i)}`)
      .replace(/\b(\d+(?:\.\d+)?) ?ft\b/g, (_m, n: string) => `${numberWords(n)} ${n === "1" ? "foot" : "feet"}`)
      .replace(/\+\d[\d\s().-]{6,}\d/g, (m) => `plus ${phone(m.slice(1))}`)
      .replace(/(?<![\w.])(?:\(\d{2,5}\) ?|\d{3}-)\d{3}-?\d{4}\b|(?<![\w.,-])0\d{2,4}(?: \d{3,}){1,3}\b|(?<![\w.,-])\d{3}-\d{4}\b/g, phone)
      .replace(/\b(dial|call|ring|text) (999|911|112|111)\b/gi, (_m, v, n) => `${v} ${digits(n)}`)
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, (m) => m.split(".").map(digits).join(" dot "))
      // versions
      .replace(/\b[vV](\d+(?:\.\d+)*)\b/g, (_m, v: string) => `version ${v.split(".").map((p, i) => (i && p === "0" ? "oh" : cardinal(+p))).join(" point ")}`)
      .replace(/\b\d+(?:\.\d+){2,}\b/g, (m) => m.split(".").map((p, i) => (i && p === "0" ? "oh" : cardinal(+p))).join(" point "))
      .replace(/\b(version|release|update|Omnex|Argus|Python|Windows|Node|Android|macOS|iOS) (\d+)\.(\d+)\b(?!\.\d)/gi, (_m, w, a, b) => `${w} ${cardinal(+a)} point ${b === "0" ? "oh" : cardinal(+b)}`)
      .replace(/\b(RTX|GTX|RX|port(?: is| number)?) (\d{4})\b/gi, (_m, w, n) => `${w} ${pairs(+n)}`)
      .replace(/\b(error|HTTP|status) ([1-9])0([1-9])\b/gi, (_m, w, a, b) => `${w} ${cardinal(+a)} oh ${cardinal(+b)}`)
      .replace(/\b(\d{3,4}) ?[x×] ?(\d{3,4})\b/g, (_m, a, b) => `${pairs(+a)} by ${pairs(+b)}`)
      .replace(/\b([248])K\b/g, (_m, n) => `${cardinal(+n)} K`)
      // decades and years
      .replace(/\b((?:1[89]|20)\d0)s\b/g, (_m, y) => decade(+y))
      .replace(/\b(the|The) '?([2-9]0)s\b/g, (_m, w, n) => `${w} ${decade(+n)}`)
      .replace(new RegExp(`\\b(${MONTHS.join("|")}) (1[1-9]\\d\\d|20\\d\\d)\\b(?![,.]\\d)`, "g"), (_m, w, y) => `${w} ${year(+y)}`)
      .replace(/\b(since|in|for|from|until|by|of|year|during) (1[1-9]\d\d|20\d\d)\b(?![,.]\d| [a-z]+s\b(?<!was|is|has))/gi, (_m, w, y) => `${w} ${year(+y)}`)
      // powers, fractions, ranges
      .replace(/\b(\d+)\^(\d+)\b/g, (_m, a, b) => `${a} ${b === "2" ? "squared" : b === "3" ? "cubed" : `to the power of ${b}`}`)
      .replace(/\b24\/7\b/g, "twenty four seven")
      .replace(/\b(page|step) (\d+)\/(\d+)\b/gi, "$1 $2 of $3")
      .replace(/\b(rated|rating|score[ds]?) (\d+)\/(\d+)\b/gi, "$1 $2 out of $3")
      .replace(/(?<![\w/.])(\d{1,2})\/(\d{1,3})(?![\w/]|\.\d)/g, (_m, a, b) => {
        if (+a === 1 && +b === 2) return "a half";
        if (+a >= +b) return +a === +b ? `${a} out of ${b}` : `${a} ${b}`;
        if (![2, 3, 4, 5, 8, 10, 16].includes(+b)) return `${a} ${b}`;
        const part = +b === 4 ? "quarter" : +b === 2 ? "half" : ordinal(+b);
        return `${cardinal(+a)} ${part}${+a === 1 ? "" : "s"}`;
      })
      .replace(/(?<![\w.-])(\d[\d,.]*\d|\d)\s?[-–]\s?(?=\d)(?![\d-]*-\d)/g, "$1 to ")
      // units
      .replace(UNIT, (_m, a: string | undefined, n: string, gap: string, unit: string, next: string | undefined) => {
        const key = unit.toLowerCase();
        const [one, many] = UNITS[key];
        const single = /^-?1$/.test(n) || (!!a && !!next && gap === " " && key !== "x" && key !== "%");
        const minus = n.startsWith("-") ? "minus " : "";
        return `${a ?? ""}${minus}${numberWords(n.replace("-", ""))} ${single ? one : many}${next ?? ""}`;
      })
      // scales, ordinals, plain numbers
      .replace(/²/g, " squared")
      .replace(/³/g, " cubed")
      .replace(/\b(\d+(?:\.\d+)?)([kK]|M|bn)\b/g, (_m, n, s: string) => `${numberWords(n)} ${SCALE[s.toLowerCase()]}`)
      .replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (_m, n) => ordinal(+n))
      .replace(/(?<![\w.])-(?=\d)/g, "minus ")
      .replace(/\b([A-Z]{1,5})-?(\d+)\b/g, "$1 $2")
      .replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (m) => ` ${numberWords(m)} `)
  );
}

function words(t: string): string {
  return t
    .replace(/\b(War|Chapter|Part|Phase|Act|Type|Level) (II|III|IV|VI|VII|VIII|IX|XI|XII)\b/g, (_m, w, r) => `${w} ${cardinal(roman(r))}`)
    .replace(/\b([A-Z][a-z]+) (II|III|IV|VI|VII|VIII|IX|XI|XII|XIV|XVI)\b/g, (_m, w, r) => `${w} the ${ordinal(roman(r))}`)
    .replace(/\bQ(?=[1-4]\b)/g, "Q ")
    .replace(/\b(?:npm|[A-Z]{2,5})(?=s?\b)/g, (m, at: number, all: string) => {
      const said = SAID[m] ?? (SPELT.has(m) || !/[AEIOUY]/.test(m) ? spell(m) : null);
      if (said === null) return m;
      return all[at + m.length] === "s" && SPELT.has(m) ? `${said}'` : said;
    });
}

function roman(r: string): number {
  const v: Record<string, number> = { I: 1, V: 5, X: 10 };
  return [...r].reduce((sum, c, i) => sum + (v[c] < (v[r[i + 1]] ?? 0) ? -v[c] : v[c]), 0);
}

/** Markdown marks that would be read out, or would confuse the rules below. */
function unmark(t: string): string {
  return t
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+|\d+[.)][ \t]+|> ?(?!\d))/gm, "")
    .replace(/(?<![\w])(\*\*|__|\*|_|~~)(?=\S)([^\n]*?\S)\1(?![\w])/g, "$2")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\u2026|\.{3,}/g, ".")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"');
}

/** The whole reading pass. `keep`: words to leave as written (the pronunciation list, applied by the server). */
export function sayText(md: string, keep: string[] = Object.keys(knownWords())): string {
  refreshWords();
  const held: string[] = [];
  // A private-use character stands in for anything that is already final.
  const put = (said: string) => String.fromCharCode(0xe000 + held.push(said) - 1);
  let t = unmark(md);
  for (const w of [...keep].sort((a, b) => b.length - a.length))
    if (w.trim()) t = t.replace(new RegExp(`(?<![A-Za-z0-9])${w.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, "gi"), (m) => put(m));
  t = sayAddresses(t, put);
  t = times(dates(money(t)));
  for (const [re, to] of SHORT) t = t.replace(re, to);
  for (const [re, to] of SYMBOLS) t = t.replace(re, to);
  t = numbers(t);
  t = words(t);
  return t
    .replace(/[\ue000-\uf8ff]/g, (c) => held[c.charCodeAt(0) - 0xe000] ?? "")
    .replace(/[*_>|#~`<\\{}[\]]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ +([,.!?;:])(?=\s|$)/g, "$1")
    .trim();
}
