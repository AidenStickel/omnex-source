// Voice extras: the Analytics sheet drawn in a fake page — ranges, the first-try chart and its table view,
// goals (editable), speed per step, top and most-failed commands, where answers came from, and the history
// with search, Replay and Fix it. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const PLAY = [{ action: "media", args: { op: "play" } }];
const t = (via, ms = 100) => ({ heardMs: ms, understoodMs: 2, doneMs: 40, totalMs: ms + 42, via });

async function sheet() {
  const { voiceController } = await load("src/components/VoiceControl.tsx");
  const { emptyBrain } = await load("src/lib/voice/v3/learning.ts");
  const { logOk, logFail, noteClip } = await load("src/lib/voice/v3/turnLog.ts");
  const ctl = voiceController();
  const now = Date.now();
  let b = emptyBrain();
  for (let i = 0; i < 3; i++) b = logOk(b, "play the music", PLAY, t("built-in"), now - 1000).brain;
  noteClip("C:/x/voice/commands/20261225-120000-001.wav");
  b = logOk(b, "resume the tunes", PLAY, t("meaning match", 300), now - 900).brain;
  b = logFail(b, "tai pillow", "notFound", t(""), now - 800).brain;
  ctl.store.brain = b;
  ctl.store.loaded = true;
  const fixes = [];
  ctl.fixRun = (id, text) => void fixes.push([id, text]);
  const { AnalyticsSheet } = await load("src/components/voicepage/extras/AnalyticsSheet.tsx");
  const s = await render(h(AnalyticsSheet), { settings_get_all: {}, settings_set: null, voice3_clip: "data:audio/wav;base64,UklGRg==", model_slots_call: null });
  await settle(30);
  return { s, fixes };
}

test("analytics: first try, goals, speed per step, top and failed commands, sources", async () => {
  const { s } = await sheet();
  const text = s.text();
  assert.match(text, /Understood first try/);
  assert.match(text, /80%/, "4 of 5 today");
  assert.match(text, /Goals/);
  assert.match(text, /Built-in commands/);
  assert.match(text, /Hearing/);
  assert.match(text, /Top commands/);
  assert.match(text, /tai pillow/);
  assert.match(text, /Meaning match/);
  await s.click(s.button("7 days"));
  await settle(5);
  await s.click(s.button("Table"));
  await settle(5);
  assert.ok(s.host.querySelector("table.vx-table"), "a table view of the chart");
  await s.unmount();
});

test("analytics: a goal can be changed and is saved", async () => {
  const { s } = await sheet();
  await s.click(s.button("Edit goals"));
  const box = s.host.querySelector('input[aria-label="Understood first try goal"]');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, "90");
  await React.act(async () => void box.dispatchEvent(new window.Event("input", { bubbles: true })));
  await s.click(s.button("Save goals"));
  await settle(5);
  const saved = s.sent("settings_set").map((c) => c.args).find((a) => a.key === "device.voice.goals");
  assert.equal(JSON.parse(saved.value).firstTry, 90);
  await s.unmount();
});

test("history: search, Replay a recording, Fix it", async () => {
  const { s, fixes } = await sheet();
  const search = s.host.querySelector('input[aria-label="Search history"]');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(search, "tunes");
  await React.act(async () => void search.dispatchEvent(new window.Event("input", { bubbles: true })));
  await settle(5);
  const rows = [...s.host.querySelectorAll(".vx-history li")];
  assert.equal(rows.length, 1);
  await s.click([...rows[0].querySelectorAll("button")].find((b) => b.textContent.includes("Replay")));
  await settle(5);
  assert.equal(s.sent("voice3_clip")[0].args.name, "20261225-120000-001");
  await s.click([...rows[0].querySelectorAll("button")].find((b) => b.textContent === "Fix it"));
  const box = s.host.querySelector('input[aria-label="What it should have done"]');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, "open spotify");
  await React.act(async () => void box.dispatchEvent(new window.Event("input", { bubbles: true })));
  await s.click(s.button("Save"));
  assert.equal(fixes[0][1], "open spotify");
  await s.unmount();
});
