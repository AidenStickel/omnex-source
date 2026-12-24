// Adds the blueprint's releases and features to docs/roadmap.json. Run from the Omnex folder:
//   node docs/blueprint/merge-roadmap.mjs          shows what would change
//   node docs/blueprint/merge-roadmap.mjs --write  saves it
import { readFileSync, writeFileSync } from "node:fs";
const file = "docs/roadmap.json";
const raw = readFileSync(file, "utf8");
const map = JSON.parse(raw);
const add = JSON.parse(readFileSync(new URL("./roadmap-additions.json", import.meta.url), "utf8"));
const taken = Object.entries(add.features).filter(([id, f]) => map.features[id] && map.features[id][0] !== f[0]);
if (taken.length) { console.error("These ids are already used for something else: " + taken.map(([id]) => id).join(", ")); process.exit(1); }
let n = 0;
for (const [id, f] of Object.entries(add.features)) if (!map.features[id]) { map.features[id] = f; n++; }
for (const r of add.releases) {
  const old = map.releases.find((x) => x.id === r.id);
  if (old) old.features.push(...r.features.filter((f) => !old.features.includes(f)));
  else map.releases.push(r);
}
const num = (id) => id.split(".").map(Number);
map.releases.sort((a, b) => num(a.id)[0] - num(b.id)[0] || (num(a.id)[1] ?? 0) - (num(b.id)[1] ?? 0));
console.log(`${n} new features. Releases: ${map.releases.map((r) => r.id).join(", ")}`);
if (process.argv.includes("--write")) { writeFileSync(file, JSON.stringify(map, null, 2) + (raw.endsWith("\n") ? "\n" : "")); console.log("Saved."); }
