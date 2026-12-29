// The Companion page's "Desktop and screen" card on the real screen: the short card's three choices, and the full
// panel: climbing, screens (which screen for "this screen only"), screen awareness (what "what's this?" reads only
// with help on ask), your own app list (add, kind, remove, check a program) and the never-react list.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;

async function type(el, text) {
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await settle();
}
async function choose(el, value) {
  await React.act(async () => {
    el.value = value;
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
}

test("Desktop and screen: climbing, screens, screen awareness, your apps and the never list", async () => {
  const { DesktopShort, DesktopFull } = await load("src/components/companion/p2/P2Desktop.tsx");
  const { COMPANION_DEFAULTS } = await load("src/lib/companion/settings.ts");
  const { screenFlags } = await load("src/lib/companion/screenHelp.ts");
  const saved = {};
  function Host() {
    const [s, setS] = React.useState({ ...COMPANION_DEFAULTS });
    const set = (k, v) => {
      saved[k] = v;
      setS((o) => ({ ...o, [k]: v }));
    };
    return h("div", null, h(DesktopShort, { s, set }), h(DesktopFull, { s, set }));
  }
  const s = await render(h(Host), {});
  const q = (sel) => s.host.querySelector(sel);
  // The short card: the owner's defaults.
  assert.equal(q('select[aria-label="Climb on windows"]').value, "active");
  assert.equal(q('select[aria-label="Screens"]').value, "follow");
  assert.equal(q('select[aria-label="Screen awareness"]').value, "help");
  assert.match(s.text(), /never saved/);
  await choose(q('select[aria-label="Climb on windows"]'), "any");
  assert.equal(saved.climbOn, "any");

  // Screens: this screen only shows the screen picker.
  assert.equal(q('select[aria-label="Which screen"]'), null);
  await s.click("This screen only");
  assert.equal(saved.screens, "stay");
  await choose(q('select[aria-label="Which screen"]'), "1");
  assert.equal(saved.screenPick, 1);

  // Screen awareness: what "what's this?" reads is only offered with help on ask; the phrase flag follows.
  assert.ok(q('[aria-label="What\'s this reads"]'));
  await s.click("The whole screen");
  assert.equal(saved.screenScope, "screen");
  await s.click("App reactions only");
  assert.equal(saved.screenAware, "react");
  assert.equal(screenFlags.help, false);
  assert.equal(q('[aria-label="What\'s this reads"]'), null);
  await s.click("Reactions + help on ask");
  assert.equal(screenFlags.help, true);

  // Your apps: add one, name it, pick its kind, check it, remove it.
  await s.click("Add an app");
  await type(q('input[aria-label="Program name"]'), "OBS64.exe");
  await choose(q('select[aria-label="Kind of OBS64.exe"]'), "video");
  assert.equal(saved.appMap, "obs64 = video");
  await type(q('input[aria-label="Check a program"]'), "obs64");
  assert.match(s.text(), /obs64 counts as: Video player/);
  await type(q('input[aria-label="Check a program"]'), "spotify");
  assert.match(s.text(), /spotify counts as: Music/, "the built-in list");
  await s.click("Remove");
  assert.equal(saved.appMap, "");

  // Never react to: add and remove.
  await type(q('input[aria-label="Never react to this program"]'), "Teams.exe");
  await s.click("Add");
  assert.equal(saved.appNever, "teams");
  assert.ok(q('[aria-label="Stop ignoring teams"]'));
  await React.act(async () => q('[aria-label="Stop ignoring teams"]').click());
  await settle();
  assert.equal(saved.appNever, "");
});
