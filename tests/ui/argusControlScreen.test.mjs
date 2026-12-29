// Argus Control on the real Companion page (fake Omnex parts): the Control card, the full panel's light buttons
// (an effect link when SignalRGB's API is off), the pulse switch, running a ready-made protocol (the graphics
// card goes to Game mode, the lights change), making a protocol from a sentence and saving it, and Home
// Assistant's address and token going to the credential store (never into the settings).
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

async function type(el, text) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
}

function fake(init = {}) {
  const store = { ...init };
  return {
    store,
    answers: {
      settings_get_all: () => ({ ...store }),
      settings_set: ({ key, value }) => void (store[key] = value),
      argus_rgb_info: { installed: true, effects: ["Solid Color", "Rainbow", "Neon Shift"] },
      argus_rgb: () => { throw "SignalRGB's local API isn't answering."; },
      argus_rgb_url: null,
      argus_ha_status: { url: "", saved: false },
      argus_ha_connect: ({ url }) => ({ url, saved: true }),
      argus_ha_states: [{ id: "light.desk_lamp", domain: "light", name: "Desk lamp", state: "off" }],
      gpu_mode_get: { mode: "code" },
      gpu_mode_set: { mode: "game" },
      local_models: [],
      local_model_action: null,
      argus_game_scan: { roots: ["D:\\SteamLibrary\\steamapps\\common"], running: null },
      pc_action: { say: "ok", undo: null },
      voice_understand: () => { throw "no AI in this test"; },
      companion_show: null,
      plugin_event_emit: null,
    },
  };
}

test("Control card: lights, pulse, a protocol run, a protocol from a sentence, Home Assistant", async () => {
  localStorage.removeItem("omnex.argus.rgbLast");
  const f = fake();
  const { ControlFull, ControlShort } = await load("src/components/argus/ControlCard.tsx");
  const short = await render(h(ControlShort), f.answers);
  await settleUntil(() => /Gaming/.test(short.text()));
  assert.match(short.text(), /SignalRGB by voice/);
  assert.ok(short.button("Movie"), "protocol buttons on the card face");
  await short.unmount();

  const s = await render(h(ControlFull), f.answers);
  await settleUntil(() => /Installed on this PC/.test(s.text()));
  await s.click("Red");
  await settleUntil(() => s.sent("argus_rgb_url").length > 0);
  assert.equal(s.sent("argus_rgb_url")[0].args.url, "effect/apply/Solid%20Color?color=%23ff0000&breathe=false&-silentlaunch-", "no API: SignalRGB's effect link");
  await settleUntil(() => /Lights set to red/.test(s.text()));

  await s.click(s.host.querySelector('button[aria-label="Pulse with Argus\'s voice"]'));
  assert.equal(JSON.parse(f.store["device.argus.control"]).rgbPulse, true);

  // A ready-made protocol: Game mode for the card, Neon Shift for the lights, and its line.
  const gaming = s.host.querySelector('li[aria-label="Gaming protocol"]');
  await s.click([...gaming.querySelectorAll("button")].find((b) => b.textContent === "Run"));
  // Dramatic protocols (2026-12-27): the steps tick off a beat apart, so wait for the run itself, not its listed line.
  await settleUntil(() => s.sent("argus_rgb_url").some((c) => c.args.url.startsWith("effect/apply/Neon%20Shift")), 8000);
  await settleUntil(() => /Gaming protocol engaged\. The graphics card is all yours\.(?!”)/.test(s.text()), 8000);
  assert.deepEqual(s.sent("gpu_mode_set")[0].args, { mode: "game" });
  assert.ok(s.sent("argus_rgb_url").some((c) => c.args.url.startsWith("effect/apply/Neon%20Shift")));

  // A new protocol from a sentence (the built-in rules; no AI needed), then saved.
  await s.click("New protocol");
  await type(s.host.querySelector('input[aria-label="Protocol name"]'), "movie night");
  await type(s.host.querySelector('input[aria-label="Describe the protocol"]'), "dim the lights and open netflix");
  await s.click("Make steps");
  await settleUntil(() => /Done/.test(s.text()));
  assert.equal(s.sent("voice_understand").length, 0, "zero tokens when the rules understand it");
  await s.click("Save protocol");
  await settleUntil(() => /Saved Movie night/.test(s.text()));
  const saved = JSON.parse(f.store["argus.protocols"]);
  assert.deepEqual(saved.list[0], { id: "movie-night", name: "Movie night", steps: [{ kind: "rgb_brightness", value: "30" }, { kind: "open_url", value: "https://www.netflix.com" }] });
  assert.ok(s.host.querySelector('li[aria-label="Movie night protocol"]'));

  // Home Assistant: the token goes to the PC side only.
  await type(s.host.querySelector('input[aria-label="Home Assistant address"]'), "http://homeassistant.local:8123");
  await type(s.host.querySelector('input[aria-label="Home Assistant token"]'), "abc.def.ghi");
  await s.click("Connect");
  await settleUntil(() => /Connected/.test(s.text()));
  assert.deepEqual(s.sent("argus_ha_connect")[0].args, { url: "http://homeassistant.local:8123", token: "abc.def.ghi" });
  assert.equal(s.host.querySelector('input[aria-label="Home Assistant token"]').value, "", "the token field is cleared");
  assert.ok(!Object.values(f.store).some((v) => String(v).includes("abc.def.ghi")), "never in the settings");
  assert.equal(JSON.parse(f.store["device.argus.control"]).haOn, true);
  await s.click("Find devices");
  await settleUntil(() => /Desk lamp/.test(s.text()));
  await s.unmount();
});
