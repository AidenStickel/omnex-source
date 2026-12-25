// 5.15 (N192): the knowledge track on the Improve page: questions that failed and pass now, with their source.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fixedText, sourceLink } from "../../src/lib/improve.ts";

const day = (ms) => new Date(ms).toISOString().slice(0, 10);

test("a fixed question says when it failed, since when it passes, and links its page", () => {
  const f = { question: "What is the newest version of Freedon?", model: "qwen3.5-4b", failedAt: Date.UTC(2026, 11, 17), passedAt: Date.UTC(2026, 11, 24), source: "https://blog.freedon.example/9.4.0", changeId: "c1" };
  assert.equal(fixedText(f, day), "Failed 2026-12-17, passes since 2026-12-24");
  assert.equal(fixedText({ ...f, failedAt: 0 }, day), "Failed before, passes since 2026-12-24");
  assert.equal(sourceLink(f.source), "https://blog.freedon.example/9.4.0");
  assert.equal(sourceLink("Skill steps"), "", "a skill isn't a link");
  assert.equal(sourceLink("javascript:alert(1)"), "", "only web addresses open");
});

test("the page lists fixed questions with their source, and Rust sends them", () => {
  const page = fs.readFileSync(new URL("../../src/pages/ImprovePage.tsx", import.meta.url), "utf8");
  assert.match(page, /Fixed by what it learned/);
  assert.match(page, /sourceLink\(f\.source\)/);
  assert.match(page, /openUrl\(link\)/, "learned links open in your browser, outside Omnex");
  const rust = fs.readFileSync(new URL("../../src-tauri/src/improve.rs", import.meta.url), "utf8");
  assert.match(rust, /fixed: knowledge::fixed\(&db\)/);
  assert.match(rust, /knowledge::KnowledgeArea::new/, "the knowledge area is connected");
});
