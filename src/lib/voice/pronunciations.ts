// Pronunciation list for the voice lab's speech server: word -> how to say it. The server reads
// <voice lab>/voices/pronunciations.json before every reply (and before its quality check), so a saved
// change applies to the next thing Omnex says. These helpers are shared by the settings editor and tests.

export interface PronEntry {
  word: string;
  say: string;
}

export const MAX_ENTRIES = 2000;
export const MAX_WORD = 60;
export const MAX_SAY = 120;

/** The saved map as rows for the editor, sorted by word (case-insensitive). Non-text values are dropped. */
export function toEntries(words: unknown): PronEntry[] {
  if (!words || typeof words !== "object" || Array.isArray(words)) return [];
  return Object.entries(words as Record<string, unknown>)
    .filter((e): e is [string, string] => typeof e[1] === "string")
    .map(([word, say]) => ({ word, say }))
    .sort((a, b) => a.word.localeCompare(b.word, undefined, { sensitivity: "base" }));
}

/** Why a row can't be saved, or null when it is fine. */
export function checkEntry(word: string, say: string): string | null {
  const w = word.trim();
  const s = say.trim();
  if (w.length > MAX_WORD) return `"${w.slice(0, 20)}…" is longer than ${MAX_WORD} characters.`;
  if (s.length > MAX_SAY) return `How to say "${w}" is longer than ${MAX_SAY} characters.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .'&+-]*$/u.test(w)) return `"${w}" can use letters, numbers, spaces and . ' & + - only.`;
  return null;
}

/** Rows -> the map to save: trimmed, empty rows dropped, one entry per word (the last spelling wins). */
export function fromEntries(rows: PronEntry[]): { words: Record<string, string>; errors: string[] } {
  const words: Record<string, string> = {};
  const errors: string[] = [];
  const keyOf = new Map<string, string>();
  for (const r of rows) {
    const w = r.word.trim();
    const s = r.say.trim();
    if (!w || !s) continue;
    const err = checkEntry(w, s);
    if (err) {
      errors.push(err);
      continue;
    }
    const k = w.toLowerCase();
    const prev = keyOf.get(k);
    if (prev !== undefined) delete words[prev];
    keyOf.set(k, w);
    words[w] = s;
  }
  if (Object.keys(words).length > MAX_ENTRIES) errors.push(`Keep the list under ${MAX_ENTRIES} words.`);
  return { words, errors };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What the server will say: whole words, any case, longest entries first (same rule as the server). */
export function applyPronunciations(text: string, words: Record<string, string>): string {
  const rules = Object.entries(words)
    .filter(([k, v]) => k.trim() && v)
    .sort((a, b) => b[0].length - a[0].length);
  let out = text;
  for (const [k, v] of rules) out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escape(k.trim())}(?![A-Za-z0-9])`, "gi"), () => v);
  return out;
}

// The list as last read, so the reading rules leave its words alone and the quick voice can use it too.
let known: Record<string, string> = {};
let readAt = 0;
export const knownWords = (): Record<string, string> => known;
export function setKnownWords(words: Record<string, string>): void {
  known = words;
  readAt = Date.now();
}
/** Reads the saved list again when it is older than a minute (it can be edited in Settings). */
export function refreshWords(): void {
  if (typeof window === "undefined" || Date.now() - readAt < 60_000) return;
  readAt = Date.now();
  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke<{ words: Record<string, string> }>("voice_pronunciations_get"))
    .then((r) => setKnownWords(r.words))
    .catch(() => {});
}

/** For voices that don't read the list themselves (the quick voice, this computer's voice). */
export const quickSay = (text: string): string => applyPronunciations(text, known);
