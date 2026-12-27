// The Companion page's "Argus: talk" card on the real screen: the short card's defaults (when it matters, adapts to
// me, briefings on, stays where put) and the full panel: proactivity, personality, briefings, the city search,
// conversation (keep talking, talk over it, only my voice + voiceprint), fast answers, HUD panels and monitors.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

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

test("Argus talk card: defaults, every choice saves an argus.* setting, city search, voiceprint", async () => {
  const { TalkShort, TalkFull } = await load("src/components/argus/TalkCard.tsx");
  const store = {};
  const s = await render(h("div", null, h(TalkShort), h(TalkFull)), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    argus_geocode: ({ name }) => (name === "Denver" ? [{ name: "Denver, Colorado, United States", lat: 39.74, lon: -104.99 }] : []),
    argus_voiceprint_status: { ready: false, model: "", problem: "Put a sherpa-onnx speaker model in your models folder." },
  });
  const q = (sel) => s.host.querySelector(sel);
  await settleUntil(() => !!q('select[aria-label="Speaks up"]'));
  assert.equal(q('select[aria-label="Speaks up"]').value, "matters");
  assert.equal(q('select[aria-label="Personality"]').value, "adaptive");
  assert.equal(q('select[aria-label="Monitors"]').value, "stay");
  await choose(q('select[aria-label="Speaks up"]'), "asked");
  assert.equal(store["argus.proactivity"], "asked");

  await s.click("Dry British butler");
  assert.equal(store["argus.personality"], "butler");
  await s.click("Follows my attention");
  assert.equal(store["argus.monitors"], "follow");
  await s.click(q('[aria-label="Evening wrap-up"]'));
  assert.equal(store["argus.briefEvening"], "0");

  // The city: found and saved as JSON; the row then shows its name.
  await type(q('[aria-label="City for the weather"]'), "Denver");
  await s.click("Find");
  assert.deepEqual(JSON.parse(store["argus.location"]), { name: "Denver, Colorado, United States", lat: 39.74, lon: -104.99 });
  await settleUntil(() => /Denver, Colorado/.test(s.text()));
  assert.match(s.text(), /Denver, Colorado/);

  // Talk over replies is voice control's own switch.
  await s.click(q('[aria-label="Talk over replies"]'));
  assert.equal(store["device.voice.sw.bargeIn"], "0");
  assert.match(s.text(), /Learn your voice first/);
  await s.click("Learn my voice");
  await settleUntil(() => /speaker model/.test(s.text()));
  assert.match(s.text(), /Put a sherpa-onnx speaker model/);

  await s.click(q('[aria-label="Fast local answers"]'));
  assert.equal(store["argus.fastVoice"], "0");
  await s.click(q('[aria-label="HUD panels"]'));
  assert.equal(store["argus.panels"], "0");
});
