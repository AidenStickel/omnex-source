// Argus Control: colors and brightness words, said aloud (zero tokens). "red", "warm white", "dark blue",
// "#ff8800" or "hex ff8800" → a hex color; "dim", "brighter", "50 percent" → a brightness. Tests:
// tests/ui/argusControl.test.mjs.

export const COLORS: Record<string, string> = {
  red: "#ff0000", crimson: "#dc143c", maroon: "#800000", orange: "#ff6a00", amber: "#ffb000", gold: "#ffd700", yellow: "#ffff00",
  lime: "#a0ff00", green: "#00ff00", "forest green": "#228b22", mint: "#3dffb0", teal: "#00c0a0", cyan: "#00ffff", aqua: "#00ffff",
  "sky blue": "#5ac8ff", "light blue": "#7ec8ff", blue: "#0040ff", "dark blue": "#0010a0", navy: "#000080", "ice blue": "#9fe8ff",
  indigo: "#4b00ff", purple: "#8000ff", violet: "#9a40ff", lavender: "#b48cff", magenta: "#ff00ff", pink: "#ff3cbe", "hot pink": "#ff1493",
  white: "#ffffff", "warm white": "#ffc27a", "cool white": "#d8ecff", "soft white": "#ffe2b8", "argus blue": "#2fe6ff", "argus cyan": "#2fe6ff",
};

const HEX = /^(?:#|hex |hash )?([0-9a-f]{6})$/;

/** A color said aloud → "#rrggbb", or null. */
export function colorHex(words: string): string | null {
  const w = words.trim().toLowerCase().replace(/\s+/g, " ").replace(/^(the color |colou?r )/, "").replace(/ (colou?r|light|lights)$/, "");
  if (COLORS[w]) return COLORS[w];
  const m = w.match(HEX);
  return m ? `#${m[1]}` : null;
}

/** The spoken name of a color Omnex knows, else its hex. */
export function colorName(hex: string): string {
  const h = hex.toLowerCase();
  return Object.entries(COLORS).find(([, v]) => v === h)?.[0] ?? h;
}

export const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace("#", ""), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const two = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
/** A color at `pct` percent of its brightness (dimming without SignalRGB's API). */
export function darken(hex: string, pct: number): string {
  const f = Math.max(0, Math.min(100, pct)) / 100;
  return `#${hexRgb(hex).map((c) => two(c * f)).join("")}`;
}

/** "dim" / "brighter" / "50 percent" / "half" / "full" → a target brightness from the current one. */
export function brightnessFor(words: string, current: number): number | null {
  const w = words.trim().toLowerCase();
  const n = w.match(/(\d{1,3})\s*(%|percent)?/);
  if (n) return Math.max(0, Math.min(100, Number(n[1])));
  if (/^(full|max|maximum|all the way up)/.test(w)) return 100;
  if (/^half/.test(w)) return 50;
  if (/^(low|very dim|dimmest)/.test(w)) return 10;
  if (/(brighter|up|more)/.test(w)) return Math.min(100, Math.max(current, 0) + 25);
  if (/(dim|darker|down|less|lower)/.test(w)) return Math.max(5, (current > 0 ? current : 100) - 30);
  return null;
}
