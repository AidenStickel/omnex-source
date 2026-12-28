// Writes the code-generated lists of the complete Omnex + Argus index to docs/omnex-index/data/*.json.
// Deterministic and zero AI tokens: run it again after any change and commit the result with the PDF.
// Run: node docs/omnex-index/generate.mjs        (then build.mjs makes docs/Omnex_Complete_Index.pdf)
// It also prints which items the hand-written glossary (glossary/*.json) does not explain yet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collect, mustExplain } from "./collect.mjs";
import { coverage, loadGlossary } from "./glossary.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "data");
fs.mkdirSync(out, { recursive: true });

const data = await collect();
const files = {
  "voice-phrases.json": data.phrases,
  "voice-actions.json": data.actions,
  "settings.json": data.settings,
  "gestures.json": { gestures: data.gestures, actions: data.gestureActions, contexts: data.gestureContexts },
  "tauri-commands.json": data.tauri,
  "events.json": data.events,
  "ports.json": data.ports,
  "files.json": { appData: data.files, browserStorage: data.storage },
  "pages.json": { pages: data.pages, places: data.places },
  "models.json": data.models,
  "roadmap.json": { releases: data.roadmapReleases, features: data.roadmapFeatures },
  "versions.json": { versions: data.versions, tags: data.tags },
};
for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 1) + "\n");

const counts = {
  "voice phrases": data.phrases.length, "voice actions": data.actions.length, settings: data.settings.length,
  gestures: data.gestures.length, "gesture actions": data.gestureActions.length, "Tauri commands": data.tauri.length,
  events: data.events.length, ports: data.ports.length, "data files": data.files.length, "browser keys": data.storage.length,
  pages: data.pages.length, models: data.models.length, "roadmap features": data.roadmapFeatures.length, versions: data.versions.length,
};
fs.writeFileSync(path.join(out, "counts.json"), JSON.stringify(counts, null, 1) + "\n");
console.log("Wrote", Object.keys(files).length + 1, "files to", path.relative(process.cwd(), out));
console.log(Object.entries(counts).map(([k, v]) => `  ${k}: ${v}`).join("\n"));
if (data.errors.length) console.log("Sources that failed to load:\n  " + data.errors.join("\n  "));

const g = loadGlossary();
const { missing, badPatterns, unused } = coverage(g, mustExplain(data));
if (badPatterns.length) console.log("Patterns that are too broad:", badPatterns.join(", "));
if (unused.length) console.log(`Patterns that match nothing now (${unused.length}):`, unused.slice(0, 40).join(", "));
if (missing.length) {
  console.log(`Items with no glossary entry (${missing.length}):`);
  console.log("  " + missing.slice(0, 300).join("\n  "));
  process.exitCode = 1;
} else console.log("Every item has a glossary entry.");
