// N195: Search everything you own. Labels, highlighting, where results open, and how the box is reached.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  KIND_LABELS, KIND_ORDER, kindLabel, canSearch, snippetParts, openTarget, statusLine, setPendingEverything, takePendingEverything,
} from "../../src/lib/everything.ts";

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("every kind the index holds has a short plain label, in the Rust order", () => {
  const rust = read("src-tauri/src/everything.rs");
  const kinds = rust.match(/pub const KINDS: &\[&str\] = &\[([^\]]+)\]/)[1].match(/"([a-z]+)"/g).map((s) => s.replace(/"/g, ""));
  assert.deepEqual(KIND_ORDER, kinds);
  for (const k of kinds) assert.ok(KIND_LABELS[k].length <= 20, k);
  assert.equal(kindLabel("learned"), "Learned page");
  assert.equal(kindLabel("something-new"), "Item");
});

test("searching starts at two letters", () => {
  assert.equal(canSearch(" a "), false);
  assert.equal(canSearch("ab"), true);
});

test("matched words are highlighted, the rest is plain text", () => {
  assert.deepEqual(snippetParts("…plant «tomatoes» after the «frost»."), [
    { text: "…plant ", hit: false }, { text: "tomatoes", hit: true }, { text: " after the ", hit: false }, { text: "frost", hit: true }, { text: ".", hit: false },
  ]);
  assert.deepEqual(snippetParts("no marks <b>here</b>"), [{ text: "no marks <b>here</b>", hit: false }], "text is never treated as markup");
  assert.deepEqual(snippetParts(""), []);
});

test("each result opens where it lives", () => {
  assert.deepEqual(openTarget({ kind: "chat", openId: "c1" }), { page: "chat", conversationId: "c1" });
  assert.deepEqual(openTarget({ kind: "file", openId: "c2" }), { page: "chat", conversationId: "c2" });
  assert.equal(openTarget({ kind: "note", openId: "n1" }).page, "notes");
  assert.equal(openTarget({ kind: "doc", openId: "d1" }).page, "documents");
  assert.equal(openTarget({ kind: "library", openId: "a.zim" }).page, "library");
  assert.equal(openTarget({ kind: "learned", openId: "p1" }).page, "projects");
  assert.equal(openTarget({ kind: "document", openId: "p1" }).page, "projects");
});

test("the status line says what is indexed and why indexing waits", () => {
  const s = { passages: 1234, vectors: 0, model: "nomic-embed-text", meaning: false, embedUrl: "", paused: false, skip: "", alwaysSkipped: ["EverBetter"], indexPath: "", activity: { running: false, lastRunAt: null, note: "Paused for Game mode.", lastReport: null } };
  assert.equal(statusLine(s), "1,234 passages indexed · meaning search off · Paused for Game mode");
  assert.equal(statusLine({ ...s, passages: 1, meaning: true, vectors: 1, activity: { ...s.activity, note: null, running: true } }), "1 passage indexed · meaning search on (nomic-embed-text, 1 ready) · updating now");
});

test("the palette hands its words to the search page once", () => {
  setPendingEverything("tomatoes");
  assert.equal(takePendingEverything(), "tomatoes");
  assert.equal(takePendingEverything(), null);
});

test("the search box is reachable from History and the command palette", () => {
  const history = read("src/pages/HistoryPage.tsx");
  assert.match(history, />Everything</);
  assert.match(history, /<EverythingSearch /);
  const palette = read("src/components/CommandPalette.tsx");
  assert.match(palette, /"search_everything"/);
  assert.match(palette, /Search everything for/);
  const lib = read("src-tauri/src/lib.rs") + read("src-tauri/src/handlers.rs"); // commands are listed in handlers.rs
  for (const c of ["search_everything", "search_status", "search_settings_set", "search_update_now", "search_rebuild"]) assert.ok(lib.includes(`everything::${c}`), c);
});
