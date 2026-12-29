// Numbers in words, the British way ("one hundred and five"), for the reading rules in sayText.ts.
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: [number, string][] = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];

/** Digits one at a time, zero said "oh": codes, phone numbers, addresses. */
export const digits = (s: string): string => [...s.replace(/\D/g, "")].map((d) => (d === "0" ? "oh" : ONES[+d])).join(" ");

/** A whole number in words. */
export function cardinal(n: number): string {
  if (n < 0) return `minus ${cardinal(-n)}`;
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${cardinal(n % 100)}` : ""}`;
  if (n >= 1e15) return digits(String(n));
  const [size, name] = SCALES.find(([v]) => n >= v)!;
  const rest = n % size;
  return `${cardinal(Math.floor(n / size))} ${name}${rest ? ` ${rest < 100 ? "and " : ""}${cardinal(rest)}` : ""}`;
}

/** "3", "1,234", "3.14", "007" in words. */
export function numberWords(s: string): string {
  const [whole, frac] = s.replace(/,/g, "").split(".");
  if (/^0\d/.test(whole) || whole.length > 15) return digits(whole + (frac ?? ""));
  const w = cardinal(Number(whole));
  return frac === undefined ? w : `${w} point ${[...frac].map((d) => ONES[+d]).join(" ")}`;
}

export function ordinal(n: number): string {
  const special: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
  const words = cardinal(n).split(" ");
  const last = words.pop()!;
  return [...words, special[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`)].join(" ");
}

/** Read in pairs: years, model numbers, ports ("eighty ninety five"). */
export function pairs(n: number): string {
  const hi = Math.floor(n / 100);
  const lo = n % 100;
  if (!lo) return `${cardinal(hi)} hundred`;
  return `${cardinal(hi)} ${lo < 10 ? `oh ${ONES[lo]}` : cardinal(lo)}`;
}

export const year = (y: number): string => (y >= 2000 && y < 2010 ? cardinal(y) : pairs(y));

/** "90" -> "nineties" (after "nineteen" for a full year). */
export function decade(n: number): string {
  const tens = TENS[Math.floor((n % 100) / 10)].replace(/y$/, "ies");
  return n >= 100 ? `${cardinal(Math.floor(n / 100))} ${tens}` : tens;
}
