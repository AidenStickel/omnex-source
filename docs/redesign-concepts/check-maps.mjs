// Checks that each concept's page map lists all 41 pages exactly once. Usage: node docs/redesign-concepts/check-maps.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
globalThis.window = {};
new Function(fs.readFileSync(path.join(here, "icons.js"), "utf8"))();
new Function(fs.readFileSync(path.join(here, "rc.js"), "utf8"))();
const { PAGES, MAPS, ICON } = window.RC;
let bad = 0;
console.log("pages:", PAGES.length, "icons missing:", PAGES.filter((p) => !ICON[p]));
for (const [k, groups] of Object.entries(MAPS)) {
  const all = groups.flatMap((g) => g.p);
  const missing = PAGES.filter((p) => !all.includes(p));
  const extra = all.filter((p) => !PAGES.includes(p));
  const dup = all.filter((p, i) => all.indexOf(p) !== i);
  if (missing.length || extra.length || dup.length) bad++;
  console.log(`concept ${k}: ${all.length} pages in ${groups.length} groups`, missing.length ? "MISSING " + missing : "", extra.length ? "EXTRA " + extra : "", dup.length ? "DUP " + dup : "");
}
process.exit(bad ? 1 : 0);
