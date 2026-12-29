// Exact answers without a model (Argus Brain 2, step 1.3): sums, percentages, tips, averages, units, dates, times and
// time zones, worked out in plain code, so they are always right and start at once. Every rule must match the WHOLE
// question; anything else returns null and goes on to the commands and the local model as before.
// Loaded with the conversation layer (lazy), never at start-up. Pure: tests/ui/exactAnswers.test.mjs.
import { calculate, numberWordsToDigits } from "../voice/everyday.ts";
import { dateAnswer } from "./exactDates.ts";

export interface ExactCtx {
  now: Date;
  /** The conversation so far, oldest first ("and times 3" goes on from the last exact answer). */
  turns?: { who: "owner" | "me"; text: string }[];
}

const LEAD = /^(?:(?:hey|ok|okay|so|um+|uh+|well|please|quick question|and|now|alright)[\s,]+|(?:argus|omnex|buddy)[\s,]+|(?:can|could|would|will) you (?:please )?(?:tell me|work out|figure out|calculate|find out|check|convert)\s+|(?:do you (?:happen to )?know|tell me|any idea|i need to know|i wonder|work out|figure out|calculate|compute|remind me)\s+)+/;
const TAIL = /[\s,]+(?:again|please|right now|now|exactly|for me|real quick|quickly|sir|argus|omnex|then|roughly|approximately)$/;

/** The question in one plain form: lower case, digits for number words, "percent" and "dollars" as words, no "could
 *  you tell me" or "please". */
