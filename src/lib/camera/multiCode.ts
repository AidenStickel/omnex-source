// Camera gap 5: every QR code and barcode in one picture. ZXing's JavaScript port has no GenericMultipleBarcodeReader,
// so this does the same thing: decode once, then look again left of, right of, above and below the code it found
// (recursively, a few levels deep), and keep every new code. Plus the live scan list that keeps adding new codes.
// Pure: the decoder is passed in. Tests: tests/ui/cameraScan.test.mjs.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Found {
  format: string;
  text: string;
  /** The code's corner points in the whole picture. */
  points: { x: number; y: number }[];
}

/** Decodes one region of the picture (null when there's no code in it). Points come back in region coordinates. */
export type DecodeRegion = (r: Rect) => Found | null;

const MIN = 40;
const MAX_DEPTH = 4;

/** Every code in a width × height picture. */
export function decodeAll(width: number, height: number, decode: DecodeRegion, maxCodes = 20): Found[] {
  const out: Found[] = [];
  const seen = new Set<string>();
  const walk = (r: Rect, depth: number) => {
    if (depth > MAX_DEPTH || r.w < MIN || r.h < MIN || out.length >= maxCodes) return;
    let f: Found | null = null;
    try {
      f = decode(r);
    } catch {
      f = null;
    }
    if (!f) return;
    const pts = f.points.map((p) => ({ x: p.x + r.x, y: p.y + r.y }));
    const key = `${f.format}\u0000${f.text}`;
    // A code found again (a barcode's bars reach into the strip above it) isn't searched around again.
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...f, points: pts });
    if (!pts.length) return;
    const x0 = Math.min(...pts.map((p) => p.x));
    const x1 = Math.max(...pts.map((p) => p.x));
    const y0 = Math.min(...pts.map((p) => p.y));
    const y1 = Math.max(...pts.map((p) => p.y));
    const right = r.x + r.w;
    const bottom = r.y + r.h;
    // The four sides around the code, each the full height or width of the region.
    walk({ x: r.x, y: r.y, w: Math.floor(x0 - r.x), h: r.h }, depth + 1);
    walk({ x: Math.ceil(x1), y: r.y, w: Math.floor(right - x1), h: r.h }, depth + 1);
    walk({ x: r.x, y: r.y, w: r.w, h: Math.floor(y0 - r.y) }, depth + 1);
    walk({ x: r.x, y: Math.ceil(y1), w: r.w, h: Math.floor(bottom - y1) }, depth + 1);
  };
  walk({ x: 0, y: 0, w: width, h: height }, 0);
  return out;
}

/** The live scan list: new codes go on top, a code already in the list only moves up when it's seen again after a
 *  while (no flicker), at most `max` codes. */
export function addCodes(list: { format: string; text: string; at: number }[], found: { format: string; text: string }[], now: number, max = 50) {
  let out = [...list];
  let added = 0;
  for (const f of found) {
    const i = out.findIndex((c) => c.text === f.text && c.format === f.format);
    if (i < 0) {
      out = [{ ...f, at: now }, ...out];
      added++;
    } else if (now - out[i].at > 30000) {
      const [c] = out.splice(i, 1);
      out = [{ ...c, at: now }, ...out];
    }
  }
  return { list: out.slice(0, max), added };
}
