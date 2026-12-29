// The Spotify card on the real Companion page parts (fake Omnex): not connected, it walks through making the
// Spotify developer app and shows the exact redirect address (127.0.0.1, never localhost); a bad Client ID is
// caught before anything opens; Connect sends the Client ID and port. Connected, it shows what plays with its
// buttons (this PC only), the playlists with Play, the switches (DJ off by default, saved to this PC's key) and
// clearing the listening log. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const ID = "0123456789abcdef0123456789abcdef";

async function type(el, text) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
}

function fake(connected) {
  const store = {};
  const ops = [];
  let on = connected;
  const status = () => ({ connected: on, name: on ? "Sam" : "", clientId: on ? ID : "", redirect: "http://127.0.0.1:43117/callback", pc: "DESKTOP-OMNEX", scopes: "" });
  return {
    store,
    ops,
    answers: {
      settings_get_all: () => ({ ...store }),
      settings_set: ({ key, value }) => void (store[key] = value),
      spotify_call: ({ op, args }) => {
        ops.push({ op, args });
        switch (op) {
          case "status": return status();
          case "connect": on = true; return status();
          case "disconnect": on = false; return status();
          case "now": return { uri: "spotify:track:x", title: "Back In Black", artist: "AC/DC", album: "Back In Black", art: "", progressMs: 1000, durationMs: 255000, playing: true, shuffle: false, repeat: "off", volume: 50, here: true };
          case "playlists": return [{ id: "g", name: "Gym", uri: "spotify:playlist:g", count: 42, art: "" }];
          case "log_clear": return 7;
          default: return { say: `Did ${op}.` };
        }
      },
    },
  };
}

test("not connected: the walkthrough, the exact redirect address, a bad Client ID is caught, Connect", async () => {
  const { SpotifyFull } = await load("src/components/argus/SpotifyCard.tsx");
  const f = fake(false);
  const s = await render(h(SpotifyFull), f.answers);
  await settleUntil(() => /Create app/.test(s.text()));
  assert.match(s.text(), /developer\.spotify\.com\/dashboard/);
  assert.match(s.text(), /Create app/);
  assert.match(s.text(), /Web API/);
  assert.match(s.text(), /http:\/\/127\.0\.0\.1:43117\/callback/);
  assert.doesNotMatch(s.text(), /localhost/);
  assert.match(s.text(), /No client secret is needed/);
  assert.match(s.text(), /Premium/);
  assert.match(s.text(), /this PC only \(DESKTOP-OMNEX\)/);
  const input = s.host.querySelector('input[aria-label="Spotify Client ID"]');
  await type(input, "nope");
  await s.click("Connect");
  assert.match(s.text(), /32 letters and numbers/);
  assert.equal(f.ops.filter((o) => o.op === "connect").length, 0, "nothing opened");
  await type(input, ID);
  await s.click("Connect");
  await settleUntil(() => /Connected as Sam/.test(s.text()));
  const c = f.ops.find((o) => o.op === "connect");
  assert.equal(c.args.clientId, ID);
  assert.equal(c.args.port, 43117);
  assert.equal(JSON.parse(f.store["device.argus.spotify"]).clientId, ID, "the Client ID is saved on this PC");
  assert.match(s.text(), /Connected as Sam/);
  assert.match(s.text(), /kept only on this PC/);
});

test("connected: now playing with buttons, playlists, switches, the listening log", async () => {
  const { SpotifyFull } = await load("src/components/argus/SpotifyCard.tsx");
  const f = fake(true);
  const s = await render(h(SpotifyFull), f.answers);
  await settleUntil(() => /Gym/.test(s.text()) && /Back In Black/.test(s.text()));
  assert.match(s.text(), /Back In Black/);
  assert.match(s.text(), /AC\/DC/);
  assert.match(s.text(), /Gym · 42 songs/);
  await s.click(s.host.querySelector('button[aria-label="Next song"]'));
  assert.ok(f.ops.some((o) => o.op === "next"));
  assert.match(s.text(), /Did next\./);
  await s.click("Play");
  assert.deepEqual(f.ops.find((o) => o.op === "play_uri").args.uri, "spotify:playlist:g");
  await s.click("Like");
  assert.ok(f.ops.some((o) => o.op === "like"));
  // DJ announcements: off by default, saved to this PC's key.
  const dj = s.host.querySelector('[aria-label="DJ announcements"]');
  assert.equal(dj.getAttribute("aria-checked"), "false");
  await s.click(dj);
  assert.equal(JSON.parse(f.store["device.argus.spotify"]).dj, true);
  assert.ok(s.host.querySelector('[aria-label="Spotify level while lowered"]'), "the ducking level shows while ducking is on");
  await s.click("Clear");
  assert.ok(f.ops.some((o) => o.op === "log_clear"));
  assert.match(s.text(), /Cleared 7 songs from the listening log/);
  await s.click("Disconnect");
  await settleUntil(() => /Create app/.test(s.text()) && /Disconnected/.test(s.text()));
  assert.match(s.text(), /Disconnected/);
});

test("the card's face", async () => {
  const { SpotifyShort } = await load("src/components/argus/SpotifyCard.tsx");
  const s = await render(h(SpotifyShort), fake(false).answers);
  await settleUntil(() => /Not connected/.test(s.text()));
  assert.match(s.text(), /Not connected/);
  const c = await render(h(SpotifyShort), fake(true).answers);
  await settleUntil(() => /Back In Black/.test(c.text()));
  assert.match(c.text(), /Connected as Sam/);
});

test("the HUD's now-playing panel: Spotify's art and buttons ask the main window", async () => {
  const { HudWindow } = await load("src/components/argus/hud/HudWindow.tsx");
  const { emptySnapshot, HUD_ASK_EVENT } = await load("src/lib/argus/hud/model.ts");
  const NOW = new Date(2026, 11, 27, 22, 0).getTime();
  const art = "data:image/jpeg;base64,/9j/4AAQ";
  const snap = { ...emptySnapshot(NOW), song: { title: "Back In Black", artist: "AC/DC", pos: 30, len: 255, playing: true, app: "Spotify", spotify: true, art, liked: false } };
  const s = await render(h(HudWindow, { initial: { screens: { screens: [[0, 0, 1920, 1080]], main: 0 }, snap, now: NOW } }), {});
  assert.match(s.text(), /Now playing · Spotify/);
  assert.equal(s.host.querySelector(".ah-art")?.getAttribute("src"), art);
  const { listen } = await import("@tauri-apps/api/event");
  const asked = [];
  await listen(HUD_ASK_EVENT, (e) => asked.push(e.payload));
  await s.click(s.host.querySelector('button[aria-label="Next song"]'));
  assert.deepEqual(asked.at(-1), { action: "sp:next" });
  await s.click(s.host.querySelector('button[aria-label="Pause"]'));
  assert.deepEqual(asked.at(-1), { action: "sp:pause" });
  await s.click(s.host.querySelector('button[aria-label="Like"]'));
  assert.deepEqual(asked.at(-1), { action: "sp:like" });
  assert.ok(s.host.querySelector('[aria-label="Spotify controls"] button[data-hit]'), "the buttons take clicks through the HUD");
});
