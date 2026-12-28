// 5.12 (UI-19, UI-10): command palette pages. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { palettePages, HUBS } from "../../src/lib/hubs.ts";

test("each page appears once and the missing pages are there", () => {
  const ids = palettePages(true, true).map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ["settings", "whatsnew", "multi", "images", "storage", "developer"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("roadmap"), "the Roadmap page is gone (2026-12-28)");
});

test("Simple mode hides advanced hubs; Developer tools need developer mode", () => {
  const ids = palettePages(false, false).map((p) => p.id);
  for (const h of HUBS.filter((x) => x.advanced)) assert.ok(!ids.includes(h.id), h.id);
  assert.ok(!ids.includes("developer"));
});

test("Storage is reachable from Usage & Stats", () => {
  assert.ok(HUBS.find((h) => h.id === "usage")?.tabs?.some((t) => t.id === "storage"));
});
