// Argus JARVIS brain, Task 4: knowledge, all on this PC. "Search my stuff" looks in Omnex's own notes, chats and
// documents (search_everything) and in the folders the owner picked (Rust argus_know_search: readmes and text files,
// read again only when they change), then puts the closest passages first by meaning (nomic-embed) when the meaning
// model answers in time. "Wiki lookup" reads the offline Wikipedia archive (Rust argus_wiki over Omnex's ZIM reader;
// the Library folder when no archive is set). Answers name their source on the Answers panel.
// Pure (Omnex is passed in). Tests: tests/ui/brainKnowledge.test.mjs.
import type { AbilityResult, Args } from "./abilities.ts";
import { cosine } from "./pick.ts";

export interface Found {
  title: string;
  text: string;
  /** Where it came from: "Notes", "Chats", "Documents", a folder file, "Offline Wikipedia". */
  source: string;
}

export interface KnowDeps {
  call: <T>(cmd: string, args: Record<string, unknown>) => Promise<T>;
  /** Meaning vectors (nomic-embed); null when the meaning model isn't there. */
  embed?: (texts: string[]) => Promise<number[][] | null>;
  zim: string;
  folders: string[];
  /** Waits at most this long for a slow part (ms). */
  ms?: number;
}

const KIND: Record<string, string> = { note: "Notes", chat: "Chats", doc: "Docs", document: "Documents", learned: "Learned" };
const strip = (t: string) => t.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, t.lastIndexOf(" ", n - 1) > n / 2 ? t.lastIndexOf(" ", n - 1) : n - 1)}…` : t);
const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
const q = (a: Args, k: string) => String(a[k] ?? "").trim();

/** Puts the passages closest in meaning to the question first (unchanged when there are no vectors). */
export async function byMeaning(query: string, found: Found[], embed: KnowDeps["embed"], ms = 900): Promise<Found[]> {
  if (!embed || found.length < 2) return found;
  const v = await within(embed([query, ...found.map((f) => `${f.title}: ${f.text.slice(0, 600)}`)]), ms);
  if (!v || v.length !== found.length + 1) return found;
  return found.map((f, i) => ({ f, s: cosine(v[0], v[i + 1]) })).sort((a, b) => b.s - a.s).map((x) => x.f);
}

/** The words fed back to the model, each with its source. */
export const factsText = (found: Found[]) => found.map((f) => `[${f.source}] ${f.title}: ${clip(f.text, 500)}`).join(" | ");

export async function searchMyStuff(a: Args, d: KnowDeps): Promise<AbilityResult> {
  const query = q(a, "query");
  if (!query) return { ok: false, say: "Search for what?" };
  const ms = d.ms ?? 3000;
  const [omnex, folders] = await Promise.all([
    within(d.call<{ hits: { kind: string; title: string; snippet: string }[] }>("search_everything", { query, kinds: ["note", "chat", "doc", "document", "learned"], limit: 5 }), ms),
    d.folders.length ? within(d.call<{ title: string; path: string; text: string }[]>("argus_know_search", { folders: d.folders, query, k: 8 }), ms) : Promise.resolve(null),
  ]);
  const found: Found[] = [
    ...(omnex?.hits ?? []).map((h) => ({ title: strip(h.title), text: strip(h.snippet), source: KIND[h.kind] ?? "Omnex" })),
    ...(folders ?? []).map((f) => ({ title: f.title, text: f.text, source: `File ${f.path}` })),
  ].filter((f) => f.text || f.title);
  if (!found.length) return { ok: true, say: `Nothing about “${query}” in the notes, chats, documents or folders.` };
  const best = (await byMeaning(query, found, d.embed)).slice(0, 4);
  return {
    ok: true,
    say: factsText(best),
    panel: { id: "brain-answers", title: "Answers", lines: best.map((f) => `${clip(f.title, 40)} (${f.source.startsWith("File ") ? "file" : f.source})`), source: "Your notes, chats and folders" },
  };
}

export async function wikiLookup(a: Args, d: KnowDeps): Promise<AbilityResult> {
  const topic = q(a, "topic");
  if (!topic) return { ok: false, say: "Look up what?" };
  const ms = d.ms ?? 4000;
  type Hit = { title: string; path: string; text: string };
  let hits = await within(d.call<Hit[]>("argus_wiki", { path: d.zim || null, topic }), ms);
  // The archive set isn't there (moved, renamed): every archive in the Library folder instead.
  if (!hits?.length && d.zim) hits = await within(d.call<Hit[]>("argus_wiki", { path: null, topic }), ms);
  if (!hits?.length) return { ok: false, say: `Nothing about “${topic}” in the offline Wikipedia.` };
  const top = hits.slice(0, 2);
  const first = strip(top[0].text);
  const lead = first.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  return {
    ok: true,
    say: top.map((h) => `[Offline Wikipedia] ${h.title}: ${clip(strip(h.text), 900)}`).join(" | "),
    panel: { id: "brain-answers", title: top[0].title, lines: [clip(lead, 220)], source: `Offline Wikipedia: ${top[0].title}` },
  };
}

/** The two abilities' helpers for the driver (`ctx.ext`). */
export const knowledgeExt = (d: KnowDeps) => ({
  search_my_stuff: (a: Args) => searchMyStuff(a, d),
  wiki_lookup: (a: Args) => wikiLookup(a, d),
});
