// Fast Brain step 1, Task 4: speak while the answer is still being written. The first piece goes as soon as a clause
// of 4+ words ends (, . ! ? ; :) or the text passes 60 characters, so the voice starts early; later pieces are whole
// sentences joined up to 220 characters (like speechChunks), so each voice request carries enough to sound natural.
// "Dr. Smith", "3.5" and "e.g. this" never split. Pure. Tests: tests/ui/firstSentence.test.mjs.

export const FIRST_WORDS = 4;
export const FIRST_CHARS = 60;
export const JOIN_MAX = 220;

const ABBR = /(?:^|\s)(?:dr|mr|mrs|ms|st|jr|sr|vs|etc|eg|ie|e\.g|i\.e|no|approx|fig|mt|ft|inc|ltd|co|[a-z])\.$/i;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Where the first whole sentence ends in `buf` (index after its mark), or -1. A mark counts only before a space or
 *  a line break (more text came), never after an abbreviation or inside a number. */
function sentenceEnd(buf: string, from = 0): number {
  for (let i = from; i < buf.length; i++) {
    const c = buf[i];
    if (c === "\n" && buf.slice(0, i).trim()) return i + 1;
    if (!".!?…".includes(c)) continue;
    const next = buf[i + 1];
    if (next === undefined || !/\s/.test(next)) continue;
    if (c === "." && ABBR.test(buf.slice(0, i + 1))) continue;
    // "...": the last dot ends it.
    if (buf[i + 1] === ".") continue;
    return i + 1;
  }
  return -1;
}

/** A clause end for the first piece: , ; : before a space, with at least FIRST_WORDS words before it. */
function clauseEnd(buf: string): number {
  for (let i = 0; i < buf.length; i++) {
    if (!",;:".includes(buf[i]) || !/\s/.test(buf[i + 1] ?? "")) continue;
    if (/\d$/.test(buf.slice(0, i)) && /\d/.test(buf[i + 2] ?? "")) continue;
    if (words(buf.slice(0, i)) >= FIRST_WORDS) return i + 1;
  }
  return -1;
}

/** The next piece to speak from what has streamed in so far, and what is left; null to wait for more. */
export function nextSpeakable(buf: string, first: boolean): { say: string; rest: string } | null {
  const lead = buf.length - buf.trimStart().length;
  const b = buf.slice(lead);
  if (!b) return null;
  if (first) {
    const s = sentenceEnd(b);
    const c = clauseEnd(b);
    // A whole sentence may be short ("Sure."); a clause needs FIRST_WORDS words (clauseEnd).
    let cut = s >= 0 && (c < 0 || s <= c) ? s : c;
    if (cut < 0 && b.length >= FIRST_CHARS && words(b) > FIRST_WORDS) {
      const sp = b.lastIndexOf(" ", Math.max(FIRST_CHARS, b.length - 1));
      if (sp > 0) cut = sp;
    }
    return cut > 0 ? { say: b.slice(0, cut).trim(), rest: b.slice(cut) } : null;
  }
  let end = sentenceEnd(b);
  if (end < 0) return null;
  for (;;) {
    const more = sentenceEnd(b, end + 1);
    if (more < 0 || b.slice(0, more).trim().length > JOIN_MAX) break;
    end = more;
  }
  return { say: b.slice(0, end).trim(), rest: b.slice(end) };
}

/** Streamed text in, speakable pieces out (thinking blocks left out). `end()` gives whatever is left. */
export class Speakable {
  private raw = "";
  private taken = 0;
  private first = true;
  push(delta: string): string[] {
    this.raw += delta;
    const out: string[] = [];
    for (;;) {
      const clean = this.raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
      const r = nextSpeakable(clean.slice(this.taken), this.first);
      if (!r || !r.say) break;
      this.taken = clean.length - r.rest.length;
      this.first = false;
      out.push(r.say);
    }
    return out;
  }
  end(): string[] {
    const clean = this.raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
    const rest = clean.slice(this.taken).trim();
    this.taken = clean.length;
    return rest ? [rest] : [];
  }
}
