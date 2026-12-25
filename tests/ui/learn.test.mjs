// 5.14 (N188) Learn from the web: the status line and the weekly refresh line. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { learnLine, refreshLine } from "../../src/lib/learn.ts";

const day = 86_400_000;
const now = Date.UTC(2026, 11, 24, 12);
const st = (over = {}) => ({ running: false, topics: "", topic: "", added: 0, skipped: 0, removed: 0, pages: 0, note: "", anyChat: false, weekly: true, refreshedAt: 0, ...over });

test("the status line counts pages, new ones and removed ones", () => {
  assert.equal(learnLine(null), "");
  assert.equal(learnLine(st()), "0 pages learned");
  assert.equal(learnLine(st({ pages: 1 })), "1 page learned");
  assert.equal(learnLine(st({ pages: 12, added: 3, removed: 1 })), "12 pages learned, 3 new, 1 removed");
  assert.equal(learnLine(st({ running: true, topic: "Rust releases", added: 2 })), "Reading about Rust releases… 2 new");
  assert.equal(learnLine(st({ running: true, removed: 1 })), "Reading about your topics… 0 new, 1 removed");
});

test("the refresh line says when pages were read and when the next refresh is", () => {
  assert.equal(refreshLine(st({ pages: 4 }), now), "Not read in full yet. Next refresh soon.");
  assert.equal(refreshLine(st({ pages: 4, refreshedAt: now - 2 * day }), now), "Last read 2 days ago. Next refresh in 5 days.");
  assert.equal(refreshLine(st({ pages: 4, refreshedAt: now - 1 * day }), now), "Last read yesterday. Next refresh in 6 days.");
  assert.equal(refreshLine(st({ pages: 4, refreshedAt: now - 8 * day }), now), "Last read 8 days ago. Next refresh soon.");
  assert.equal(refreshLine(st({ pages: 4, refreshedAt: now, weekly: false }), now), "Last read today. Weekly refresh is off.");
  assert.equal(refreshLine(st({ refreshedAt: now }), now), "Last read today.", "nothing to refresh yet");
});

test("the Learn tab has both switches and Refresh now", () => {
  const page = fs.readFileSync(new URL("../../src/pages/LibraryPage.tsx", import.meta.url), "utf8");
  assert.match(page, /learn_options/);
  assert.match(page, /learn_refresh/);
  assert.match(page, /Let every chat use learned pages/);
  assert.match(page, /Refresh every week/);
});
