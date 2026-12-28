// The complete Omnex + Argus index (docs/omnex-index): "both, checked". The generator reads the code; this test
// fails when something it finds (a voice phrase or action, a setting key, a gesture or gesture action, a Tauri
// command, an event, a port, a data file or a page) has no entry in the hand-written glossary
// (docs/omnex-index/glossary/*.json). Fix: add a term whose "covers" lists the item (or a narrow pattern), then
// run `node docs/omnex-index/generate.mjs` and rebuild the PDF.
import { test } from "node:test";
import assert from "node:assert/strict";
import { collect, mustExplain, patternOk, covers } from "../../docs/omnex-index/collect.mjs";
import { coverage, loadGlossary } from "../../docs/omnex-index/glossary.mjs";

const data = await collect();
const terms = loadGlossary();

test("omnex index: every source loads and every list has items", () => {
  assert.deepEqual(data.errors, []);
  for (const k of ["phrases", "actions", "settings", "gestures", "gestureActions", "tauri", "events", "ports", "files", "pages", "models", "roadmapFeatures", "versions"]) assert.ok(data[k].length > 0, `${k} is empty`);
  // Spot checks that the readers still find what they should.
  assert.ok(data.ports.some((p) => p.port === 8081), "whisper port 8081");
  assert.ok(data.ports.some((p) => p.port === 20130), "phone link port 20130");
  assert.ok(data.tauri.some((t) => t.name === "pc_action"), "the pc_action command");
  assert.ok(data.settings.some((s) => s.key === "argus.personality"), "an Argus Talk setting");
  assert.ok(data.phrases.some((p) => p.group === "Argus"), "Argus phrases");
});

test("omnex index: every item the code has is explained in the glossary", () => {
  const { missing } = coverage(terms, mustExplain(data));
  assert.deepEqual(missing.slice(0, 40), [], `${missing.length} items have no glossary entry; add them to docs/omnex-index/glossary/*.json`);
});

test("omnex index: glossary terms are well formed", () => {
  const ids = new Set();
  for (const t of terms) {
    assert.match(t.id, /^[a-z0-9-]+$/, `id ${t.id}`);
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
    ids.add(t.id);
    assert.ok(t.term && t.area && t.def && t.def.length > 20, `term ${t.id} needs a name, an area and a definition`);
    assert.ok(!/@/.test(t.def + t.term), `no "@" in ${t.id}`);
    for (const p of t.covers) assert.ok(patternOk(p), `pattern too broad: ${p} (${t.id})`);
  }
  for (const t of terms) for (const s of t.see) assert.ok(ids.has(s), `${t.id} sees missing term ${s}`);
});

test("omnex index: pattern rules", () => {
  assert.equal(patternOk("setting:*"), false);
  assert.equal(patternOk("tauri:voice3::*"), true);
  assert.equal(covers("tauri:voice::*", "tauri:voice3::voice3_store"), false);
  assert.equal(covers("tauri:voice3::*", "tauri:voice3::hearing::hearing_control"), true);
  const { missing } = coverage([{ id: "x", covers: ["port:8081"], see: [] }], [{ id: "port:8081" }, { id: "port:1" }]);
  assert.deepEqual(missing, ["port:1"]);
});
