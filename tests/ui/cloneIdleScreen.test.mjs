// Justin's voice on demand on the Voice page (Speaking): the idle minutes and the fallback choice are saved, the
// status line shows loaded or unloaded and the cached lines, Unload now only for a model Omnex started.
// Run: node --test tests/ui/cloneIdleScreen.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

after(close);

const status = (o = {}) => ({ loaded: true, loading: false, ours: true, lines: 12, bytes: 0, idleMins: 5, notReady: "fast", idleSecs: 3, queued: 0, unloads: 0, line: "", ...o });

test("defaults show 5 minutes and the fast-voice fallback; changes are saved", async () => {
  const { CloneIdleRow } = await load("src/components/voice/CloneIdleRow.tsx");
  const s = await render(React.createElement(CloneIdleRow), { settings_get_all: {}, settings_set: null, clone_voice: status() });
  assert.match(s.text(), /Unload Justin's voice when idle/);
  assert.match(s.text(), /Justin's voice: loaded, 12 lines cached/);
  const input = s.host.querySelector('input[type="number"]');
  assert.equal(input.value, "5");
  const select = s.host.querySelector("select");
  assert.equal(select.value, "fast");
  await React.act(async () => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    set.call(input, "12");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await React.act(async () => input.dispatchEvent(new window.FocusEvent("blur", { bubbles: false })));
  await React.act(async () => input.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true })));
  await s.settle();
  assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.voice.cloneIdleMins", value: "12" });
  await React.act(async () => {
    select.value = "wait";
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await s.settle();
  assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.voice.cloneNotReady", value: "wait" });
  await s.click("Unload now");
  assert.ok(s.sent("clone_voice").some((c) => c.args.op === "unload"));
  await s.unmount();
});

test("an unloaded voice offers Load now; one started outside Omnex has no Unload button", async () => {
  const { CloneIdleRow } = await load("src/components/voice/CloneIdleRow.tsx");
  const off = await render(React.createElement(CloneIdleRow), { settings_get_all: { "device.voice.cloneIdleMins": "0" }, settings_set: null, clone_voice: status({ loaded: false, lines: 1 }) });
  assert.match(off.text(), /unloaded, 1 line cached/);
  assert.equal(off.host.querySelector('input[type="number"]').value, "0");
  await off.click("Load now");
  assert.ok(off.sent("clone_voice").some((c) => c.args.op === "load"));
  await off.unmount();
  const theirs = await render(React.createElement(CloneIdleRow), { settings_get_all: {}, settings_set: null, clone_voice: status({ ours: false }) });
  assert.match(theirs.text(), /started outside Omnex/);
  assert.ok(!theirs.buttons().some((b) => b.textContent.includes("Unload now")));
  await theirs.unmount();
});
