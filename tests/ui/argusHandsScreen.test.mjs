// The Companion page's "Hands and games" card on the real screen (Argus answers 6 and 12): the short card (mode,
// pictures, game count, Rescan) and the full panel (the three modes with the hard limits, the stops, the model,
// in-game voice, Discord's keys, the game list with Launch). Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;

async function choose(el, value) {
  await React.act(async () => {
    el.value = value;
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
}
async function type(el, text) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
}

const GAMES = [
  { id: "riot:valorant", name: "VALORANT", store: "riot", lastPlayed: null },
  { id: "steam:730", name: "Counter-Strike 2", store: "steam", lastPlayed: 300 },
];

test("Hands and games: modes, stops, pictures, Discord keys and launching a game", async () => {
  const { HandsShort, HandsFull } = await load("src/components/argus/HandsCard.tsx");
  const saved = {};
  const answers = {
    settings_get_all: { "argus.discordMute": "ctrl+alt+m" },
    settings_set: (a) => void (saved[a.key] = a.value),
    argus_games_list: (a) => (a.refresh ? [...GAMES, { id: "epic:Fortnite", name: "Fortnite", store: "epic" }] : GAMES),
    argus_games_launch: (a) => ({ id: a.id, name: GAMES.find((g) => g.id === a.id)?.name ?? "?" }),
  };
  const s = await render(h("div", null, h(HandsShort), h(HandsFull)), answers);
  const q = (sel) => s.host.querySelector(sel);
  // The short card: fully on its own by default, two games found.
  assert.equal(q('select[aria-label="How Argus operates apps"]').value, "auto");
  assert.match(s.text(), /2 found/);
  assert.match(s.text(), /say “stop”, press Esc or fling the mouse/);
  await choose(q('select[aria-label="How Argus operates apps"]'), "ask");
  assert.equal(saved["argus.handsMode"], "ask");

  // The full panel: the hard limits are always listed (no switch), the stops and pictures are switches.
  assert.match(s.text(), /passwords and payment details, buying, sending or posting, deleting, and Windows permission prompts/);
  await s.click("Just explain");
  assert.equal(saved["argus.handsMode"], "explain");
  const esc = [...s.host.querySelectorAll("label.cp-check")].find((l) => l.textContent.includes("Esc stops it")).querySelector("input");
  await React.act(async () => esc.click());
  await settle();
  assert.equal(saved["argus.handsEscStop"], "0");
  s.host.querySelectorAll('[aria-label="Find things in pictures"]')[1].click();
  await settle();
  assert.equal(saved["argus.handsVision"], "0");

  // Discord's keys: the saved one shows; a bad one isn't saved, a good one is.
  const mute = q('input[aria-label="Discord mute key"]');
  assert.equal(mute.value, "ctrl+alt+m");
  await type(mute, "banana");
  await React.act(async () => mute.dispatchEvent(new window.Event("blur", { bubbles: false })));
  assert.equal(saved["argus.discordMute"], undefined);
  await type(mute, "Ctrl + Shift + K");
  await React.act(async () => mute.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true })));
  await settle();
  assert.equal(saved["argus.discordMute"], "ctrl+shift+k");

  // Games: the list with stores, Launch, and Rescan finds a new one.
  assert.match(s.text(), /VALORANT · Riot/);
  assert.match(s.text(), /Counter-Strike 2 · Steam/);
  await s.click(s.buttons().filter((b) => b.textContent === "Launch")[0]);
  assert.equal(s.sent("argus_games_launch")[0].args.id, "riot:valorant");
  assert.match(s.text(), /Launching VALORANT/);
  await s.click(s.buttons().filter((b) => b.textContent === "Rescan")[1]);
  assert.equal(s.sent("argus_games_list").some((c) => c.args.refresh === true), true);
  assert.match(s.text(), /Fortnite · Epic/);
});
