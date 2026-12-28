// Hands on screen, running (run.ts) with Tauri's calls mocked: start, a grab and drop, "put it back", the personal
// setup and stop, in order. Made-up hands; no window or camera is touched. Run: node --test tests/ui/handsRun.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, settle } from "../screens/harness.mjs";
import { pose } from "../fixtures/hands-pinch.mjs";

after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
const { mockIPC } = await import("@tauri-apps/api/mocks");

const desk = { x: -1920, y: 0, w: 7680, h: 1080 };
let win = { id: 7, x: 0, y: 100, w: 800, h: 600, title: "notes", unsaved: false, browser: false, max: false };
const calls = [];
mockIPC(
  async (cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "mouse_info") return { supported: true, desk, screens: [-1920, 0, 1920, 3840].map((x) => ({ x, y: 0, w: 1920, h: 1080 })) };
    if (cmd === "settings_get_all") return {};
    if (cmd === "handscreen_at") return win;
    if (cmd === "handscreen_grab") return { x: win.x, y: win.y, w: win.w, h: win.h };
    return null;
  },
  { shouldMockEvents: true },
);
const run = await load("src/lib/camera/handscreen/run.ts");
const { hsFlag } = await load("src/lib/camera/handscreen/flag.ts");
const sent = (cmd) => calls.filter((c) => c.cmd === cmd);
const order = () => calls.map((c) => c.cmd).filter((c) => /^handscreen_(arm|overlay|grab|place)$/.test(c)).map((c, i, a) => (c === a[i - 1] ? null : c)).filter(Boolean);

let t = 1000;
/** One camera check: a hand `k` closed, `dx` to the side on the picture. */
async function check(k, dx = 0) {
  const h = pose(k, { cx: 0.5 + dx });
  run.handTick({ hands: [Object.assign(h.pts, { world: h.world, id: 1, side: "Right" })], aspect: 16 / 9, now: (t += 33), game: false, blocked: false });
  await settle(2);
}

test("run: start, grab, drop, put it back, set up and stop", async () => {
  assert.match(await run.startHandScreen("button"), /^Hands on/);
  assert.deepEqual(order(), ["handscreen_arm", "handscreen_overlay"]);
  for (let i = 0; i < 6; i++) await check(0);
  for (let i = 0; i < 14; i++) await check(1);
  for (let i = 1; i <= 8; i++) await check(1, i * 0.004);
  assert.equal(sent("handscreen_grab").length, 1);
  assert.ok(sent("handscreen_place").length > 0);
  // Let go: what's under the hand is looked up again at once, so a quick re-pinch can't use the old rectangle.
  win = { ...win, x: 300 };
  const looked = sent("handscreen_at").length;
  for (let i = 0; i < 6; i++) await check(0, 0.032);
  assert.ok(sent("handscreen_at").length > looked);
  for (let i = 0; i < 12; i++) await check(1, 0.032);
  assert.equal(sent("handscreen_grab").length, 2);
  for (let i = 0; i < 6; i++) await check(0, 0.032);

  calls.length = 0;
  assert.equal(await run.undoHand(), "Put notes back.");
  assert.deepEqual(sent("handscreen_place").map((c) => c.args), [{ id: 7, x: 300, y: 100, w: 800, h: 600, size: false }].slice(0, sent("handscreen_place").length));
  assert.ok(hsFlag.handAt > 0);

  assert.match(await run.setupHands("button"), /set up your hands/);
  calls.length = 0;
  for (let i = 0; i < 30; i++) await check(1, i * 0.004);
  assert.equal(sent("handscreen_grab").length + sent("handscreen_place").length, 0, "nothing is moved during setup");

  calls.length = 0;
  assert.equal(await run.stopHandScreen("button"), "Hands off.");
  assert.deepEqual(order(), ["handscreen_arm", "handscreen_overlay"]);
  assert.equal(sent("handscreen_arm")[0].args.on, false);
});
