// Voice control: everyday helpers with no AI and no browser APIs (tested in tests/ui/voiceSmart.test.mjs):
// spoken numbers, durations, safe arithmetic (no eval) and unit conversion.

const ONES: Record<string, number> = { zero: 0, oh: 0, one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "forty two" -> "42", "one hundred and five" -> "105". Leaves "a"/"an" alone unless a unit follows. */
export function numberWordsToDigits(s: string): string {
  const toks = s.split(" ");
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    const isNum = (x: string | undefined) => x !== undefined && (x in TENS || (x in ONES && x !== "a" && x !== "an" && x !== "oh") || x === "hundred" || x === "thousand");
    if (!isNum(w)) {
      out.push(w);
      continue;
    }
    let total = 0;
    let cur = 0;
    let j = i;
    for (; j < toks.length; j++) {
      const t = toks[j];
      // "one hundred and five" joins; "between one and ten" doesn't.
      if (t === "and" && isNum(toks[j + 1]) && (toks[j - 1] === "hundred" || toks[j - 1] === "thousand")) continue;
      // Only words that go together join: "twenty six" is 26, "twenty twenty six" is 20 26 and "one four" is 1 4.
      if (t in TENS) {
        if (j > i && cur % 100) break;
        cur += TENS[t];
      } else if (t in ONES && t !== "a" && t !== "an" && t !== "oh") {
        const v = ONES[t];
        const fits = v > 0 && toks[j - 1] !== "zero" && (v < 10 ? cur % 10 === 0 && cur % 100 !== 10 : cur % 100 === 0);
        if (j > i && !fits) break;
        cur += v;
      } else if (t === "hundred") cur = (cur || 1) * 100;
      else if (t === "thousand") {
        total += (cur || 1) * 1000;
        cur = 0;
      } else break;
    }
    out.push(String(total + cur));
    i = j - 1;
  }
  return out.join(" ");
}

const UNIT_SECONDS: [RegExp, number][] = [
  [/^(s|sec|secs|second|seconds)$/, 1],
  [/^(m|min|mins|minute|minutes)$/, 60],
  [/^(h|hr|hrs|hour|hours)$/, 3600],
];

/** "5 minutes", "an hour and a half", "90 seconds", "1 hour 20 minutes", "half an hour" -> seconds (null if none). */
export function parseDuration(spoken: string): number | null {
  let t = numberWordsToDigits(spoken.toLowerCase().replace(/[^a-z0-9. ]+/g, " ").replace(/\s+/g, " ").trim());
  t = t.replace(/\bhalf an? hour\b/g, "30 minutes").replace(/\bquarter of an hour\b/g, "15 minutes").replace(/\ban? (hour|minute|second)\b/g, "1 $1");
  let total = 0;
  let found = false;
  const re = /(\d+(?:\.\d+)?)\s*([a-z]+)(?:\s+and\s+a\s+half)?/g;
  for (const m of t.matchAll(re)) {
    const unit = UNIT_SECONDS.find(([r]) => r.test(m[2]));
    if (!unit) continue;
    found = true;
    const half = m[0].includes("and a half") ? 0.5 : 0;
    total += (Number(m[1]) + half) * unit[1];
  }
  return found && total > 0 ? Math.round(total) : null;
}

