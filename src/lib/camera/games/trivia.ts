// Companion games Part 5: the trivia quiz's rules. A built-in bank of a few hundred questions over ten topics (works
// offline with no AI model; bank/q-*.ts), picking without repeats by topic and difficulty, four shuffled choices,
// forgiving answer checks (fuzzy.ts), points for difficulty, speed and streaks, plus questions made from the owner's
// offline wikis (Library search results: name the article from its own passage) and about the owner's projects (the
// release plan and the project list). Pure: tests/ui/games2Words.test.mjs.
import { distance, matches, pickChoice } from "./fuzzy.ts";
import { SCIENCE } from "./bank/qScience.ts";
import { GEOGRAPHY } from "./bank/qGeo.ts";
import { HISTORY } from "./bank/qHistory.ts";
import { NATURE } from "./bank/qNature.ts";
import { CULTURE, MUSIC } from "./bank/qCulture.ts";
import { FOOD, SPORTS, TECH } from "./bank/qMixed.ts";

export type Topic = "science" | "geography" | "history" | "nature" | "culture" | "music" | "sports" | "food" | "tech" | "wiki" | "projects";
export interface Q {
  q: string;
  /** The answer; alternates after "/" ("Pacific Ocean/Pacific"). The first is the one shown. */
  a: string;
  wrong: string[];
  level: 1 | 2 | 3;
  topic: Topic;
}

export const TOPICS: { id: Topic | "all"; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "science", label: "Science and space" },
  { id: "geography", label: "Geography" },
  { id: "history", label: "History" },
  { id: "nature", label: "Animals and nature" },
  { id: "culture", label: "Books, art and film" },
  { id: "music", label: "Music" },
  { id: "sports", label: "Sports and games" },
  { id: "food", label: "Food and drink" },
  { id: "tech", label: "Tech and computers" },
  { id: "wiki", label: "My offline wikis" },
  { id: "projects", label: "My projects" },
];

/** Bank lines are "level|question|answer|wrong|wrong|wrong". */
export function parseBank(topic: Topic, lines: readonly string[]): Q[] {
  const out: Q[] = [];
  for (const l of lines) {
    const [lv, q, a, ...wrong] = l.split("|").map((x) => x.trim());
    const level = Number(lv);
    if (!q || !a || wrong.length < 1 || ![1, 2, 3].includes(level)) continue;
    out.push({ q, a, wrong: wrong.slice(0, 3), level: level as 1 | 2 | 3, topic });
  }
  return out;
}

export const BANK: Q[] = [
  ...parseBank("science", SCIENCE),
  ...parseBank("geography", GEOGRAPHY),
  ...parseBank("history", HISTORY),
  ...parseBank("nature", NATURE),
  ...parseBank("culture", CULTURE),
  ...parseBank("music", MUSIC),
  ...parseBank("sports", SPORTS),
  ...parseBank("food", FOOD),
  ...parseBank("tech", TECH),
];

/** The answer as shown (the first alternate). */
export const shown = (a: string) => a.split("/")[0];

export function shuffle<T>(list: readonly T[], rnd: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1)) % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface PickOpts {
  topic: Topic | "all";
  /** 1–3, or 0 for any. */
  level: number;
  n: number;
  /** Questions already asked (their text); picked ones are added. */
  seen: Set<string>;
  rnd: () => number;
}

/** `n` questions: unseen ones of the level first, then nearer levels, and seen ones only when everything was asked. */
export function pickQuestions(bank: readonly Q[], o: PickOpts): Q[] {
  const pool = bank.filter((q) => o.topic === "all" || q.topic === o.topic);
  const rank = (q: Q) => (o.level ? Math.abs(q.level - o.level) : 0);
  const order = (list: Q[]) => shuffle(list, o.rnd).sort((a, b) => rank(a) - rank(b));
  let out = order(pool.filter((q) => !o.seen.has(q.q))).slice(0, o.n);
  if (out.length < o.n) {
    const again = order(pool.filter((q) => !out.includes(q))).slice(0, o.n - out.length);
    for (const q of again) o.seen.delete(q.q);
    out = out.concat(again);
  }
  for (const q of out) o.seen.add(q.q);
  return out;
}

