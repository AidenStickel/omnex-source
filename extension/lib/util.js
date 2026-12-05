// Small helpers shared by the service worker modules.

export const EXT_VERSION = chrome.runtime.getManifest().version;

export const uuid = () => crypto.randomUUID();

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Rejects with `msg` when `p` takes longer than `ms`. */
export function withTimeout(p, ms, msg) {
  let t;
  return Promise.race([
    p.finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg || 'Timed out.')), ms); }),
  ]);
}

export const errText = (e) => String((e && e.message) || e || 'Unknown error');

/** Which browser this is, as a short lowercase name. */
export function browserName() {
  const ua = navigator.userAgent || '';
  const brands = (navigator.userAgentData?.brands || []).map((b) => b.brand);
  if (brands.includes('Microsoft Edge') || /Edg\//.test(ua)) return 'edge';
  if (brands.includes('Opera') || /OPR\//.test(ua)) return 'opera';
  if (brands.includes('Vivaldi') || /Vivaldi/.test(ua)) return 'vivaldi';
  if (brands.includes('Brave') || navigator.brave) return 'brave';
  if (brands.includes('Google Chrome')) return 'chrome';
  return 'chromium';
}

export function browserVersion() {
  const m = (navigator.userAgent || '').match(/Chrom(?:e|ium)\/([\d.]+)/);
  return m ? m[1] : '';
}

/** 13 to 19 digits that pass the Luhn check: looks like a card number. */
export function looksLikeCardNumber(text) {
  const digits = String(text || '').replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** 5.12 (BRW-13): a card number anywhere in the text ("my card is 4111 1111 1111 1111, thanks"). */
export function containsCardNumber(text) {
  const runs = String(text || '').match(/\d[\d\s-]{11,30}\d/g) || [];
  for (const r of runs) {
    // Whole groups only ("4111 1111 1111 1111" next to "503 555 0182"), never digits cut out of a longer number.
    const groups = r.split(/[\s-]+/).filter(Boolean);
    for (let i = 0; i < groups.length; i++) {
      let digits = '';
      for (let j = i; j < groups.length && digits.length < 19; j++) {
        digits += groups[j];
        if (digits.length >= 13 && looksLikeCardNumber(digits)) return true;
      }
    }
  }
  return false;
}

/** Width and height of a base64 JPEG, read from its SOF marker. */
export function jpegSize(b64) {
  try {
    const bin = atob(b64.slice(0, 200000));
    let i = 2;
    while (i < bin.length) {
      if (bin.charCodeAt(i) !== 0xff) { i++; continue; }
      const marker = bin.charCodeAt(i + 1);
      const len = (bin.charCodeAt(i + 2) << 8) | bin.charCodeAt(i + 3);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = (bin.charCodeAt(i + 5) << 8) | bin.charCodeAt(i + 6);
        const width = (bin.charCodeAt(i + 7) << 8) | bin.charCodeAt(i + 8);
        return { width, height };
      }
      i += 2 + len;
    }
  } catch { /* fall through */ }
  return { width: 0, height: 0 };
}

/** The URL without its #fragment, used to match highlights to a page. */
export function pageKey(url) {
  try { const u = new URL(url); u.hash = ''; return u.href; } catch { return String(url || ''); }
}

export const isWebUrl = (url) => /^https?:\/\//i.test(url || '') || /^file:\/\//i.test(url || '');
