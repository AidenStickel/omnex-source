// The "Argus: talk" card's welcome-home song on the real screen (owner, 2026-12-27: one song, changeable; medium
// volume, adjustable): "Choose song…" saves the picked file, the row shows its name, the volume slider saves
// 0–100 (60 by default), "Clear" forgets the song, and the full card shows the section.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;

async function slide(el, value) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, String(value));
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
}

test("welcome song: choose, shows the name, volume, clear", async () => {
  const { WelcomeSong } = await load("src/components/argus/WelcomeSong.tsx");
  const store = {};
  let pick = "C:\\Music\\welcome song.mp3";
  const s = await render(h(WelcomeSong), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    argus_song_pick: () => pick,
  });
  const q = (sel) => s.host.querySelector(sel);
  await settleUntil(() => !!q('[aria-label="Welcome song volume"]'));
  assert.match(s.text(), /wake up, daddy's home/);
  assert.equal(q('[aria-label="Welcome song volume"]').value, "60", "medium by default");
  assert.equal(s.button("Test").disabled, true, "nothing to test yet");

  await s.click("Choose song…");
  assert.equal(store["device.argus.welcomeSong"], "C:\\Music\\welcome song.mp3");
  assert.match(s.text(), /welcome song\.mp3/);
  assert.equal(s.button("Test").disabled, false);

  // Cancelling the dialog changes nothing.
  pick = null;
  await s.click("Choose song…");
  assert.equal(store["device.argus.welcomeSong"], "C:\\Music\\welcome song.mp3");

  await slide(q('[aria-label="Welcome song volume"]'), 80);
  assert.equal(store["device.argus.welcomeVolume"], "80");
  assert.match(s.text(), /80%/);

  await s.click("Clear");
  assert.equal(store["device.argus.welcomeSong"], "");
  assert.equal(s.button("Test").disabled, true);
});

test("welcome song: saved settings load back; the full talk card shows the section", async () => {
  const { WelcomeSong } = await load("src/components/argus/WelcomeSong.tsx");
  const store = { "device.argus.welcomeSong": "D:/songs/intro.ogg", "device.argus.welcomeVolume": "35" };
  const s = await render(h(WelcomeSong), { settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value) });
  await settleUntil(() => /intro\.ogg/.test(s.text()));
  assert.equal(s.host.querySelector('[aria-label="Welcome song volume"]').value, "35");

  const { TalkFull } = await load("src/components/argus/TalkCard.tsx");
  const full = await render(h(TalkFull), { settings_get_all: () => ({}), settings_set: () => {}, argus_voiceprint_status: { ready: false, model: "", problem: "" } });
  await settleUntil(() => /Welcome home/.test(full.text()));
  assert.match(full.text(), /Welcome song/);
});

test("clap twice to wake: on for Argus by default, the switch saves 1/0", async () => {
  const { WelcomeSong } = await load("src/components/argus/WelcomeSong.tsx");
  const store = { "companion.on": "1", "companion.character": "hologram" };
  const s = await render(h(WelcomeSong), { settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value) });
  const box = () => s.host.querySelector('[aria-label="Clap twice to wake"]');
  await settleUntil(() => !!box() && box().checked);
  assert.equal(box().checked, true, "on while Argus is the companion");
  await React.act(async () => box().click());
  await settle();
  assert.equal(store["device.voice.clapWake"], "0");
  assert.equal(box().checked, false);
  await React.act(async () => box().click());
  await settle();
  assert.equal(store["device.voice.clapWake"], "1");
});
