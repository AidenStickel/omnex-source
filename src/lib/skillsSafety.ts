// N196 Skills manager 2: plain helpers for the skill page (warnings, token cost, exact version), skill
// updates (the exact text that changed) and "Test this skill". The checks themselves run in Rust
// (src-tauri/src/skills/guard.rs) with plain code; these only shape what the screen shows.
import { lineDiff } from "./lineDiff.ts";

export type SkillWarning = { kind: string; label: string; file: string; line: number | null; excerpt: string; count: number };
export type SkillCost = { always: number; whenUsed: number; allFiles: number };
export type SkillFile = { path: string; bytes: number; sha256: string; script: boolean; text: boolean };
export type SkillChange = { path: string; status: "added" | "removed" | "changed"; old: string | null; new: string | null; binary: boolean; tooBig: boolean; editedHere: boolean };
export type SkillCheck = { changed: string[]; missing: string[]; added: string[]; links: string[]; outside: string[]; unknown: boolean };
export type SkillUpdate = {
  name: string; target: string; githubUrl: string; oldCommit: string; newCommit: string; upToDate: boolean;
  changes: SkillChange[]; warnings?: SkillWarning[]; warnNote: string; cost?: SkillCost; local: SkillCheck;
};
export type DiffRow = { t: "+" | "-" | " "; s: string } | { gap: number };

const n = (x: number) => x.toLocaleString("en-US");
const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? "" : "s"}`;

export function shortCommit(sha: string | null | undefined): string {
  return sha && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : "unknown";
}

export function costText(c: SkillCost): string {
  return `About ${n(c.always)} tokens in every session, ${n(c.whenUsed)} when used`;
}

export function warningSummary(w: { file: string }[]): string {
  if (!w.length) return "No known risky patterns found.";
  const files = new Set(w.map((x) => x.file)).size;
  return `${plural(w.length, "warning")} in ${plural(files, "file")}`;
}

export function activeText(active: number, limit: number): string {
  return active > limit ? `${active} skills on. The most is ${limit}, so turn some off.` : `${active} of ${limit} skills on`;
}

export function changeSummary(changes: { status: string }[]): string {
  if (!changes.length) return "Nothing changed.";
  const count = (s: string) => changes.filter((c) => c.status === s).length;
  const parts = [`${plural(count("changed"), "file")} changed`];
  if (count("added")) parts.push(`${count("added")} added`);
  if (count("removed")) parts.push(`${count("removed")} removed`);
  return parts.join(", ");
}

/** The lines of one file's change: changed lines with 3 lines around them, longer unchanged parts folded. */
export function changeLines(c: SkillChange, context = 3): { lines: DiffRow[]; note?: undefined } | { note: string; lines?: undefined } {
  if (c.binary) return { note: "Not a text file, so only the change is shown." };
  if (c.tooBig) return { note: "This file is too big to show here. Open the GitHub source to read it." };
  const diff = lineDiff((c.old ?? "").replace(/\n$/, ""), (c.new ?? "").replace(/\n$/, ""));
  if (!diff) return { note: "Too many lines changed to show here. Open the GitHub source to read it." };
  const rows = diff.map((l) => ({ t: (l.kind === "add" ? "+" : l.kind === "del" ? "-" : " ") as "+" | "-" | " ", s: l.text }));
  // In each run of changed lines, the old lines come first.
  for (let a = 0; a < rows.length; ) {
    if (rows[a].t === " ") { a++; continue; }
    let b = a;
    while (b < rows.length && rows[b].t !== " ") b++;
    const run = rows.slice(a, b);
    rows.splice(a, b - a, ...run.filter((r) => r.t === "-"), ...run.filter((r) => r.t === "+"));
    a = b;
  }
  const keep = rows.map((r) => r.t !== " ");
  const show = rows.map((_, k) => keep.slice(Math.max(0, k - context), k + context + 1).some(Boolean));
  const out: DiffRow[] = [];
  let gap = 0;
  rows.forEach((r, k) => {
    if (show[k]) {
      if (gap) out.push({ gap });
      gap = 0;
      out.push(r);
    } else gap++;
  });
  if (gap) out.push({ gap });
  return { lines: out };
}

/** What changed on this computer since Omnex installed the skill ("" when nothing). */
export function localText(c: SkillCheck): string {
  if (c.unknown) return "Installed before Omnex saved file hashes, so it can't tell what changed here.";
  const parts: string[] = [];
  if (c.changed.length) parts.push(`Changed on this computer since install: ${c.changed.join(", ")}.`);
  if (c.missing.length) parts.push(`Missing: ${c.missing.join(", ")}.`);
  if (c.added.length) parts.push(`Added here: ${c.added.join(", ")}.`);
  if (c.links.length) parts.push(`Links (Omnex never installs links): ${c.links.join(", ")}.`);
  if (c.outside.length) parts.push(`Paths outside the folder (not read): ${c.outside.join(", ")}.`);
  return parts.join(" ");
}

type Score = { passed: number; counted: number; percent: number };
type Cmp = { win: number; loss: number; verdict: string; p: number };

/** "Test this skill": the first summary is without the skill, the second with it. */
export function skillTestText(r: { summaries: Score[]; comparison: Cmp | null }): string {
  const [without, withIt] = r.summaries;
  if (!without || !withIt || !r.comparison) return "The test stopped before both runs finished.";
  const { win, loss, verdict } = r.comparison;
  const scores = `${withIt.percent}% with it, ${without.percent}% without.`;
  const tally = `With it the model got ${plural(win, "answer")} right that it missed without, and missed ${loss} it got right.`;
  if (verdict === "better") return `The skill helps: ${scores} ${tally} That is more than luck.`;
  if (verdict === "worse") return `The skill makes answers worse: ${scores} ${tally} That is more than luck.`;
  return `No clear difference: ${scores} ${tally} Luck can explain that.`;
}
