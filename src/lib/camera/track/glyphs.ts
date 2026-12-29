// Camera Part 4: the air-drawing recognizer's built-in templates: shapes, digits 0–9, print capitals A–Z and
// lowercase a–z, and the air commands, drawn the common ways (one stroke or several; $Q ignores order and direction,
// so only shapes that really look different need a second version). Made from lines and arcs in a box (y down).
// Your own drawings are added on top (calibration and confirmed guesses). Pure.
import type { Pt } from "./dollarQ.ts";

export type GlyphSet = "shapes" | "digits" | "upper" | "lower" | "commands";
export interface Glyph {
  name: string;
  set: GlyphSet;
  strokes: Pt[][];
}

/** A polyline through x, y pairs. */
const L = (...xy: number[]): Pt[] => Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[i * 2], y: xy[i * 2 + 1] }));
/** An arc (degrees; 0 = right, 90 = down, so increasing angles turn clockwise on screen). */
function A(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Pt[] {
  const n = Math.max(6, Math.round(Math.abs(a1 - a0) / 12));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
}
/** One stroke from several parts. */
const S = (...parts: Pt[][]): Pt[] => parts.flat();
const g = (set: GlyphSet, name: string, ...strokes: Pt[][]): Glyph => ({ name, set, strokes });

const star = () => L(...Array.from({ length: 6 }, (_, i) => {
  const a = ((-90 + i * 144) * Math.PI) / 180;
  return [0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)];
}).flat());
const spiral = (turns: number) => L(...Array.from({ length: 60 }, (_, i) => {
  const t = i / 59;
  const a = t * turns * 2 * Math.PI;
  return [0.5 + (0.04 + 0.46 * t) * Math.cos(a), 0.5 + (0.04 + 0.46 * t) * Math.sin(a)];
}).flat());
const heart = () => S(L(0.5, 0.95, 0.07, 0.45), A(0.28, 0.3, 0.23, 0.23, 140, 360), A(0.72, 0.3, 0.23, 0.23, 180, 400), L(0.93, 0.45, 0.5, 0.95));

const SHAPES: Glyph[] = [
  g("shapes", "circle", A(0.5, 0.5, 0.5, 0.5, 0, 360)),
  g("shapes", "square", L(0, 0, 1, 0, 1, 1, 0, 1, 0, 0)),
  g("shapes", "triangle", L(0.5, 0, 1, 0.88, 0, 0.88, 0.5, 0)),
  g("shapes", "star", star()),
  g("shapes", "heart", heart()),
  g("shapes", "line", L(0, 0.5, 1, 0.5)),
  g("shapes", "line", L(0, 0, 1, 1)),
  g("shapes", "line", L(0, 1, 1, 0)),
  g("shapes", "check", L(0, 0.55, 0.35, 0.95, 1, 0)),
  g("shapes", "x", L(0, 0, 1, 1), L(1, 0, 0, 1)),
  g("shapes", "arrow", L(0, 0.5, 1, 0.5, 0.72, 0.22, 1, 0.5, 0.72, 0.78)),
  g("shapes", "arrow", L(0, 0.5, 1, 0.5), L(0.72, 0.22, 1, 0.5, 0.72, 0.78)),
  g("shapes", "spiral", spiral(2.5)),
  g("shapes", "diamond", L(0.5, 0, 0.85, 0.5, 0.5, 1, 0.15, 0.5, 0.5, 0)),
];

