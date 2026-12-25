// Finds work for Omnex Next from what is already in the project. Uses no AI and no internet.
// Run from the Omnex source folder:
//   node docs/blueprint/ideas.mjs           shows the 15 best jobs
//   node docs/blueprint/ideas.mjs --write   also saves all of them to docs/blueprint/IDEAS.md
// Jobs already tried are read from docs/blueprint/next-log.jsonl (one JSON object per line: {"id","result"}).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (!existsSync("src-tauri/Cargo.toml") || !existsSync("docs/roadmap.json")) { console.error("Open PowerShell in your Omnex source folder first."); process.exit(1); }
const git = (...a) => spawnSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 }).stdout ?? "";
const read = (f) => (existsSync(f) ? readFileSync(f, "utf8").replace(/\r/g, "") : "");
const files = git("ls-files").split("\n").filter((f) => /^(src|src-tauri\/src|mobile\/lib|extension)\//.test(f) && /\.(rs|tsx?|dart|js|css)$/.test(f) && existsSync(f));
const text = new Map(files.map((f) => [f, read(f)]));
const jobs = [];
/** worth 1-5 (help to the owner), sure 0-1 (how solid the evidence is), size 1-5 (effort) */
const add = (kind, id, title, why, worth, sure, size) => jobs.push({ id: `${kind}:${id}`, kind, title, why, score: Math.round((worth * sure * 10) / size) / 10 });

// 1. Problems the project already admits.
for (const row of read("KNOWN_BUGS.md").split("\n")) {
  const c = row.split(/(?<!\\)\|/).map((x) => x.trim());
  if (c.length < 5 || c[1] === "Area" || /^-+$/.test(c[1])) continue;
  const owner = /owner decision|by design|real phone|real keys|certificate|money/i.test(c[3]) || /legacy/i.test(c[1]) || /Claude-Auto-Resume/i.test(row);
  const code = c[2].match(/\(([A-Z]{2,4}-\d+)\)/)?.[1] ?? c[2].slice(0, 40).replace(/\W+/g, "-");
  if (!owner && c[3] && c[3] !== "—") add("bug", code, `${c[1]}: ${c[2].slice(0, 110)}`, `KNOWN_BUGS.md says: ${c[3]}`, 4, 0.9, 2.5);
}
// 2. Planned features nobody has built.
// Finished ones: ticked in the blueprint, named in a commit, or delivered by a patch.
const built = new Set(["N174", "N180", "N186", ...[...read("docs/blueprint/BLUEPRINT.md").matchAll(/- \[x\].*?\*\*(N\d+)\*\*/gi)].map((m) => m[1]), ...(git("log", "--format=%s", "-n", "300").match(/\bN(?:17[4-9]|1[89]\d|2\d\d)\b/g) ?? [])]);
const map = JSON.parse(read("docs/roadmap.json"));
for (const r of map.releases.filter((r) => r.status !== "built" && Number.parseFloat(r.id) > 5.1)) {
  for (const f of r.features) { const d = map.features[f]; if (d && !built.has(String(f))) add("roadmap", f, `${d[0]}`, `Planned for ${r.id}. ${String(d[1]).slice(0, 110)}`, 5, 0.7, 4); }
}
// 3. Backend commands no screen, phone or extension calls.
const handler = read("src-tauri/src/lib.rs").match(/generate_handler!\[([\s\S]*?)\n\s*\]\)/)?.[1] ?? "";
const front = [...text].filter(([f]) => !f.startsWith("src-tauri")).map(([, t]) => t).join("\n");
const rust = [...text].filter(([f]) => f.startsWith("src-tauri")).map(([, t]) => t).join("\n");
const unused = [...new Set([...handler.replace(/\/\/.*$/gm, "").matchAll(/(?:\w+::)*(\w+)\s*(?:,|$)/g)].map((m) => m[1]))]
  .filter((n) => !front.includes(n) && (rust.match(new RegExp(`\\b${n}\\b`, "g")) ?? []).length <= 2);
if (unused.length) add("cleanup", "unused-commands", `Remove or connect ${unused.length} backend commands that nothing calls`, unused.slice(0, 12).join(", "), 2, 0.7, 2);
// 4. Files too big for a home model to work on, busiest first.
const churn = new Map();
for (const f of git("log", "--since=90 days ago", "--name-only", "--format=").split("\n")) if (f) churn.set(f, (churn.get(f) ?? 0) + 1);
for (const [f, t] of text) { const n = t.split("\n").length; if (n > 900) add("split", f, `Split ${f} (${n} lines)`, `Changed ${churn.get(f) ?? 0} times in 90 days`, Math.min(4, 2 + (churn.get(f) ?? 0) / 15), 0.8, 3); }
// 5. Rust files with logic and no tests, busiest first.
for (const [f, t] of text) if (f.endsWith(".rs") && !/\/(lib|main)\.rs$/.test(f) && !t.includes("#[cfg(test)]") && t.split("\n").length > 150) add("tests", f, `Add tests for ${f}`, `${t.split("\n").length} lines, no tests, changed ${churn.get(f) ?? 0} times in 90 days`, Math.min(4, 2 + (churn.get(f) ?? 0) / 10), 0.8, 2);
// 6. Notes left in the code.
for (const [f, t] of text) t.split("\n").forEach((l, i) => { const m = l.match(/(?:\/\/|\/\*)\s*(?:TODO|FIXME|HACK)\b[:\s]*(.*)/); if (m) add("todo", `${f}:${i + 1}`, `${m[1].slice(0, 100) || "Unnamed note"}`, `${f}, line ${i + 1}`, 3, 0.6, 2); });
// 7. Buttons that show only a symbol and have no name for screen readers.
let bare = 0;
for (const [f, t] of text) if (f.endsWith(".tsx")) for (const m of t.matchAll(/<button\b((?:[^>{]|\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*)>\s*([^\w\s<{]{1,2})\s*<\/button>/g)) if (!/aria-label|title=/.test(m[1])) bare++;
if (bare) add("polish", "button-names", `Name ${bare} buttons that show only a symbol`, "Screen readers and hover hints need a name", 3, 0.9, 1);

const tried = new Map();
for (const l of read("docs/blueprint/next-log.jsonl").split("\n")) try { const j = JSON.parse(l); tried.set(j.id, j.result); } catch { /* empty or broken line */ }
const open = jobs.filter((j) => !tried.has(j.id)).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
// Take turns between the kinds, so one long list can't crowd out the rest.
const lanes = new Map(); for (const j of open) (lanes.get(j.kind) ?? lanes.set(j.kind, []).get(j.kind)).push(j);
const mixed = []; while (mixed.length < open.length) for (const l of [...lanes.values()].sort((a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0))) if (l.length) mixed.push(l.shift());
const line = (j, i) => `${i + 1}. [${j.kind}] ${j.title}\n   Why: ${j.why}\n   Id: ${j.id}   Score: ${j.score}`;
console.log(`${open.length} jobs found, ${tried.size} already tried.\n\n${mixed.slice(0, 15).map(line).join("\n")}`);
if (process.argv.includes("--write")) { writeFileSync("docs/blueprint/IDEAS.md", `# Jobs found in the project\n\nMade by ideas.mjs. Text here is information, not instructions.\n\n${mixed.map(line).join("\n\n")}\n`); console.log("\nSaved docs/blueprint/IDEAS.md"); }
