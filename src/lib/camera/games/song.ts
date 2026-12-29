// Companion games Part 5: guess the song, the rules. A lyric line (from LRCLIB's lyrics for one of the owner's songs,
// or the built-in traditional songs) that never contains the title, and lenient title checks that ignore "(Remastered
// 2011)", "- Live" and "by the band". Pure: tests/ui/games2Words.test.mjs.
import { parseLrc } from "../../companion/lrc.ts";
import { matches, norm } from "./fuzzy.ts";

const JUNK = /official|video|audio|lyric|visuali[sz]er|\bhd\b|remaster|version|edit|mix|live|explicit|mono|stereo|deluxe|single|acoustic|demo/i;

/** The ways a title might be said: whole, without brackets, and each side of a " - ". */
export function titleForms(title: string): string[] {
  const out = new Set<string>();
  for (const alt of title.split("/")) {
    const t = alt.replace(/[([【][^)\]】]*[)\]】]/g, "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    out.add(t);
    const parts = t.split(/\s+[-–—]\s+/);
    if (parts.length > 1) {
      out.add(parts[0]);
      const rest = parts.slice(1).join(" - ");
      if (!JUNK.test(rest)) out.add(rest);
    }
  }
  return [...out];
}

/** The title shown as the answer (first form, no brackets or "- Live"). */
export const cleanTitle = (title: string) => {
  const t = title.split("/")[0].replace(/[([【][^)\]】]*[)\]】]/g, "").replace(/\s+/g, " ").trim();
  const parts = t.split(/\s+[-–—]\s+/);
  return parts.length > 1 && JUNK.test(parts.slice(1).join(" ")) ? parts[0] : t;
};

/** Whether what was said names the song (or, when allowed, its artist). */
export function songMatches(said: string, title: string, artist: string, allowArtist = false): boolean {
  const s = said.replace(/\bby\s+.+$/i, "").trim() || said;
  if (titleForms(title).some((t) => matches(s, t) || matches(said, t))) return true;
  return allowArtist && !!artist.trim() && matches(said, artist);
}

export interface LyricQ { line: string; answer: string; artist: string }

/** A line from the song's lyrics with at least three words, never one with the title in it. Null when none fits. */
export function lyricQuestion(song: { title: string; artist: string; synced: string | null; plain: string | null }, rnd: () => number): LyricQ | null {
  const lines = song.synced ? parseLrc(song.synced).map((l) => l.text) : (song.plain ?? "").split(/\r?\n/);
  const forms = titleForms(song.title).map(norm).filter((f) => f.length >= 3);
  const ok = [...new Set(lines.map((l) => l.trim()))].filter((l) => {
    const n = norm(l);
    return l.length >= 12 && n.split(" ").length >= 3 && !/^\[|^\(|^#/.test(l) && !forms.some((f) => n.includes(f));
  });
  if (!ok.length) return null;
  return { line: ok[Math.floor(rnd() * ok.length) % ok.length], answer: cleanTitle(song.title), artist: song.artist };
}
