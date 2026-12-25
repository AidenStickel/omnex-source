// N176: the graphics card modes (Code, Images, Game) as the card and the tray show them. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { GPU_MODES, GPU_MODE_LABEL, memoryLine, offerGame, reportLine, statusLine } from "../../src/lib/gpuMode.ts";

test("three modes with plain names, in the order the button shows them", () => {
  assert.deepEqual(GPU_MODES, ["code", "images", "game"]);
  assert.deepEqual(GPU_MODES.map((m) => GPU_MODE_LABEL[m]), ["Code", "Images", "Game"]);
});

test("free memory reads in GB, and a card that can't be read says so", () => {
  assert.equal(memoryLine(7692, 8192), "7.5 GB free of 8.0 GB");
  assert.equal(memoryLine(9000, 8192), "8.0 GB free of 8.0 GB");
  assert.equal(memoryLine(-5, 8192), "0.0 GB free of 8.0 GB");
  assert.match(memoryLine(null, 8192), /can't be read/);
  assert.match(memoryLine(100, 0), /can't be read/);
});

test("the last switch says where it went and how long it took", () => {
  assert.equal(reportLine({ from: "code", mode: "game", steps: [], ms: 4200, freeMb: 7692, totalMb: 8192 }), "Switched to Game in 4.2 s.");
  assert.equal(reportLine({ from: "images", mode: "images", steps: [], ms: 950, freeMb: null, totalMb: null }), "Images mode checked again in 0.9 s.");
  assert.equal(reportLine(null), "");
});

test("Game is offered while a full-screen program runs, and only until Game is on", () => {
  assert.equal(offerGame({ screen: "game", mode: "code" }), true);
  assert.equal(offerGame({ screen: "fullscreen", mode: "images" }), true);
  assert.equal(offerGame({ screen: "game", mode: "game" }), false);
  assert.equal(offerGame({ screen: "normal", mode: "code" }), false);
  assert.equal(offerGame(null), false);
});

test("the status shows the mode, and the free memory in Game mode", () => {
  const base = { autoGame: false, screen: "normal", backTo: null, last: null };
  assert.equal(statusLine({ ...base, mode: "game", freeMb: 7692, totalMb: 8192 }), "Game mode · 7.5 GB free of 8.0 GB");
  assert.equal(statusLine({ ...base, mode: "code", freeMb: 1000, totalMb: 8192 }), "Code mode");
  assert.equal(statusLine({ ...base, mode: "game", freeMb: null, totalMb: null }), "Game mode");
  assert.equal(statusLine(null), "Checking…");
});
