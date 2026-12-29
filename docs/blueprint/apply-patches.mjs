// Adds the blueprint's patches to your Omnex source, one at a time. Uses no AI and no internet.
// Run from the Omnex source folder:
//   node docs/blueprint/apply-patches.mjs            shows which patches are in and which are not
//   node docs/blueprint/apply-patches.mjs --apply    adds every missing patch, in order
//   node docs/blueprint/apply-patches.mjs --apply --upto 1   stops after patch 0001
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "patches");
const git = (...a) => { const r = spawnSync("git", a, { encoding: "utf8" }); return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() }; };
const stop = (m) => { console.error(m); process.exit(1); };

if (!existsSync("src-tauri/Cargo.toml") || !existsSync("package.json") || JSON.parse(readFileSync("package.json", "utf8")).name !== "omnex") stop("Open PowerShell in your Omnex source folder first (the one with package.json and src-tauri).");
if (!git("rev-parse", "HEAD").ok) stop("This folder isn't a Git copy of Omnex. Get one with: git clone https://github.com/AidenStickel/omnex-source");

const subject = (file) => {
  const t = readFileSync(join(dir, file), "utf8").replace(/\r/g, "");
  return t.match(/^Subject: (?:\[PATCH[^\]]*\] )?(.*(?:\n[ \t].*)*)/m)[1].replace(/\n[ \t]+/g, " ").trim();
};
const patches = readdirSync(dir).filter((f) => /^\d{4}-.*\.patch$/.test(f)).sort().map((file) => ({ file, n: Number(file.slice(0, 4)), subject: subject(file) }));
const done = () => new Set(git("log", "--format=%s", "-n", "2000").out.split("\n").map((s) => s.trim()));
const show = () => { const d = done(); for (const p of patches) console.log(`${d.has(p.subject) ? "[in]     " : "[missing]"} ${String(p.n).padStart(4, "0")}  ${p.subject}`); };

const args = process.argv.slice(2);
if (!args.includes("--apply")) { show(); console.log("\nAdd the missing ones with: node docs/blueprint/apply-patches.mjs --apply"); process.exit(0); }
const upto = args.includes("--upto") ? Number(args[args.indexOf("--upto") + 1]) : Infinity;
if (Number.isNaN(upto)) stop("Write a number after --upto, for example: --upto 1");
if (git("status", "--porcelain", "--untracked-files=no").out) stop("You have unsaved changes in Git. Commit them first, then run this again. Nothing was changed.");

const branch = git("branch", "--show-current").out;
if (["main", "master", ""].includes(branch)) {
  const r = git("rev-parse", "--verify", "--quiet", "refs/heads/overhaul").ok ? git("switch", "overhaul") : git("switch", "-c", "overhaul");
  if (!r.ok) stop(r.out);
  console.log("Working on the branch: overhaul. Your main branch stays as it was.\n");
}
for (const p of patches) {
  if (p.n > upto || done().has(p.subject)) continue;
  const r = git("am", "--3way", join(dir, p.file));
  if (!r.ok) {
    git("am", "--abort");
    stop(`Patch ${p.file} doesn't fit this version of Omnex, so it was left out. Patches before it are still in.\nAsk Omnex: "Build what this patch does by hand: docs/blueprint/patches/${p.file}"\n\nGit said:\n${r.out}`);
  }
  console.log(`Added ${p.file}`);
}
console.log("");
show();
console.log("\nNext: npm install, npm run build, then cargo test inside src-tauri.");
