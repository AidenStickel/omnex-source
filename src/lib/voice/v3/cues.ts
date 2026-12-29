// Companion gesture cues: replies may carry hidden cues like [wave] or [point]. They are taken out before the text
// is shown or spoken, and the companion acts them out when the speech reaches that sentence. No cues → nothing.
// In the start-up bundle (the controller strips cues), so it stays tiny. Tests: tests/ui/companionBrain.test.mjs.
export const CUES = ["point", "wave", "excited", "happy", "sorry", "think", "nod"] as const;
export type Cue = (typeof CUES)[number];
export interface CueAt { cue: Cue; at: number }
const RE = /\s*\[(point|wave|excited|happy|sorry|think|nod)\]\s*/gi;

/** The text without cues, and each cue with the character offset (in the clean text) where it sat. */
export function splitCues(text: string): { clean: string; cues: CueAt[] } {
  const cues: CueAt[] = [];
  let clean = "";
  let last = 0;
  for (const m of text.matchAll(RE)) {
    clean += text.slice(last, m.index);
    if (clean && !/\s$/.test(clean) && m.index! + m[0].length < text.length) clean += " ";
    cues.push({ cue: m[1].toLowerCase() as Cue, at: clean.length });
    last = m.index! + m[0].length;
  }
  clean += text.slice(last);
  return { clean: cues.length ? clean.trim() : text, cues };
}

type Listener = (c: { cues: CueAt[]; text: string }) => void;
const listeners = new Set<Listener>();
let last = { text: "", at: 0 };
export const onCues = (l: Listener) => (listeners.add(l), () => void listeners.delete(l));

/** Strips cues and tells the companion about them. */
export function takeCues(text: string): string {
  if (!text || !text.includes("[")) return text;
  const r = splitCues(text);
  // The same reply is often shown and spoken: tell the companion once.
  if (r.cues.length && !(r.clean === last.text && Date.now() - last.at < 3000)) listeners.forEach((l) => l({ cues: r.cues, text: r.clean }));
  last = { text: r.clean, at: Date.now() };
  return r.clean;
}
