// Argus brain part 2, Task 3: the computer-use loop: when no ability fits, read the window, act by name, read again,
// up to the owner's step cap; Stop ends it; the real-world setting holds. Fake model and fake screen.
// Run: node --test tests/ui/brainComputerUse.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { runBrain, MAX_STEPS, LONG_STEPS } from "../../src/lib/argus/brain/loop.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { stableAbilities } from "../../src/lib/argus/brain/pick.ts";
import { screenOps } from "../../src/lib/argus/brain/screen.ts";
import { decodeBrain } from "../../src/lib/argus/brain/settings.ts";

const all = allAbilities();
const call = (name, args = {}) => ({ function: { name, arguments: args } });
const el = (id, name, kind) => ({ id, name, kind, x: 10 * id, y: 10, w: 40, h: 20, enabled: true, password: false, aid: "" });

async function run(said, script, ext, o = {}) {
  let n = 0;
  const model = async () => {
    const s = script[Math.min(n++, script.length - 1)];
    return { content: s.content ?? "", toolCalls: s.calls ?? [] };
  };
  const ctx = { abilities: stableAbilities(all), all, system: "s", quickDone: true, sir: ", sir", confirm: async () => false, still: o.still, longSteps: o.longSteps, stepMs: 500, run: { step: async () => ({ ok: true, say: "Opened." }), phrase: async () => ({ ok: true, say: "" }), call: async () => [], now: () => 0, ext } };
  const ev = [];
  for await (const e of runBrain(said, ctx, model)) ev.push(e);
  return { ev, last: ev[ev.length - 1], calls: n };
}

test("no ability fits: read the window, click by name, type, check, then answer", async () => {
  const done = [];
  const ext = {
    screen_elements: async () => (done.push("read"), { ok: true, say: 'Window "Settings". Controls: listitem "Bluetooth & devices"; edit "Find a setting".', more: true }),
    click_element: async (a) => (done.push(`click ${a.name}`), { ok: true, say: `Clicked ${a.name}. Now in "Bluetooth".`, spoken: `Clicked ${a.name}.` }),
    type_text: async (a) => (done.push(`type ${a.text}`), { ok: true, say: "Typed it into Find a setting.", spoken: "Typed it." }),
  };
  const r = await run("turn on bluetooth in settings and search for mouse", [
    { calls: [call("screen_elements", {})] },
    { calls: [call("click_element", { name: "Bluetooth & devices" })] },
    { calls: [call("type_text", { text: "mouse", into: "Find a setting" })] },
    { content: "Bluetooth's open and I've searched for mouse, sir." },
  ], ext);
  assert.deepEqual(done, ["read", "click Bluetooth & devices", "type mouse"]);
  assert.equal(r.last.text, "Bluetooth's open and I've searched for mouse, sir.");
});

test("work on screen gets the owner's step cap; other requests keep 8", async () => {
  assert.equal(MAX_STEPS, 8);
  assert.equal(LONG_STEPS, 16);
  let i = 0;
  const ext = { scroll_screen: async () => ({ ok: true, say: `Scrolled ${++i}.` }) };
  const many = Array.from({ length: 40 }, (_, k) => ({ calls: [call("scroll_screen", { direction: "down", amount: (k % 20) + 1 })] }));
  const r = await run("scroll down until you find it, then tell me", many, ext, { longSteps: 12 });
  assert.match(r.last.text, /stopped after 12 steps/);
  const plain = Array.from({ length: 40 }, (_, k) => ({ calls: [call("set_volume", { level: k + 1 })] }));
  const r2 = await run("set the volume up and up and up", plain, {});
  assert.match(r2.last.text, /stopped after 8 steps/);
});

test("Stop (the panel button, or anything newer said) ends the work between steps", async () => {
  let stop = false, clicks = 0;
  const ext = { click_element: async () => (clicks++ === 1 && (stop = true), { ok: true, say: "Clicked." }) };
  const many = Array.from({ length: 10 }, () => ({ calls: [call("click_element", { name: `Next ${Math.random()}` })] }));
  const r = await run("click next until the end, then tell me", many, ext, { still: () => !stop });
  assert.equal(clicks, 2);
  assert.equal(r.last.text, "");
});

test("the real-world setting: 'open the site only' never works in a cart or checkout", async () => {
  const cart = { hwnd: 1, title: "Your cart - Chrome", exe: "chrome.exe", rect: [0, 0, 800, 600], uac: false, elements: [el(1, "Quantity", "edit"), el(2, "Remove", "button"), el(3, "Continue", "button")] };
  const acts = [];
  const deps = (realWorld) => ({ observe: async () => cart, act: async (a) => (acts.push(a), "ok"), begin: async () => {}, end: async () => {}, focus: async () => ({ title: "" }), sleep: async () => {}, realWorld });
  const open = screenOps(deps("open"));
  assert.equal((await open.click_element({ name: "Continue" })).ok, false);
  assert.equal((await open.type_text({ text: "2", into: "Quantity" })).ok, false);
  assert.equal(acts.length, 0);
  const upTo = screenOps(deps("checkout"));
  assert.ok((await upTo.click_element({ name: "Continue" })).ok);
});

test("the step cap is a setting with the owner's choices", () => {
  assert.equal(decodeBrain({}).steps, 16);
  assert.equal(decodeBrain({ "device.argus.brain.steps": "24" }).steps, 24);
  assert.equal(decodeBrain({ "device.argus.brain.steps": "999" }).steps, 16);
});
