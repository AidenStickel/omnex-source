// What's new in Omnex, newest first, for Argus's "what's new" briefing and HUD panel (owner, 2026-12-28: they showed
// "Omnex 5.13.0 / Companion", long out of date). The Updates Guide (docs/updates-guide/updates.json, one entry per
// update, newest first) is where every update lands, released or not; the release changelog (changelog.ts) adds the
// numbered releases. Both are merged by date, newest first; on the same day the guide's own order counts.
// Pure. Tests: tests/ui/whatsNew.test.mjs.

export interface NewsNote {
  /** "" for an Updates Guide entry (not a numbered release). */
  version: string;
  date: string;
  title: string;
  highlights: string[];
}
export interface GuideEntry {
  date: string;
  title: string;
  summary?: string;
}

export function newestNotes(changelog: NewsNote[], guide: GuideEntry[]): NewsNote[] {
  const fromGuide = guide.filter((u) => u && typeof u.date === "string" && typeof u.title === "string").map((u, i) => ({ note: { version: "", date: u.date, title: u.title, highlights: u.summary ? [u.summary] : [] }, i }));
  const fromLog = changelog.map((n, i) => ({ note: n, i: 1000 + i }));
  return [...fromGuide, ...fromLog].sort((a, b) => (a.note.date === b.note.date ? a.i - b.i : a.note.date < b.note.date ? 1 : -1)).map((x) => x.note);
}

/** "Omnex 5.12.0" for a release, the update's own title otherwise. */
export const noteName = (n: { version: string; title: string }) => (n.version ? `Omnex ${n.version}` : n.title);

/** The merged list, loaded lazily (the guide's JSON is bundled with the code that asks). */
export async function loadNotes(): Promise<NewsNote[]> {
  const [{ CHANGELOG }, guide] = await Promise.all([import("./changelog"), import("../../docs/updates-guide/updates.json")]);
  return newestNotes(CHANGELOG, ((guide as { default?: { updates?: GuideEntry[] }; updates?: GuideEntry[] }).default?.updates ?? (guide as { updates?: GuideEntry[] }).updates ?? []));
}