export function plainForm(text: string): string {
  let t = text.toLowerCase().replace(/[\u2018\u2019`]/g, "'").replace(/[\u2013\u2014]/g, "-").replace(/\u00d7/g, " x ").replace(/\u00f7/g, " / ").replace(/\u00b0/g, " degrees ");
  t = t.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/\$\s?(\d+(?:\.\d+)?)/g, "$1 dollars").replace(/(\d)\s*%/g, "$1 percent ").replace(/([a-z])-(?=[a-z])/g, "$1 ").replace(/[?!]+|\.+(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/\bwhat's\b|\bwhats\b/g, "what is").replace(/\bwhen's\b/g, "when is").replace(/\bhow's\b/g, "how is").replace(/\bit's\b/g, "it is");
  for (let p = ""; p !== t; ) (p = t), (t = t.replace(LEAD, "").replace(TAIL, "").trim());
  t = t.replace(/\s*,\s*/g, " , ").replace(/\s+/g, " ").trim();
  t = numberWordsToDigits(t).replace(/\b(\d+) and a half\b/g, "$1.5").replace(/\b(\d+) and a quarter\b/g, "$1.25").replace(/\b(\d+) point (\d+(?: \d)*)\b/g, (_, a: string, b: string) => `${a}.${b.replace(/ /g, "")}`);
  t = t.replace(/\b(\d+) (?:dollars|bucks)(?: and)? (\d{1,2}) cents?\b/g, (_, d: string, c: string) => `${d}.${c.padStart(2, "0")} dollars`);
  return t;
}

const N = "(-?\\d+(?:\\.\\d+)?)";
/** An amount, with its money word kept for the reply. */
const M = `${N}( dollars| bucks| euros| pounds)?`;
const WHAT = "(?:what is |what would be |what would |how much is |how much would |how much are )?(?:the answer to )?";
const rx = (s: string) => new RegExp(`^(?:${s})$`);

/** A number as it is spoken: at most `places` decimals, no trailing zeros. */
export const show = (v: number, places = 4) => String(round(v, places));
/** Rounds half up, also when the binary number sits a hair below the half (7.275 → 7.28). */
const round = (v: number, places: number) => Number((v + Math.sign(v) * 1e-9).toFixed(places));
const money = (unit?: string) => !!unit;
/** Money has two decimals ("7.28"), or none when it's whole; other results up to four. */
const amount = (v: number, unit?: string) => (money(unit) ? (Number.isInteger(round(v, 2)) ? show(v, 2) : round(v, 2).toFixed(2)) + unit!.replace("bucks", "dollars") : show(v));
const thats = (v: number, unit?: string) => (Number.isFinite(v) ? `That's ${amount(v, unit)}.` : null);

const PARTS: Record<string, number> = { half: 1 / 2, third: 1 / 3, quarter: 1 / 4, fourth: 1 / 4, fifth: 1 / 5, sixth: 1 / 6, eighth: 1 / 8, tenth: 1 / 10 };
type Rule = [RegExp, (m: RegExpExecArray) => string | null];
const f = Number;

const MATH: Rule[] = [
  [rx(`${WHAT}(?:a |an )?${N} percent (?:tip|gratuity) (?:on|for|of) ${M}`), (m) => { const t = (f(m[1]) / 100) * f(m[2]); const u = m[3] ?? " dollars"; return `That's ${amount(t, u)}, or ${amount(t + f(m[2]), u)} in all.`; }],
  [rx(`${WHAT}${N} percent of ${M}`), (m) => thats((f(m[1]) / 100) * f(m[2]), m[3])],
  [rx(`${WHAT}${N} percent off(?: of)? ${M}|${WHAT}${M} (?:with |at )?${N} percent off`), (m) => (m[1] ? thats(f(m[2]) * (1 - f(m[1]) / 100), m[3]) : thats(f(m[4]) * (1 - f(m[6]) / 100), m[5]))],
  [rx(`${WHAT}${M} (plus|with|and|minus|less) (?:a |an )?${N} percent(?: tax| tip| sales tax| discount| interest| off)?`), (m) => thats(f(m[1]) * (1 + ((/minus|less/.test(m[3]) || / (?:discount|off)$/.test(m[0]) ? -1 : 1) * f(m[4])) / 100), m[2])],
  [rx(`what percent(?:age)? of ${M} is ${M}`), (m) => (f(m[1]) ? `That's ${show((f(m[3]) / f(m[1])) * 100, 2)} percent.` : null)],
  [rx(`(?:what percent(?:age)? is ${M} (?:out )?of ${M}|${M} is what percent(?:age)? of ${M})`), (m) => { const [a, b] = m[1] ? [f(m[1]), f(m[3])] : [f(m[5]), f(m[7])]; return b ? `That's ${show((a / b) * 100, 2)} percent.` : null; }],
  [rx(`${WHAT}(?:(?:a |1 |the )?(half|third|quarter|fourth|fifth|sixth|eighth|tenth)|(\\d) (halves|thirds|quarters|fourths|fifths|sixths|eighths|tenths)) of ${M}`), (m) => thats((m[1] ? PARTS[m[1]] : f(m[2]) * (PARTS[m[3].replace(/s$/, "")] ?? PARTS.half)) * f(m[4]), m[5])],
  [rx(`${WHAT}(double|twice|triple|quadruple) ${M}`), (m) => thats(({ double: 2, twice: 2, triple: 3, quadruple: 4 })[m[1]]! * f(m[2]), m[3])],
  [rx(`${WHAT}(?:the )?(?:average|mean) of ([\\d., and]+)`), (m) => { const v = list(m[1]); return v ? thats(v.reduce((a, b) => a + b, 0) / v.length) : null; }],
  [rx(`${WHAT}(?:the )?(?:sum|total) of ([\\d., and]+)`), (m) => { const v = list(m[1]); return v ? thats(v.reduce((a, b) => a + b, 0)) : null; }],
  [rx(`${WHAT}(?:(\\d+) factorial|(?:the )?factorial of (\\d+))`), (m) => { const n = f(m[1] ?? m[2]); return n <= 18 ? thats(Array.from({ length: n }, (_, i) => i + 1).reduce((a, b) => a * b, 1)) : null; }],
  [rx(`${WHAT}(?:the )?(square|cube) root of ${N}`), (m) => (m[1] === "cube" ? thats(Math.cbrt(f(m[2]))) : f(m[2]) >= 0 ? thats(Math.sqrt(f(m[2]))) : null)],
  [rx(`(?:what is |how much is )?(?:split|divide|splitting|dividing)?\\s*${M} (?:split |divided )?(?:between |among |by |into )?${N} (?:ways|people|friends|of us)`), (m) => (f(m[3]) ? `That's ${amount(f(m[1]) / f(m[3]), m[2])} each.` : null)],
  [rx(`(?:how much|how many|what) (?:is|are|\\w+ (?:are )?in) (a|${N}) dozen`), (m) => thats(12 * (m[1] === "a" ? 1 : f(m[1])))],
];

function list(s: string): number[] | null {
  const parts = s.split(/\s*,\s*(?:and )?|\s+and\s+|\s+/).filter((x) => x && x !== "and");
  const v = parts.map(Number);
  return v.length > 1 && v.every(Number.isFinite) ? v : null;
}

const OPERATOR = /\d\s*(?:\+|\*|\/ |\^|\bx\b|\bplus\b|\bminus\b|\btimes\b|\bmultiplied by\b|\bdivided by\b|\bover\b|\bto the power of\b|\braised to\b|\bsquared\b|\bcubed\b)|\d - \d/;
function sum(t: string): string | null {
  const e = t.replace(rx(`${WHAT}(.+)`), "$1").replace(/\bto the ([2-9])(?:nd|rd|th) power\b/g, "to the power of $1");
  // "9/11" and "24/7" are names; "10/2" is a sum.
  const slash = /^(\d+)\/(\d+)$/.exec(e);
  if (slash) return f(slash[2]) && slash[1] !== slash[2] && f(slash[1]) % f(slash[2]) === 0 ? thats(f(slash[1]) / f(slash[2])) : null;
  // Numbers side by side: "twenty twenty six" is 2026 and "five fifty" 550; anything else is unclear.
  if (/\d \d/.test(e.replace(/\b\d{1,2} \d{2}\b(?! \d)/g, "0"))) return null;
  if (!OPERATOR.test(e) || /\band\b/.test(e)) return null;
  if (/(?:divided by|over|\/) 0(?:\.0+)?$/.test(e)) return "You can't divide by zero.";
  const v = calculate(e);
  return v === null ? null : thats(v);
}

/** "And times 3", "divide that by 2": goes on from the exact answer just given. */
function goOn(t: string, turns: ExactCtx["turns"]): string | null {
  const m = rx(`(?:(times|multiplied by|plus|minus|divided by|add|subtract|take away)|(multiply|divide) (?:that|it) by|(add|subtract|take away)) ${N}(?: (?:to|from) (?:that|it))?`).exec(t);
  const last = turns?.[turns.length - 1];
  const prev = m && last?.who === "me" ? /^That's (-?\d+(?:\.\d+)?)(?: (?:dollars|euros|pounds))?\.$/.exec(last.text.trim()) : null;
  if (!m || !prev) return null;
  const op = (m[1] ?? m[2] ?? m[3])!;
  const [a, b] = [f(prev[1]), f(m[4])];
  if (/divi/.test(op)) return b ? thats(a / b) : "You can't divide by zero.";
  return thats(/times|multipl/.test(op) ? a * b : /plus|add/.test(op) ? a + b : a - b);
}

// ---------- units ----------

interface Unit { names: string[]; kind: string; k: number; plus?: number }
const u = (kind: string, k: number, names: string, plus?: number): Unit => ({ kind, k, names: names.split("|"), plus });
/** `k` = how many of the kind's base unit; temperatures: (value + plus) * k = Celsius. US measures. */
const UNITS: Unit[] = [
  u("len", 1000, "kilometers|kilometer|kilometres|kilometre|km|kms"), u("len", 1, "meters|meter|metres|metre|m"), u("len", 0.01, "centimeters|centimeter|centimetres|centimetre|cm"), u("len", 0.001, "millimeters|millimeter|millimetres|mm"),
  u("len", 1609.344, "miles|mile|mi"), u("len", 0.9144, "yards|yard|yd"), u("len", 0.3048, "feet|foot|ft"), u("len", 0.0254, "inches|inch|in"), u("len", 1852, "nautical miles|nautical mile"),
  u("mass", 1000, "kilograms|kilogram|kilos|kilo|kg|kgs"), u("mass", 1, "grams|gram|g"), u("mass", 0.001, "milligrams|milligram|mg"), u("mass", 453.59237, "pounds|pound|lbs|lb"), u("mass", 28.349523125, "ounces|ounce|oz"), u("mass", 6350.29318, "stone|stones"), u("mass", 907184.74, "tons|ton"), u("mass", 1e6, "tonnes|tonne|metric tons|metric ton"),
  u("vol", 1000, "liters|liter|litres|litre|l"), u("vol", 1, "milliliters|milliliter|millilitres|ml"), u("vol", 3785.411784, "gallons|gallon"), u("vol", 946.352946, "quarts|quart"), u("vol", 473.176473, "pints|pint"), u("vol", 236.5882365, "cups|cup"), u("vol", 29.5735295625, "fluid ounces|fluid ounce|ounces|ounce|oz"), u("vol", 14.78676478125, "tablespoons|tablespoon|tbsp"), u("vol", 4.92892159375, "teaspoons|teaspoon|tsp"),
  u("speed", 0.44704, "miles per hour|miles an hour|mph"), u("speed", 1 / 3.6, "kilometers per hour|kilometres per hour|kilometers an hour|kph|kmh|km/h"), u("speed", 1, "meters per second|metres per second"), u("speed", 1852 / 3600, "knots|knot"),
  u("temp", 1, "celsius|degrees celsius|degrees c|centigrade|c", 0), u("temp", 5 / 9, "fahrenheit|degrees fahrenheit|degrees f|f", -32), u("temp", 1, "kelvin|degrees kelvin|k", -273.15),
  u("data", 1e12, "terabytes|terabyte|tb"), u("data", 1e9, "gigabytes|gigabyte|gigs|gig|gb"), u("data", 1e6, "megabytes|megabyte|megs|mb"), u("data", 1e3, "kilobytes|kilobyte|kb"),
  u("time", 1, "seconds|second"), u("time", 60, "minutes|minute"), u("time", 3600, "hours|hour"), u("time", 86400, "days|day"), u("time", 604800, "weeks|week"),
  u("area", 4046.8564224, "acres|acre"), u("area", 10000, "hectares|hectare"), u("area", 1, "square meters|square meter|square metres"), u("area", 0.09290304, "square feet|square foot"),
];
const NAMES = [...new Set(UNITS.flatMap((x) => x.names))].sort((a, b) => b.length - a.length).join("|");
const LONG = /^(?:in|m|g|l|c|f|k)$/;
const spoken = (x: Unit, v: number) => (x.kind === "temp" ? `degrees ${x.names[0]}`.replace("degrees kelvin", "kelvin") : v === 1 ? (x.names.find((n) => !n.endsWith("s") && n.length > 2 && n !== "feet" && n !== "inches") ?? x.names[0]) : x.names[0]);

/** `value` of one unit in another, said out loud; null when the two don't measure the same thing. */
function convert(value: number, from: string, to: string, shown?: string): string | null {
  const pairs = UNITS.filter((a) => a.names.includes(from)).flatMap((a) => UNITS.filter((b) => b.kind === a.kind && b.names.includes(to)).map((b) => [a, b] as const));
  const hit = pairs[0];
  if (!hit || hit[0] === hit[1]) return null;
  const [a, b] = hit;
  const v = a.kind === "temp" ? ((value + a.plus!) * a.k) / b.k - b.plus! : (value * a.k) / b.k;
  if (!Number.isFinite(v)) return null;
  const places = Math.abs(v) >= 100 ? 1 : Math.abs(v) >= 1 ? 2 : 4;
  const r = Number(v.toFixed(a.kind === "temp" ? 1 : places));
  return `${shown ?? `${show(value)} ${spoken(a, value)}`} is ${Math.abs(r - v) > 1e-9 ? "about " : ""}${show(r)} ${spoken(b, r)}.`;
}

const Q = `(?:what is |how (?:much|tall|long|far|heavy|fast|hot|cold|big) is |convert )?`;
const TO = "(?: in| to| into| as| in to)";
const FROM_TO = rx(`${Q}(?:(a|an) |${N} ?)(${NAMES})${TO} (${NAMES})`);
const TALL = rx(`${Q}${N} (?:feet|foot|ft)(?: and)? ${N}(?: inches| inch| in)?${TO} (${NAMES})`);
const MANY = rx(`how many (${NAMES}) (?:are |is )?(?:there )?(?:in |is |are |make |make up )?(?:(a|an|1) |${N} ?)(${NAMES})`);

function units(t: string): string | null {
  let m = TALL.exec(t);
  if (m) return f(m[2]) < 12 ? convert(f(m[1]) * 12 + f(m[2]), "inches", m[3], `${show(f(m[1]))} foot ${show(f(m[2]))}`) : null;
  m = FROM_TO.exec(t);
  // "5 in 10" style leftovers: a lone letter only counts as a unit next to a number.
  if (m && !(m[1] && LONG.test(m[3]))) return convert(m[1] ? 1 : f(m[2]), m[3], m[4]);
  m = MANY.exec(t);
  return m ? convert(m[2] ? 1 : f(m[3]), m[4], m[1]) : null;
}

/** The commands that only work something out; the exact answer replaces them (they lose the point in "7.5"). */
const SUMS = new Set(["calc", "convert"]);
/** May an exact answer go before what voice control decided? Never before another command or the owner's correction. */
export const exactFirst = (d: { kind: string; steps?: { action: string }[] }) => d.kind !== "correction" && (d.kind !== "run" || (d.steps ?? []).every((s) => SUMS.has(s.action)));

/** The exact answer to a whole question, ready to say, or null (not this kind of question). */
export function exactAnswer(text: string, ctx: ExactCtx): string | null {
  if (!text.trim() || text.length > 160) return null;
  const t = plainForm(text);
  if (!t) return null;
  for (const [re, fn] of MATH) {
    const m = re.exec(t);
    const a = m && fn(m);
    if (a) return a;
  }
  return goOn(t, ctx.turns) ?? units(t) ?? dateAnswer(t, ctx.now) ?? sum(t);
}