const DIGITS: Glyph[] = [
  g("digits", "0", A(0.5, 0.5, 0.32, 0.5, -90, 270)),
  g("digits", "1", L(0.5, 0, 0.5, 1)),
  g("digits", "1", L(0.28, 0.22, 0.5, 0, 0.5, 1)),
  g("digits", "1", L(0.28, 0.22, 0.5, 0, 0.5, 1), L(0.25, 1, 0.75, 1)),
  g("digits", "2", S(A(0.5, 0.28, 0.33, 0.27, 195, 380), L(0.1, 1, 0.9, 1))),
  g("digits", "3", S(A(0.5, 0.26, 0.3, 0.24, 200, 450), A(0.5, 0.74, 0.34, 0.26, 270, 520))),
  g("digits", "4", L(0.7, 1, 0.7, 0, 0.05, 0.68, 0.95, 0.68)),
  g("digits", "4", L(0.25, 0, 0.1, 0.62, 0.9, 0.62), L(0.68, 0.25, 0.68, 1)),
  g("digits", "5", S(L(0.85, 0, 0.25, 0, 0.2, 0.45), A(0.5, 0.7, 0.36, 0.3, 230, 515))),
  g("digits", "5", S(L(0.25, 0, 0.2, 0.45), A(0.5, 0.7, 0.36, 0.3, 230, 515)), L(0.25, 0, 0.85, 0)),
  g("digits", "6", S(L(0.75, 0.02, 0.45, 0.15, 0.25, 0.42), A(0.5, 0.7, 0.28, 0.3, 180, 540))),
  g("digits", "7", L(0.05, 0, 0.95, 0, 0.4, 1)),
  g("digits", "7", L(0.05, 0, 0.95, 0, 0.4, 1), L(0.35, 0.5, 0.78, 0.5)),
  g("digits", "8", S(A(0.5, 0.25, 0.24, 0.25, 90, 450), A(0.5, 0.74, 0.28, 0.26, 270, 630))),
  g("digits", "9", S(A(0.45, 0.3, 0.3, 0.28, 0, 360), L(0.75, 0.3, 0.72, 1))),
];

const UPPER: Glyph[] = [
  g("upper", "A", L(0, 1, 0.5, 0, 1, 1), L(0.22, 0.58, 0.78, 0.58)),
  g("upper", "A", L(0, 1, 0.5, 0, 1, 1)),
  g("upper", "B", L(0.1, 0, 0.1, 1), S(L(0.1, 0, 0.55, 0), A(0.55, 0.24, 0.3, 0.24, 270, 450), L(0.55, 0.48, 0.1, 0.48, 0.6, 0.48), A(0.6, 0.74, 0.33, 0.26, 270, 450), L(0.6, 1, 0.1, 1))),
  g("upper", "C", A(0.55, 0.5, 0.45, 0.5, 320, 40)),
  g("upper", "D", L(0.1, 0, 0.1, 1), S(L(0.1, 0, 0.4, 0), A(0.4, 0.5, 0.5, 0.5, 270, 450), L(0.4, 1, 0.1, 1))),
  g("upper", "E", L(0.9, 0, 0.1, 0, 0.1, 1, 0.9, 1), L(0.1, 0.5, 0.75, 0.5)),
  g("upper", "E", L(0.9, 0, 0.1, 0), L(0.1, 0, 0.1, 1), L(0.1, 1, 0.9, 1), L(0.1, 0.5, 0.75, 0.5)),
  g("upper", "F", L(0.9, 0, 0.1, 0, 0.1, 1), L(0.1, 0.48, 0.7, 0.48)),
  g("upper", "G", S(A(0.55, 0.5, 0.42, 0.5, 315, 25), L(0.93, 0.71, 0.95, 0.55, 0.6, 0.55))),
  g("upper", "H", L(0.1, 0, 0.1, 1), L(0.9, 0, 0.9, 1), L(0.1, 0.5, 0.9, 0.5)),
  g("upper", "I", L(0.5, 0, 0.5, 1), L(0.25, 0, 0.75, 0), L(0.25, 1, 0.75, 1)),
  g("upper", "J", S(L(0.75, 0, 0.75, 0.7), A(0.45, 0.7, 0.3, 0.3, 0, 180))),
  g("upper", "J", S(L(0.75, 0, 0.75, 0.7), A(0.45, 0.7, 0.3, 0.3, 0, 180)), L(0.45, 0, 1, 0)),
  g("upper", "K", L(0.1, 0, 0.1, 1), L(0.85, 0, 0.1, 0.55, 0.85, 1)),
  g("upper", "K", L(0.1, 0, 0.1, 1), L(0.85, 0, 0.1, 0.55), L(0.35, 0.4, 0.9, 1)),
  g("upper", "L", L(0.1, 0, 0.1, 1, 0.85, 1)),
  g("upper", "M", L(0, 1, 0.05, 0, 0.5, 0.65, 0.95, 0, 1, 1)),
  g("upper", "N", L(0.1, 1, 0.1, 0, 0.9, 1, 0.9, 0)),
  g("upper", "O", A(0.5, 0.5, 0.45, 0.5, 0, 360)),
  g("upper", "P", L(0.1, 0, 0.1, 1), S(L(0.1, 0, 0.55, 0), A(0.55, 0.25, 0.33, 0.25, 270, 450), L(0.55, 0.5, 0.1, 0.5))),
  g("upper", "Q", A(0.5, 0.5, 0.45, 0.5, 0, 360), L(0.6, 0.7, 0.98, 1.02)),
  g("upper", "R", L(0.1, 0, 0.1, 1), S(L(0.1, 0, 0.55, 0), A(0.55, 0.25, 0.33, 0.25, 270, 450), L(0.55, 0.5, 0.1, 0.5, 0.4, 0.5, 0.9, 1))),
  g("upper", "S", S(A(0.5, 0.25, 0.38, 0.25, 330, 90), A(0.5, 0.75, 0.4, 0.25, 270, 510))),
  g("upper", "T", L(0, 0, 1, 0), L(0.5, 0, 0.5, 1)),
  g("upper", "U", S(L(0.1, 0, 0.1, 0.65), A(0.5, 0.65, 0.4, 0.35, 180, 0), L(0.9, 0.65, 0.9, 0))),
  g("upper", "V", L(0, 0, 0.5, 1, 1, 0)),
  g("upper", "W", L(0, 0, 0.25, 1, 0.5, 0.35, 0.75, 1, 1, 0)),
  g("upper", "X", L(0, 0, 1, 1), L(1, 0, 0, 1)),
  g("upper", "Y", L(0, 0, 0.5, 0.5), L(1, 0, 0.5, 0.5, 0.5, 1)),
  g("upper", "Z", L(0, 0, 1, 0, 0, 1, 1, 1)),
];

