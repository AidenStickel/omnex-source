// Argus show and act (owner's answer 13, 2026-12-27; spec 2026-12-27-jarvis-next.md): "What's this?" with something
// held up to the camera. The local vision model (the Eyes slot, through the camera's show-and-ask) names it and
// says what kind of thing it is in two fixed lines; plain code maps that to one suggestion:
//   a game case     → "Want me to start it?" (Argus Hands' game list), or a search when it isn't installed;
//   a book          → "Shall I add it to your reading list?" (a note on this PC);
//   a product/part  → "Want me to search for it?".
// Nothing runs until the owner says yes or presses the card's button. Pure: tests in tests/ui/argusAware.test.mjs.

export type ActKind = "game" | "book" | "product" | "part" | "other";

/** Sent with the picture (the camera's "Answer in one or two short sentences." follows it). */
export const SHOW_ACT_PROMPT = "Look at what the person is holding up. On the first line write KIND: followed by one word: game, book, product, part or other. On the second line write NAME: followed by its exact title or product name as printed on it (or none). Then say what it is.";

export interface Parsed { kind: ActKind; name: string; text: string }

const KINDS: readonly string[] = ["game", "book", "product", "part", "other"];

/** The model's reply → kind, name and the plain description (the KIND / NAME lines taken out). */
export function parseShowAct(reply: string): Parsed {
  let kind: ActKind = "other";
  let name = "";
  const rest: string[] = [];
  for (const raw of reply.split(/\r?\n/)) {
    const l = raw.trim().replace(/^\*+|\*+$/g, "");
    const k = l.match(/^kind\s*[:\-]\s*\**\s*([a-z]+)/i);
    const n = l.match(/^name\s*[:\-]\s*\**\s*(.+)$/i);
    if (k) {
      const w = k[1].toLowerCase().replace(/s$/, "");
      kind = (KINDS.includes(w) ? w : w === "video" || w === "videogame" ? "game" : w === "novel" ? "book" : "other") as ActKind;
    } else if (n) {
      const v = n[1].replace(/\*+/g, "").replace(/^["“']|["”']$/g, "").trim();
      name = /^(none|unknown|n\/a|-)$/i.test(v) ? "" : v.slice(0, 80);
    } else if (l) rest.push(l);
  }
  const text = rest.join(" ").replace(/\s+/g, " ").trim();
  // A model that ignored the format: guess the kind from its words.
  if (!reply.match(/^\s*kind\s*:/im)) {
    if (/\b(video game|game case|game for (the )?(ps[45]|xbox|switch|pc))\b/i.test(text)) kind = "game";
    else if (/\b(book|novel|paperback|hardcover)\b/i.test(text)) kind = "book";
  }
  return { kind, name, text };
}

export interface GameRef { id: string; name: string }

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !/^(the|of|and|a|an|edition|deluxe|ultimate|game|goty|remastered|for|ps4|ps5|xbox|switch|pc)$/.test(w));

/** The installed game a printed name means: the same letters, one inside the other, or most words shared. */
export function matchGame(name: string, games: GameRef[]): GameRef | null {
  const q = squash(name);
  if (q.length < 3) return null;
  const exact = games.find((g) => squash(g.name) === q);
  if (exact) return exact;
  const inside = games.find((g) => { const n = squash(g.name); return n.length >= 4 && (q.includes(n) || n.includes(q)); });
  if (inside) return inside;
  const qw = words(name);
  if (!qw.length) return null;
  let best: { g: GameRef; s: number } | null = null;
  for (const g of games) {
    const gw = words(g.name);
    if (!gw.length) continue;
    const shared = qw.filter((w) => gw.includes(w)).length;
    const s = shared / Math.max(qw.length, gw.length);
    if (s >= 0.6 && (!best || s > best.s)) best = { g, s };
  }
  return best?.g ?? null;
}

export type ActDo = "game" | "search" | "reading";
export interface Suggestion { say: string; label?: string; act?: ActDo; gameId?: string; query?: string; name: string; kind: ActKind }

/** The spoken answer and the one action offered (`to`: ", sir"). */
export function suggest(p: Parsed, games: GameRef[], to: string): Suggestion {
  const name = p.name;
  const base = p.text || (name ? `That's ${name}.` : "");
  if (p.kind === "game" && name) {
    const g = matchGame(name, games);
    if (g) return { say: `That's ${g.name}${to}. Want me to start it?`, label: "Play", act: "game", gameId: g.id, name: g.name, kind: "game" };
    return { say: `That looks like ${name}. It isn't installed${to}; want me to look it up?`, label: "Search", act: "search", query: `${name} game`, name, kind: "game" };
  }
  if (p.kind === "book" && name) return { say: `That's ${name}${to}. Shall I add it to your reading list?`, label: "Add to list", act: "reading", name, kind: "book" };
  if ((p.kind === "product" || p.kind === "part") && name) return { say: `That looks like ${name}${to}. Want me to search for it?`, label: "Search", act: "search", query: p.kind === "part" ? `${name} part` : name, name, kind: p.kind };
  return { say: base || "I couldn't make that out. Hold it a little closer and try again.", name, kind: p.kind };
}

/** A web search in the owner's browser (only after a yes). */
export const searchUrl = (q: string) => `https://duckduckgo.com/?q=${encodeURIComponent(q.trim())}`;

export const READING_TITLE = "Reading list";

/** The reading list note with the book added once ("- Dune (added 2026-12-27)"). */
export function addToReading(body: string, title: string, day: string): { body: string; added: boolean } {
  const lines = body.split(/\r?\n/).filter((l) => l.trim());
  const has = lines.some((l) => /^\s*-\s/.test(l) && squash(l.replace(/^\s*-\s/, "").replace(/\(added [^)]*\)/, "")) === squash(title));
  if (has) return { body, added: false };
  const head = lines.length ? lines : ["Books Argus saw you hold up. Delete a line when you've read it."];
  return { body: [...head, `- ${title} (added ${day})`].join("\n"), added: true };
}
