// 5.14 (N187): Your AI reads the library. Labels for the passages a chat answer was given from the Kiwix archives
// on this PC (library.rs finds them, offline), and the small saved list that keeps them under their answers.

export type LibraryPassage = { file: string; archive: string; date: string; path: string; title: string; text: string };
export type LibraryArticle = { file: string; path: string; title: string; archive: string; date: string; paragraphs: string[] };
export type ReaderStatus = { installed: boolean; added: boolean; version: string; uv: boolean };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(date: string): [number, number] | null {
  const m = /^(\d{4})-(\d{2})/.exec(date);
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? [Number(m[1]), month] : null;
}

/** "Oct 2026" from "2026-10-01" or "2026-10". */
export function dateLabel(date: string): string {
  const p = parts(date);
  return p ? `${MONTHS[p[1] - 1]} ${p[0]}` : "date unknown";
}

/** Archives can be a year old: "" when newer, else "over a year old" or "3 years old". */
export function archiveAge(date: string, now: Date = new Date()): string {
  const p = parts(date);
  if (!p) return "";
  const months = (now.getFullYear() - p[0]) * 12 + (now.getMonth() + 1 - p[1]);
  if (months < 12) return "";
  const years = Math.floor(months / 12);
  return years < 2 ? "over a year old" : `${years} years old`;
}

export function sourceLine(p: LibraryPassage, now: Date = new Date()): string {
  const age = archiveAge(p.date, now);
  return `${p.title} · ${p.archive} · ${dateLabel(p.date)}${age ? ` (${age})` : ""}`;
}

/** How many answers keep their passages (in localStorage). */
export const LIBRARY_KEEP = 100;
const KEY = "omnex.library.passages";

export function keepPassages(store: Record<string, LibraryPassage[]>, messageId: string, list: LibraryPassage[]): Record<string, LibraryPassage[]> {
  if (!list.length) return store;
  const entries = Object.entries(store).filter(([id]) => id !== messageId);
  entries.push([messageId, list]);
  return Object.fromEntries(entries.slice(-LIBRARY_KEEP));
}

export function loadPassages(): Record<string, LibraryPassage[]> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function savePassages(store: Record<string, LibraryPassage[]>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* storage full: passages just aren't kept after a restart */
  }
}

export function readerLine(s: ReaderStatus): string {
  if (s.installed && s.added) return `Ready in Claude Code and Codex (openzim-mcp ${s.version}).`;
  if (s.installed) return `Installed (openzim-mcp ${s.version}). Press Set up to add it to Claude Code and Codex.`;
  return s.uv ? "Not set up yet." : "Needs uv, a free installer. Set up tells you how.";
}