// Lowercase: the x-height is 0.45..1, ascenders start at 0 and descenders go to 1.4.
const ring = (cx: number, cy: number, rx = 0.3, ry = 0.28) => A(cx, cy, rx, ry, 0, 360);
const LOWER: Glyph[] = [
  g("lower", "a", ring(0.42, 0.72), L(0.74, 0.45, 0.74, 1)),
  g("lower", "a", S(A(0.42, 0.72, 0.3, 0.28, 330, -30), L(0.72, 0.58, 0.74, 1))),
  g("lower", "b", L(0.15, 0, 0.15, 1), ring(0.47, 0.72, 0.32, 0.28)),
  g("lower", "c", A(0.55, 0.72, 0.38, 0.28, 320, 40)),
  g("lower", "d", ring(0.45, 0.72, 0.32, 0.28), L(0.77, 0, 0.77, 1)),
  g("lower", "e", S(L(0.17, 0.72, 0.85, 0.72), A(0.5, 0.72, 0.35, 0.28, 360, 40))),
  g("lower", "f", L(0.8, 0.05, 0.6, 0, 0.48, 0.1, 0.45, 0.3, 0.45, 1), L(0.2, 0.45, 0.75, 0.45)),
  g("lower", "g", ring(0.45, 0.68), S(L(0.75, 0.42, 0.75, 1.2), A(0.45, 1.2, 0.3, 0.2, 0, 150))),
  g("lower", "h", L(0.15, 0, 0.15, 1), S(L(0.15, 0.68), A(0.48, 0.7, 0.33, 0.25, 180, 360), L(0.81, 0.7, 0.81, 1))),
  g("lower", "i", L(0.5, 0.45, 0.5, 1), L(0.5, 0.18, 0.5, 0.24)),
  g("lower", "j", S(L(0.6, 0.45, 0.6, 1.2), A(0.35, 1.2, 0.25, 0.2, 0, 160)), L(0.6, 0.18, 0.6, 0.24)),
  g("lower", "k", L(0.15, 0, 0.15, 1), L(0.75, 0.45, 0.15, 0.75, 0.8, 1)),
  g("lower", "l", L(0.5, 0, 0.5, 1)),
  g("lower", "m", S(L(0.05, 1, 0.05, 0.45, 0.05, 0.62), A(0.27, 0.62, 0.22, 0.17, 180, 360), L(0.49, 0.62, 0.49, 1, 0.49, 0.62), A(0.71, 0.62, 0.22, 0.17, 180, 360), L(0.93, 0.62, 0.93, 1))),
  g("lower", "n", S(L(0.15, 1, 0.15, 0.45, 0.15, 0.65), A(0.48, 0.65, 0.33, 0.2, 180, 360), L(0.81, 0.65, 0.81, 1))),
  g("lower", "o", ring(0.5, 0.72, 0.35, 0.28)),
  g("lower", "p", L(0.15, 0.45, 0.15, 1.4), ring(0.47, 0.72, 0.32, 0.28)),
  g("lower", "q", ring(0.45, 0.72, 0.32, 0.28), L(0.77, 0.45, 0.77, 1.4)),
  g("lower", "r", S(L(0.2, 1, 0.2, 0.45, 0.2, 0.68), A(0.5, 0.68, 0.3, 0.22, 180, 320))),
  g("lower", "s", S(A(0.5, 0.58, 0.3, 0.14, 330, 90), A(0.5, 0.86, 0.32, 0.14, 270, 510))),
  g("lower", "t", L(0.45, 0.1, 0.45, 0.9, 0.5, 1, 0.7, 0.95), L(0.15, 0.4, 0.8, 0.4)),
  g("lower", "u", S(L(0.15, 0.45, 0.15, 0.8), A(0.47, 0.8, 0.32, 0.2, 180, 0), L(0.79, 0.8, 0.79, 0.45, 0.79, 1))),
  g("lower", "v", L(0.1, 0.45, 0.5, 1, 0.9, 0.45)),
  g("lower", "w", L(0, 0.45, 0.25, 1, 0.5, 0.6, 0.75, 1, 1, 0.45)),
  g("lower", "x", L(0.1, 0.45, 0.9, 1), L(0.9, 0.45, 0.1, 1)),
  g("lower", "y", L(0.1, 0.45, 0.5, 1), L(0.9, 0.45, 0.3, 1.4)),
  g("lower", "z", L(0.1, 0.45, 0.9, 0.45, 0.1, 1, 0.9, 1)),
];