/** The answer and the wrong ones, shuffled. */
export const choicesFor = (q: Q, rnd: () => number) => shuffle([shown(q.a), ...q.wrong], rnd);

/** Whether what was said or typed answers `q` (a letter, place or choice text when there are choices). */
export function checkAnswer(q: Q, said: string, choices?: string[]): boolean {
  if (choices?.length) {
    const i = pickChoice(said, choices);
    if (i >= 0) return choices[i] === shown(q.a);
  }
  // Nearer to a wrong answer than to the right one ("baseball" for "basketball") doesn't count.
  if (!matches(said, q.a)) return false;
  const d = distance(said, q.a);
  return !q.wrong.some((w) => distance(said, w) < d);
}

/** The question level for the opponent strength setting (adaptive follows the rating, 0..1). */
export function levelFor(strength: string, rating: number): 1 | 2 | 3 {
  if (strength === "easy") return 1;
  if (strength === "normal") return 2;
  if (strength === "hard") return 3;
  return rating < 0.34 ? 1 : rating < 0.67 ? 2 : 3;
}

/** Points for a right answer: the level, how fast (of the time allowed) and the streak so far. */
export function scoreFor(level: number, ms: number, limitMs: number, streak: number): number {
  const speed = Math.max(0, 1 - ms / Math.max(1, limitMs));
  return Math.round(100 * level + 50 * level * speed + 10 * Math.min(streak, 10));
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A question from Library search results: one passage with its article's name hidden, and the other articles as
 *  the wrong answers (topped up from `decoys`). Null when there isn't enough to ask. */
export function wikiQuestion(hits: { title: string; snippet: string }[], rnd: () => number, decoys: string[]): Q | null {
  const clean = hits
    .map((h) => ({ title: h.title.replace(/\s*\([^)]*\)\s*$/, "").trim(), text: h.snippet.replace(/[«»]/g, "").replace(/\s+/g, " ").trim() }))
    .filter((h) => h.title && h.text.length >= 40);
  if (!clean.length) return null;
  const pick = clean[Math.floor(rnd() * clean.length) % clean.length];
  let text = pick.text.replace(new RegExp(esc(pick.title), "gi"), "____");
  for (const w of pick.title.split(/\s+/).filter((x) => x.replace(/\W/g, "").length >= 3)) text = text.replace(new RegExp(`\\b${esc(w)}\\w*`, "gi"), "____");
  text = text.replace(/____(?:\s+____)+/g, "____");
  if (text.length > 240) text = text.slice(0, 240).replace(/\s+\S*$/, "") + "…";
  if (text.replace(/____/g, "").trim().length < 30) return null;
  const wrong: string[] = [];
  for (const t of [...clean.filter((h) => h !== pick).map((h) => h.title), ...decoys])
    if (wrong.length < 3 && t && !matches(t, pick.title) && !wrong.includes(t)) wrong.push(t);
  if (wrong.length < 3) return null;
  return { q: `Which article is this from? “${text}”`, a: pick.title, wrong, level: 2, topic: "wiki" };
}

/** Questions about the owner's projects: Omnex's release names (the release plan) and the project list. */
export function projectQuestions(releases: { id: string; name: string }[], projects: { name: string; description?: string | null }[], rnd: () => number): Q[] {
  const out: Q[] = [];
  const others = <T>(list: T[], not: T, n = 3) => shuffle(list.filter((x) => x !== not), rnd).slice(0, n);
  const rel = releases.filter((r) => r.id && r.name);
  if (rel.length >= 2)
    for (const r of rel) {
      out.push({ q: `Which Omnex version is called “${r.name}”?`, a: r.id, wrong: others(rel.map((x) => x.id), r.id), level: 2, topic: "projects" });
      out.push({ q: `What is Omnex ${r.id} called?`, a: r.name, wrong: others(rel.map((x) => x.name), r.name), level: 2, topic: "projects" });
    }
  const names = projects.map((p) => p.name).filter(Boolean);
  if (names.length >= 2)
    for (const p of projects) {
      const d = (p.description ?? "").trim();
      if (d.length >= 8) out.push({ q: `Which of your projects is about “${d.slice(0, 120)}”?`, a: p.name, wrong: others(names, p.name), level: 1, topic: "projects" });
    }
  return shuffle(out, rnd);
}
