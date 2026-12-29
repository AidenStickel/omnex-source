// Hands on: your hand moves, kept on this PC (localStorage, like taught gestures: they are drawn by your own hand and
// camera). What each one runs lives with every other gesture's action in the gesture manager's setting
// (camera.gestures, id "hands:move:<id>"). Tests: tests/ui/handsPlusMoves.test.mjs (decodeMoves).
import { decodeMoves, MAX_MOVES, type HandMove } from "./moves.ts";

export const MOVES_KEY = "omnex.camera.handMoves.v1";
/** Fired on window when the list changes (the Camera page and a running hands on reload it). */
export const MOVES_EVENT = "omnex:hand-moves";

const ls = () => (typeof localStorage === "undefined" ? null : localStorage);

export function loadMoves(): HandMove[] {
  try {
    return decodeMoves(JSON.parse(ls()?.getItem(MOVES_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

function save(list: HandMove[]) {
  ls()?.setItem(MOVES_KEY, JSON.stringify(list.slice(-MAX_MOVES)));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MOVES_EVENT));
}

/** Adds or replaces a move (same id). */
export function saveMove(m: HandMove) {
  save([...loadMoves().filter((x) => x.id !== m.id), m]);
}

export function deleteMove(id: string) {
  save(loadMoves().filter((x) => x.id !== id));
}

export function renameMove(id: string, name: string) {
  const n = name.trim().slice(0, 40);
  if (n) save(loadMoves().map((x) => (x.id === id ? { ...x, name: n } : x)));
}
