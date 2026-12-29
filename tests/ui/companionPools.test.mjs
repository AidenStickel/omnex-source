// Companion pools: the brain's general picks become a character's own context animations (CRT Bot's 63).
import { test } from "node:test";
import assert from "node:assert/strict";
import { musicMove, MUSIC_GAP_MS, poolSwap, workingBase } from "../../src/lib/companion/pools.ts";

const crt = { rareIdle: ["coffee", "reading"], cheer: ["victory"], sorry: ["raincloud"], music: ["headphones", "robodance"], working: ["typing"], scan: ["radar"] };

test("a rare idle becomes a pool animation most of the time, never for a character without pools", () => {
  assert.equal(poolSwap("rare1", crt, () => 0.1), "coffee");
  assert.equal(poolSwap("rare1", crt, () => 0.9), "rare1", "the dice can keep the original");
  assert.equal(poolSwap("rare1", undefined, () => 0), "rare1");
  assert.equal(poolSwap("happy", crt, () => 0.2), "victory");
  assert.equal(poolSwap("sorry", crt, () => 0.1), "raincloud");
  assert.equal(poolSwap("listening", crt, () => 0), "listening", "voice states are never swapped");
});

test("music: moves run back to back while the beat plays, never the same twice when there is a choice", () => {
  assert.equal(MUSIC_GAP_MS, 100, "owner: music moves should repeat constantly");
  assert.equal(musicMove(112, crt, 1000, 0, () => 0.7), "robodance");
  assert.equal(musicMove(112, crt, 50, 0, () => 0), null, "a short breath first");
  assert.equal(musicMove(112, crt, 1000, 0, () => 0, "headphones"), "robodance", "no repeat");
  assert.equal(musicMove(0, crt, 1000, 0, () => 0), null, "no music");
  assert.equal(musicMove(112, {}, 1000, 0, () => 0), null, "no music pool");
});

test("working: CRT Bot types, others keep the default", () => {
  assert.equal(workingBase(crt, "thinking"), "typing");
  assert.equal(workingBase(undefined, "thinking"), "thinking");
});

test("CRT Bot has at least three music moves to rotate through", async () => {
  const { CHARACTERS } = await import("../../src/lib/companion/characters.ts");
  assert.ok((CHARACTERS.crt.pools?.music?.length ?? 0) >= 3);
});
