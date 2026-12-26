// Local AI skills: the plain helpers behind the pickers, AI Chat, the companion and the Local AI page.
// No Tauri calls here, so node --test runs them directly (tests/ui/localSkills.test.mjs).

export type Trigger = "auto" | "ask" | "full";
export type ScriptMode = "ask" | "trusted";
export type ShareMode = "private" | "export" | "github";
export type MemoryMode = "skill" | "omnex";
export type ProgressMode = "card" | "chat" | "jobs";

/** Settings keys (kept in Omnex's settings so the Rust side reads the same values). */
export const SK = {
  on: "localSkills.on",
  trigger: "localSkills.trigger",
  scripts: "localSkills.scripts",
  share: "localSkills.share",
  memory: "localSkills.memory",
  progress: "localSkills.progress",
  offers: "localSkills.offers",
  code: "localSkills.code",
  cloud: "localSkills.cloudHandoff",
  chat: (conversationId: string) => `localSkills.chat.${conversationId}`,
} as const;

export type SkillLite = { name: string; title?: string; description: string; tags?: string[]; category?: string; favorite?: boolean; enabled?: boolean; blocked?: boolean };

const STOP = new Set("a an the and or for to of in on with my me i you it this that is are be can please make use using do from by at as into your our we some any about what how".split(" "));

/** Lowercase words of 3+ letters without common filler words. */
export function words(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2 && !STOP.has(w));
}

const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "");

/** How well a message matches a skill: name words count 3, tags 2, description words 1 (stems compared). */
export function score(text: string, s: SkillLite): number {
  const t = new Set(words(text).map(stem));
  if (!t.size) return 0;
  let n = 0;
  for (const w of new Set(words(s.name.replace(/-/g, " ")).map(stem))) if (t.has(w)) n += 3;
  for (const w of new Set((s.tags ?? []).flatMap(words).map(stem))) if (t.has(w)) n += 2;
  for (const w of new Set(words(s.description).map(stem))) if (t.has(w)) n += 1;
  return n;
}

/** The best usable skill for a message when it scores at least `min` and clearly beats the runner-up. */
export function bestMatch(text: string, skills: SkillLite[], min = 4): SkillLite | null {
  const ranked = skills.filter((s) => s.enabled !== false && !s.blocked).map((s) => ({ s, n: score(text, s) })).sort((a, b) => b.n - a.n);
  if (!ranked.length || ranked[0].n < min) return null;
  if (ranked[1] && ranked[1].n === ranked[0].n) return null;
  return ranked[0].s;
}

/** `/skill-name rest` for a skill that exists (case ignored). */
export function parseSlash(text: string, names: string[]): { name: string; rest: string } | null {
  const m = /^\s*\/([a-z0-9][a-z0-9-]{0,63})(?:\s+([\s\S]*))?$/i.exec(text);
  if (!m) return null;
  const name = m[1].toLowerCase();
  return names.includes(name) ? { name, rest: (m[2] ?? "").trim() } : null;
}

/** `USE SKILL: name` as the first line of an answer: the model picked a skill. */
export function picked(answer: string): string | null {
  const first = answer.trim().split("\n")[0]?.trim().replace(/^`+|`+$/g, "").trim() ?? "";
  const m = /^use skill:\s*`?"?([a-z0-9][a-z0-9-]{0,63})"?`?\.?$/i.exec(first);
  return m ? m[1].toLowerCase() : null;
}

export type Decision =
  | { kind: "none" }
  | { kind: "run"; skill: string; task: string; announce: boolean; canStop: boolean; why: "asked" | "match" };

/**
 * What happens to a message. `/skill-name` always runs that skill. "auto" (auto + ask, the default) runs a
 * clear match and shows "Using skill: X" with Stop; "full" runs it with a note only; "ask" (only when I ask)
 * never picks by itself. With no clear match the model may still answer `USE SKILL: name` (see `picked`).
 */
export function decide(mode: Trigger, text: string, skills: SkillLite[]): Decision {
  const usable = skills.filter((s) => s.enabled !== false && !s.blocked);
  const slash = parseSlash(text, usable.map((s) => s.name));
  if (slash) return { kind: "run", skill: slash.name, task: slash.rest || text, announce: true, canStop: true, why: "asked" };
  if (mode === "ask") return { kind: "none" };
  const m = bestMatch(text, usable);
  if (!m) return { kind: "none" };
  return { kind: "run", skill: m.name, task: text.trim(), announce: true, canStop: mode === "auto", why: "match" };
}

/** What to do with an answer of `USE SKILL: name` under each mode (the model picked it). */
export function afterPick(mode: Trigger, name: string | null, names: string[]): { run: boolean; canStop: boolean } {
  if (!name || !names.includes(name) || mode === "ask") return { run: false, canStop: false };
  return { run: true, canStop: mode === "auto" };
}