const COMMANDS: Glyph[] = [
  g("commands", "check", L(0, 0.6, 0.35, 1, 1, 0)),
  g("commands", "x", L(0, 0, 1, 1), L(1, 0, 0, 1)),
  g("commands", "circle", A(0.5, 0.5, 0.5, 0.5, 0, 360)),
  g("commands", "arrow", L(0, 0.5, 1, 0.5, 0.75, 0.25, 1, 0.5, 0.75, 0.75)),
  g("commands", "arrow", L(0, 0.5, 1, 0.5), L(0.75, 0.25, 1, 0.5, 0.75, 0.75)),
];

export const GLYPHS: Glyph[] = [...SHAPES, ...DIGITS, ...UPPER, ...LOWER, ...COMMANDS];

/** Which sets a game mode reads. */
export type DrawMode = "shapes" | "letters" | "commands";
export const MODE_SETS: Record<DrawMode, GlyphSet[]> = { shapes: ["shapes", "digits"], letters: ["upper", "lower", "digits"], commands: ["commands"] };

/** Labels that look the same drawn on their own (a lowercase c is a small C): either one counts as right. */
export const LOOK_ALIKE: string[][] = [
  ["0", "O", "o", "circle"],
  ["1", "I", "l", "line"],
  ["c", "C"], ["k", "K"], ["p", "P"], ["s", "S"], ["u", "U"], ["v", "V"], ["w", "W"], ["x", "X"], ["z", "Z"],
  ["9", "q"],
];

/** Same drawing, as far as anyone can tell from one shape. */
export function sameGlyph(a: string, b: string): boolean {
  if (a === b) return true;
  return LOOK_ALIKE.some((grp) => grp.includes(a) && grp.includes(b));
}
