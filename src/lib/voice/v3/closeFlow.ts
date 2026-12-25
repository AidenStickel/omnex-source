// Voice control 3: closing apps the way the owner asked. One saved window: it just closes (no question). Several:
// "You have 3 Notepad windows open. Close all of them, just the front one, or should I list them?". Unsaved work:
// "todo.txt has unsaved changes. Save, don't save, or cancel?". Windows are asked to close like clicking X
// (WM_CLOSE in voice3/windows.rs), never killed. Pure planning; the controller asks and acts.
// Tests: tests/ui/voice3Actions.test.mjs.
import type { OpenWin } from "./backend.ts";

export type ClosePlan =
  | { kind: "none"; say: string }
  | { kind: "one"; win: OpenWin }
  | { kind: "unsaved"; wins: OpenWin[]; question: string }
  | { kind: "many"; wins: OpenWin[]; question: string };

const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** "todo.txt - Notepad" → "todo.txt"; "*notes - Notepad" → "notes". */
export function shortTitle(title: string): string {
  const t = title.replace(/^[*•●]\s*/, "").replace(/\s*[*•●]$/, "");
  const parts = t.split(/ [-–—] /);
  return (parts.length > 1 ? parts.slice(0, -1).join(" - ") : t).trim().slice(0, 60) || "Untitled";
}

/** A friendly app name: what was said, else the program. */
export const appLabel = (name: string, wins: OpenWin[]) => cap((name || wins[0]?.exe || "the app").replace(/\.exe$/i, ""));

export const unsavedQuestion = (wins: OpenWin[]) =>
  wins.length === 1 ? `${shortTitle(wins[0].title)} has unsaved changes. Save, don't save, or cancel?` : `${wins.length} of them have unsaved changes: ${wins.map((w) => shortTitle(w.title)).join(", ")}. Save, don't save, or cancel?`;

/** What closing `name` needs, from its open windows (front first). */
export function planClose(name: string, wins: OpenWin[]): ClosePlan {
  const label = appLabel(name, wins);
  if (!wins.length) return { kind: "none", say: `No ${label} window is open.` };
  if (wins.length === 1) return wins[0].unsaved ? { kind: "unsaved", wins, question: unsavedQuestion(wins) } : { kind: "one", win: wins[0] };
  return { kind: "many", wins, question: `You have ${wins.length} ${label} windows open. Close all of them, just the front one, or should I list them?` };
}

/** "1: todo.txt. 2: budget.txt. … Which one?" */
export const listQuestion = (wins: OpenWin[]) => `${wins.map((w, i) => `${i + 1}: ${shortTitle(w.title)}`).join(". ")}. Which one? Say a number or a name, or “all”.`;

/** After "all" / "front" / a picked window: the windows to close, and whether unsaved work needs asking first. */
export function choose(wins: OpenWin[], pick: "all" | "front" | number): { close: OpenWin[]; unsaved: OpenWin[] } {
  const close = pick === "all" ? wins : pick === "front" ? wins.slice(0, 1) : wins.slice(pick, pick + 1);
  return { close, unsaved: close.filter((w) => w.unsaved) };
}

/** What to say after closing. */
export function closedSay(label: string, n: number, asking: string[]): string {
  const done = n === 0 ? "" : n === 1 ? `Closed ${label}.` : `Closed ${n} ${label} windows.`;
  const ask = asking.length ? ` ${asking.length === 1 ? `${shortTitle(asking[0])} is` : `${asking.length} windows are`} asking whether to save. Answer it on screen.` : "";
  return (done + ask).trim() || `${label} is still open.`;
}