/** "research then write a report then make a PDF" -> a plan of 2+ different skills, else null. */
export function splitChain(text: string, skills: SkillLite[]): string[] | null {
  const parts = text.split(/\s*(?:,?\s+and then\s+|,?\s+then\s+|\s*->\s*|\s*→\s*)\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const plan: string[] = [];
  for (const p of parts) {
    const m = bestMatch(p, skills, 3);
    if (!m) return null;
    if (plan[plan.length - 1] !== m.name) plan.push(m.name);
  }
  return plan.length >= 2 ? plan : null;
}

/** "use the brag skill on my project" / "run the email draft skill for Sam" -> { name, task }. */
export function parseVoiceSkill(text: string, names: string[]): { name: string; task: string } | null {
  const m = /\b(?:use|run|start)\s+(?:the\s+|my\s+)?([a-z0-9][a-z0-9 -]{0,60}?)\s+skill\b[\s,]*(?:(?:on|for|to|with|about)\s+)?([\s\S]*)$/i.exec(text.trim());
  if (!m) return null;
  const said = m[1].trim().toLowerCase().replace(/\s+/g, "-");
  const name = names.find((n) => n === said) ?? names.find((n) => n.replace(/-/g, "") === said.replace(/-/g, ""));
  return name ? { name, task: m[2].trim().replace(/[.!?]$/, "") } : null;
}

/** Favorites first, then by name; `query` filters by name, description, tags and category. */
export function sortAndFilter<T extends SkillLite>(list: T[], query = ""): T[] {
  const q = query.trim().toLowerCase();
  const hit = (s: T) => !q || [s.name, s.title ?? "", s.description, s.category ?? "", ...(s.tags ?? [])].some((x) => x.toLowerCase().includes(q));
  return list.filter(hit).sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));
}

/** Skills on in a chat: the chat's own pick (`off`, or a list), else every usable one. */
export function chatSkills<T extends SkillLite>(all: T[], pick: string | undefined): T[] {
  if (pick === "off") return [];
  let chosen: string[] = [];
  try {
    chosen = pick ? (JSON.parse(pick) as string[]) : [];
  } catch {
    chosen = [];
  }
  const usable = all.filter((s) => s.enabled !== false && !s.blocked);
  return chosen.length ? usable.filter((s) => chosen.includes(s.name)) : usable;
}

export const WEEK = 7 * 24 * 3600 * 1000;
/** Weekly jobs (update checks, store picks) are due a week after the last one. */
export const weeklyDue = (last: number, now: number) => !last || now - last >= WEEK;

/** Gentle offers: at most `perDay` a day, at least 2 hours apart, never for a skill turned down today. */
export function offerAllowed(shown: { at: number; skill: string; declined?: boolean }[], skill: string, now: number, perDay = 3): boolean {
  const today = shown.filter((o) => now - o.at < 24 * 3600 * 1000);
  if (today.length >= perDay) return false;
  if (today.some((o) => now - o.at < 2 * 3600 * 1000)) return false;
  return !today.some((o) => o.skill === skill && o.declined);
}

/** Known store skills Omnex can offer when a request matches one you don't have (opens its page; nothing installs by itself). */
export const KNOWN: { name: string; words: string[]; url: string }[] = [
  { name: "pdf", words: ["pdf", "fill form", "merge pdf", "split pdf"], url: "https://github.com/anthropics/skills/tree/main/skills/pdf" },
  { name: "docx", words: ["word document", "docx", "tracked changes"], url: "https://github.com/anthropics/skills/tree/main/skills/docx" },
  { name: "xlsx", words: ["spreadsheet", "excel", "xlsx"], url: "https://github.com/anthropics/skills/tree/main/skills/xlsx" },
  { name: "pptx", words: ["slides", "powerpoint", "presentation", "pptx"], url: "https://github.com/anthropics/skills/tree/main/skills/pptx" },
  { name: "webapp-testing", words: ["test my web app", "playwright", "browser test"], url: "https://github.com/anthropics/skills/tree/main/skills/webapp-testing" },
  { name: "mcp-builder", words: ["mcp server", "build an mcp"], url: "https://github.com/anthropics/skills/tree/main/skills/mcp-builder" },
  { name: "skill-creator", words: ["create a skill", "write a skill"], url: "https://github.com/anthropics/skills/tree/main/skills/skill-creator" },
];

/** "There's a skill for this: X. Install?" when a known store skill fits and isn't installed. */
export function suggestKnown(text: string, installed: string[]): { name: string; url: string } | null {
  const t = ` ${text.toLowerCase()} `;
  const hit = KNOWN.find((k) => !installed.includes(k.name) && k.words.some((w) => t.includes(` ${w}`)));
  return hit ? { name: hit.name, url: hit.url } : null;
}

export const testLabel = (r: string | undefined) => (r === "yes" ? "Works with your model" : r === "partly" ? "Partly works" : r === "no" ? "Doesn't work with your model" : "Not tested");
export const sourceLabel = (s: string) => ({ own: "Yours", omnex: "Omnex folder", claude: "Claude Code", codex: "Codex", pi: "Pi" } as Record<string, string>)[s] ?? s;
export const msText = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
export const rateText = (ok: number, runs: number) => (runs ? `${Math.round((ok / runs) * 100)}% of ${runs} run${runs === 1 ? "" : "s"}` : "No runs yet");

/** Percent for the companion's status card from a run's progress event. */
export const percent = (done: number, total: number) => (total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0);
