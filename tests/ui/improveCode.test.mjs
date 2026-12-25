// 5.15 (N193): the Omnex code track on the Improve page: tested changes wait for Approve or Reject, at most 3.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page = fs.readFileSync(new URL("../../src/pages/ImprovePage.tsx", import.meta.url), "utf8");
const rust = fs.readFileSync(new URL("../../src-tauri/src/improve.rs", import.meta.url), "utf8");
const code = fs.readFileSync(new URL("../../src-tauri/src/improve/code.rs", import.meta.url), "utf8");

test("a waiting change has Approve and Reject, and says what Approve does", () => {
  assert.match(page, />\s*Approve\s*</);
  assert.match(page, />\s*Reject\s*</);
  assert.match(page, /omnex-kept/, "Approve copies to omnex-kept; you merge it yourself");
  assert.match(page, /Nothing is pushed or published/);
});

test("the page and Rust agree on at most 3 waiting changes", () => {
  const ui = Number(page.match(/const MAX_WAITING = (\d+);/)?.[1]);
  const rs = Number(code.match(/pub const MAX_WAITING: usize = (\d+);/)?.[1]);
  assert.equal(ui, 3);
  assert.equal(rs, ui);
});

test("the code area is connected and runs its jobs through Build itself", () => {
  assert.match(rust, /code::CodeArea::new/);
  assert.match(code, /ctx\.job\(/, "Build itself's own job step does the work");
  assert.doesNotMatch(code, /git\(\s*[^)]*"push"/, "nothing is ever pushed");
});