export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? "" : "s"}` : "");
  return [part(h, "hour"), part(m, "minute"), part(s, "second")].filter(Boolean).join(" ") || "0 seconds";
}

const OPS: [RegExp, string][] = [
  [/\b(plus|add|and)\b/g, "+"],
  [/\b(minus|less|take away)\b/g, "-"],
  [/\b(times|multiplied by|x)\b/g, "*"],
  [/\b(divided by|over)\b/g, "/"],
  [/\b(to the power of|raised to)\b/g, "^"],
  [/\bsquared\b/g, "^2"],
  [/\bcubed\b/g, "^3"],
];

/** Safe arithmetic from speech: "what is 12 times 7" -> 84. Only numbers, + - * / ^ % ( ) and "percent of". */
export function calculate(spoken: string): number | null {
  let t = numberWordsToDigits(spoken.toLowerCase()).replace(/,/g, "").replace(/^(what is|whats|what's|calculate|compute|how much is|work out)\s+/, "").replace(/[?=]+$/, "").trim();
  const pct = t.match(/^(\d+(?:\.\d+)?)\s*(?:percent|%)\s*of\s*(\d+(?:\.\d+)?)$/);
  if (pct) return round((Number(pct[1]) / 100) * Number(pct[2]));
  const sq = t.match(/^(?:the )?square root of (\d+(?:\.\d+)?)$/);
  if (sq) return round(Math.sqrt(Number(sq[1])));
  for (const [re, op] of OPS) t = t.replace(re, ` ${op} `);
  t = t.replace(/\s+/g, "");
  if (!t || !/^[\d.+\-*/^()%]+$/.test(t) || !/\d/.test(t) || !/[+\-*/^%]/.test(t.replace(/^-/, ""))) return null;
  let i = 0;
  const peek = () => t[i];
  const num = (): number => {
    if (peek() === "(") {
      i++;
      const v = expr();
      if (peek() !== ")") throw new Error("paren");
      i++;
      return v;
    }
    if (peek() === "-") {
      i++;
      return -num();
    }
    const m = t.slice(i).match(/^\d+(\.\d+)?/);
    if (!m) throw new Error("num");
    i += m[0].length;
    return Number(m[0]);
  };
  const pow = (): number => {
    const b = num();
    if (peek() === "^") {
      i++;
      return b ** pow();
    }
    return b;
  };
  const term = (): number => {
    let v = pow();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = t[i++];
      const r = pow();
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  };
  const expr = (): number => {
    let v = term();
    while (peek() === "+" || peek() === "-") {
      const op = t[i++];
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  try {
    const v = expr();
    return i === t.length && Number.isFinite(v) ? round(v) : null;
  } catch {
    return null;
  }
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;

type Unit = { names: string[]; kind: string; toBase: (v: number) => number; fromBase: (v: number) => number };
const lin = (names: string[], kind: string, f: number): Unit => ({ names, kind, toBase: (v) => v * f, fromBase: (v) => v / f });
const UNITS: Unit[] = [
  lin(["km", "kilometer", "kilometers", "kilometre", "kilometres"], "len", 1000),
  lin(["m", "meter", "meters", "metre", "metres"], "len", 1),
  lin(["cm", "centimeter", "centimeters"], "len", 0.01),
  lin(["mm", "millimeter", "millimeters"], "len", 0.001),
  lin(["mile", "miles", "mi"], "len", 1609.344),
  lin(["yard", "yards", "yd"], "len", 0.9144),
  lin(["foot", "feet", "ft"], "len", 0.3048),
  lin(["inch", "inches", "in"], "len", 0.0254),
  lin(["kg", "kilo", "kilos", "kilogram", "kilograms"], "mass", 1),
  lin(["g", "gram", "grams"], "mass", 0.001),
  lin(["lb", "lbs", "pound", "pounds"], "mass", 0.45359237),
  lin(["oz", "ounce", "ounces"], "mass", 0.028349523125),
  lin(["l", "liter", "liters", "litre", "litres"], "vol", 1),
  lin(["ml", "milliliter", "milliliters"], "vol", 0.001),
  lin(["gallon", "gallons", "gal"], "vol", 3.785411784),
  lin(["cup", "cups"], "vol", 0.2365882365),
  lin(["gb", "gigabyte", "gigabytes"], "data", 1e9),
  lin(["mb", "megabyte", "megabytes"], "data", 1e6),
  lin(["tb", "terabyte", "terabytes"], "data", 1e12),
  lin(["mph", "miles per hour"], "speed", 0.44704),
  lin(["kph", "km/h", "kilometers per hour"], "speed", 0.2777777778),
  { names: ["c", "celsius", "degrees celsius", "centigrade"], kind: "temp", toBase: (v) => v, fromBase: (v) => v },
  { names: ["f", "fahrenheit", "degrees fahrenheit"], kind: "temp", toBase: (v) => ((v - 32) * 5) / 9, fromBase: (v) => (v * 9) / 5 + 32 },
  { names: ["k", "kelvin"], kind: "temp", toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15 },
];
function unitOf(s: string): Unit | undefined {
  const c = s.trim().toLowerCase();
  return UNITS.find((u) => u.names.includes(c)) ?? UNITS.find((u) => u.names.includes(c.replace(/^degrees? /, "")));
}

/** "convert 5 miles to km", "how many feet in 3 meters", "100 fahrenheit in celsius" -> { value, text }. */
export function convertUnits(spoken: string): { value: number; text: string } | null {
  const t = numberWordsToDigits(spoken.toLowerCase().replace(/[?]/g, "")).replace(/\s+/g, " ").trim();
  let m = t.match(/^(?:convert |what is |whats )?(-?\d+(?:\.\d+)?) ?([a-z/ ]+?) (?:to|in|into|as) ([a-z/ ]+)$/);
  let value: number, from: string, to: string;
  if (m) [value, from, to] = [Number(m[1]), m[2], m[3]];
  else {
    m = t.match(/^how many ([a-z/ ]+?) (?:are )?(?:in|is) (-?\d+(?:\.\d+)?) ?([a-z/ ]+)$/);
    if (!m) return null;
    [value, from, to] = [Number(m[2]), m[3], m[1]];
  }
  const a = unitOf(from);
  const b = unitOf(to);
  if (!a || !b || a.kind !== b.kind) return null;
  const v = round(b.fromBase(a.toBase(value)));
  const shown = Math.abs(v) >= 100 ? Math.round(v * 10) / 10 : Math.round(v * 1000) / 1000;
  return { value: v, text: `${value} ${from.trim()} is ${shown} ${to.trim()}` };
}
