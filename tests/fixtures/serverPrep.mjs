// A copy of the voice server's text preparation (orpheus-server/textprep.js: cleanup, spokenNumbers, ABBR), so the
// reading tests can check that the server does not undo or double what Omnex already prepared. Keep it as the server has it.
/* eslint-disable */
// ---------- numbers ----------
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function numWords(n) {
  n = Math.floor(n);
  if (n < 0) return 'minus ' + numWords(-n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + numWords(n % 100) : '');
  if (n < 1e6) return numWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + numWords(n % 1000) : '');
  if (n < 1e9) return numWords(Math.floor(n / 1e6)) + ' million' + (n % 1e6 ? ' ' + numWords(n % 1e6) : '');
  return String(n).split('').map(d => ONES[d]).join(' ');
}
// Years and 4-digit codes read in pairs ("twenty twenty six", "eighty ninety five"); x00 as "nineteen hundred".
function pairWords(n) {
  const hi = Math.floor(n / 100), lo = n % 100;
  if (lo === 0) return numWords(hi) + ' hundred';
  return numWords(hi) + ' ' + (lo < 10 ? 'oh ' + ONES[lo] : numWords(lo));
}
function intWords(s, ctx = '') {
  const n = Number(s.replace(/,/g, ''));
  if (!Number.isFinite(n)) return s;
  if (/^0\d/.test(s)) return s.split('').map(d => ONES[d]).join(' '); // codes like 007
  if (s.length === 4 && !s.includes(',') && (/(port|year|in|since|from|until|of|room|model)\s*$/i.test(ctx) || (n >= 1100 && n <= 2099))) return pairWords(n);
  return numWords(n);
}
const UNITS = { '%': 'percent', 'gb': 'gigabytes', 'mb': 'megabytes', 'kb': 'kilobytes', 'tb': 'terabytes', 'ghz': 'gigahertz', 'mhz': 'megahertz', 'ms': 'milliseconds', 'fps': 'frames per second', 'km': 'kilometers', 'kg': 'kilograms', 'mph': 'miles per hour', 'kph': 'kilometers per hour' };
const ABBR = [[/\be\.g\./gi, 'for example'], [/\bi\.e\./gi, 'that is'], [/\betc\./gi, 'et cetera'], [/\bvs\.?(?=\s)/gi, 'versus'], [/\bDr\.(?=\s)/g, 'Doctor'], [/\bMr\.(?=\s)/g, 'Mister'], [/\bMrs\.(?=\s)/g, 'Missus'], [/\bMs\.(?=\s)/g, 'Miz'], [/\bSt\.(?=\s)/g, 'Saint'], [/\bapprox\.(?=\s)/gi, 'about'], [/\bmins?\b/gi, 'minutes'], [/\bsecs?\b/gi, 'seconds'], [/\bhrs?\b/gi, 'hours']];

// Markdown, emoji and symbols that Orpheus would otherwise read or stumble over.
function cleanup(t) {
  return String(t)
    .replace(/```[\s\S]*?```/g, ' ')                       // code blocks are not spoken
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')                  // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')                // links -> their text
    .replace(/https?:\/\/(www\.)?([^\s/]+)\S*/gi, (m, w, host) => host.replace(/\./g, ' dot '))
    .replace(/^\s*(#{1,6}|[-*+]|\d+[.)])\s+/gm, '')         // headings, bullets, list numbers
    .replace(/(?<![A-Za-z0-9])(\*\*|__|\*|_|~~)(\S[^*_~]*?)\1(?![A-Za-z0-9])/g, '$2') // bold/italic/strike
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '') // emoji
    .replace(/\u2026|\.{3,}/g, '.')                         // "Still thinking..." -> one full stop
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, ', ')
    .replace(/\s*&\s*/g, ' and ').replace(/\s+\+\s+/g, ' plus ').replace(/(\w)@(\w)/g, '$1 at $2')
    .replace(/[#*_~^|<>{}\[\]\\]/g, (c) => (c === '<' || c === '>') ? c : ' ')
    .replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').trim();
}

function spokenNumbers(t) {
  return t
    // times: 3:45 PM, 10:00, 3:05 am
    .replace(/\b(\d{1,2}):(\d{2})\s*([ap])\.?\s?m\.?(?![a-z])/gi, (m, h, mm, ap) => timeWords(h, mm) + ' ' + ap.toUpperCase() + ' M')
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (m, h, mm) => timeWords(h, mm))
    .replace(/\b(\d{1,2})\s*([ap])\.?m\.?(?![a-z])/gi, (m, h, ap) => numWords(+h) + ' ' + ap.toUpperCase() + ' M')
    // money
    .replace(/\$(\d[\d,]*)(?:\.(\d{2}))?\b/g, (m, d, c) => intWords(d) + (Number(d.replace(/,/g, '')) === 1 ? ' dollar' : ' dollars') + (c && +c ? ' and ' + numWords(+c) + ' cents' : ''))
    // temperatures
    .replace(/(\d)\s*°\s*([CF])\b/g, (m, d, u) => d + (u === 'C' ? ' degrees Celsius' : ' degrees'))
    .replace(/(\d)\s*°/g, '$1 degrees')
    // version numbers: v5.12.0 / version 5.12 -> "five point twelve point oh"
    .replace(/\b[vV]?(\d+)\.(\d+)(?:\.(\d+))?\b(?!\.\d)/g, (m, a, b, c, off, all) => {
      const ver = /^[vV]/.test(m) || /version\s*$/i.test(all.slice(0, off)) || c !== undefined;
      if (ver) return [a, b, c].filter(x => x !== undefined).map(x => x === '0' ? 'oh' : numWords(+x)).join(' point ');
      return numWords(+a) + ' point ' + b.split('').map(d => ONES[d]).join(' ');
    })
    // percents and units after numbers
    .replace(/(\d[\d,]*)\s*(%|GB|MB|KB|TB|GHz|MHz|ms|fps|km|kg|mph|kph)(?![A-Za-z])/gi, (m, d, u) => d + ' ' + UNITS[u.toLowerCase()])
    // ordinals
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (m, d) => ordinal(+d))
    // plain integers (with thousands commas)
    .replace(/\b\d{1,3}(?:,\d{3})+\b|\b\d+\b/g, (m, off, all) => intWords(m, all.slice(Math.max(0, off - 12), off)));
}
function timeWords(h, mm) {
  const H = numWords(+h), M = +mm;
  if (M === 0) return H + " o'clock";
  return H + ' ' + (M < 10 ? 'oh ' + ONES[M] : numWords(M));
}
function ordinal(n) {
  const special = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
  const w = numWords(n).split(' '), last = w.pop();
  const o = special[last] || (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th');
  return [...w, o].join(' ');
}

/** What the server makes of the text before its final full stop. */
export function serverPrep(t) {
  let say = spokenNumbers(cleanup(t));
  for (const [re, w] of ABBR) say = say.replace(re, w);
  return say.replace(/\s+/g, " ").trim();
}
