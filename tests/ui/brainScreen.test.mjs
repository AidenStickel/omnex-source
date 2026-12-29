// Argus brain part 2, Task 1: the screen reader and hands (accessibility tree), with a fake window.
// Run: node --test tests/ui/brainScreen.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffObs, elementsText, findEl, keysOf, screenOps, sendsHere } from "../../src/lib/argus/brain/screen.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { stableAbilities } from "../../src/lib/argus/brain/pick.ts";
import { runBrain } from "../../src/lib/argus/brain/loop.ts";

const el = (id, name, kind, x = 100, y = 100, extra = {}) => ({ id, name, kind, x, y, w: 80, h: 20, enabled: true, password: false, aid: "", ...extra });
const win = (title, elements, exe = "C:\\Windows\\notepad.exe") => ({ hwnd: 1, title, exe, rect: [0, 0, 1000, 800], uac: false, elements });

function rig(screens, o = {}) {
  const acts = [], log = [];
  let i = 0;
  const d = {
    observe: async (w) => (log.push(`observe:${w ?? ""}`), screens[Math.min(i++, screens.length - 1)]),
    act: async (a) => {
      acts.push(a);
      if (o.noSet && a.op === "set") throw new Error("That box can't be filled directly.");
      return "ok";
    },
    begin: async (l) => log.push(`begin:${l}`),
    end: async () => log.push("end"),
    focus: async (n) => (log.push(`focus:${n}`), { title: `${n} window` }),
    find: o.vision ? async (what) => (log.push(`vision:${what}`), { found: true, x: 640, y: 360 }) : undefined,
    confirm: async (q) => (log.push(`confirm:${q}`), !!o.yes),
    sleep: async () => {},
  };
  return { ops: screenOps(d), acts, log };
}

const notepad = win("notes.txt - Notepad", [el(1, "File", "menuitem", 10, 10), el(2, "Save", "button", 500, 700), el(3, "Search", "edit", 300, 50), el(4, "Save", "text", 20, 600)]);

test("a click lands on the control found by name, at its center, and reports what changed", async () => {
  const after = win("Save As", [el(1, "File name", "edit"), el(2, "Save", "button")]);
  const r = rig([notepad, after]);
  const res = await r.ops.click_element({ name: "save" });
  assert.equal(r.acts.length, 1);
  assert.deepEqual([r.acts[0].op, r.acts[0].x, r.acts[0].y], ["click", 540, 710], "the button, not the text label");
  assert.equal(r.acts[0].el.name, "Save");
  assert.ok(res.ok);
  assert.match(res.say, /Clicked Save\. Now in "Save As"/);
  assert.match(res.say, /New: File name/);
  assert.equal(res.spoken, "Clicked Save.");
  assert.ok(r.log.includes("begin:click save"));
});

test("a role picks the right kind; nothing found lists what is there", async () => {
  assert.equal(findEl(notepad, "save", "button").kind, "button");
  assert.equal(findEl(notepad, "search", "box").id, 3);
  assert.equal(findEl(notepad, "nothing here"), null);
  const r = rig([notepad]);
  const res = await r.ops.click_element({ name: "Bluetooth" });
  assert.equal(res.ok, false);
  assert.equal(r.acts.length, 0, "never a guessed click");
  assert.match(res.say, /can't find "Bluetooth"/);
  assert.match(res.say, /button "Save"/);
});

test("vision supplies a point only when no control has the name, and says so", async () => {
  const r = rig([notepad, notepad], { vision: true });
  const res = await r.ops.click_element({ name: "gear icon" });
  assert.ok(r.log.includes("vision:gear icon"));
  assert.deepEqual([r.acts[0].x, r.acts[0].y], [640, 360]);
  assert.match(res.say, /found by vision/);
  const r2 = rig([notepad, notepad], { vision: true });
  await r2.ops.click_element({ name: "Save" });
  assert.ok(!r2.log.some((l) => l.startsWith("vision")), "the tree answered; no picture");
});

test("never: buy, send, delete buttons, password boxes and permission prompts", async () => {
  const shop = win("Cart - Chrome", [el(1, "Place order", "button"), el(2, "Send", "button"), el(3, "Delete", "button"), el(4, "Password", "edit", 1, 1, { password: true })]);
  for (const name of ["Place order", "Send", "Delete"]) {
    const r = rig([shop]);
    const res = await r.ops.click_element({ name });
    assert.equal(res.ok, false, name);
    assert.equal(r.acts.length, 0, name);
  }
  const r = rig([shop]);
  assert.equal((await r.ops.type_text({ text: "hunter2", into: "Password" })).ok, false);
  assert.equal(r.acts.length, 0);
  const uac = { ...win("User Account Control", [el(1, "Yes", "button")], "C:\\Windows\\System32\\consent.exe"), uac: true };
  const r2 = rig([uac]);
  assert.equal((await r2.ops.click_element({ name: "Yes" })).ok, false);
  assert.equal(r2.acts.length, 0);
});

test("typing fills a named box (its value), falls back to click and type, and can press Enter", async () => {
  const r = rig([notepad, notepad]);
  const res = await r.ops.type_text({ text: "holiday", into: "search" });
  assert.deepEqual(r.acts.map((a) => a.op), ["set"]);
  assert.equal(r.acts[0].text, "holiday");
  assert.match(res.say, /Typed it into Search/);
  const r2 = rig([notepad, notepad, notepad], { noSet: true });
  await r2.ops.type_text({ text: "x", into: "search", enter: true });
  assert.deepEqual(r2.acts.map((a) => a.op), ["set", "click", "type", "keys"]);
  assert.equal(r2.acts[3].keys, "enter");
});

test("Enter in a chat app sends, so it asks; no yes = nothing pressed", async () => {
  const discord = win("#general - Discord", [el(1, "Message #general", "edit")], "C:\\Users\\x\\Discord.exe");
  assert.ok(sendsHere(discord));
  assert.ok(!sendsHere(notepad));
  const r = rig([discord, discord]);
  const res = await r.ops.press_keys({ keys: "enter" });
  assert.equal(res.ok, false);
  assert.equal(r.acts.length, 0);
  assert.ok(r.log.some((l) => l.startsWith("confirm:")));
  const r2 = rig([discord, discord], { yes: true });
  assert.ok((await r2.ops.press_keys({ keys: "enter" })).ok);
  assert.equal(r2.acts[0].keys, "enter");
  const r3 = rig([notepad, notepad]);
  assert.ok((await r3.ops.press_keys({ keys: "control s" })).ok);
  assert.equal(r3.acts[0].keys, "ctrl+s");
  assert.equal((await rig([notepad]).ops.press_keys({ keys: "shift+delete" })).ok, false, "delete keys never");
});

test("keys, scrolling, focus, the element list and the change line", async () => {
  assert.equal(keysOf("Ctrl+S"), "ctrl+s");
  assert.equal(keysOf("f2"), "f2");
  assert.equal(keysOf("alt tab"), "alt+tab");
  assert.equal(keysOf("make me a sandwich"), null);
  const r = rig([notepad, notepad]);
  await r.ops.scroll_screen({ direction: "up", amount: 3 });
  assert.equal(r.acts[0].lines, 3);
  assert.match((await r.ops.focus_window({ name: "Downloads" })).say, /Downloads window/);
  const list = await r.ops.screen_elements({ window: "Downloads" });
  assert.ok(list.more, "the model reads it first");
  assert.ok(r.log.includes("observe:Downloads"));
  assert.match(elementsText(notepad), /^Window "notes.txt - Notepad" \(notepad\)\. Controls: menuitem "File"; button "Save"/);
  assert.equal(diffObs(notepad, notepad), "No visible change yet.");
});

test("one Hands run for several steps; closing ends it", async () => {
  const r = rig([notepad]);
  await r.ops.click_element({ name: "Save" });
  await r.ops.press_keys({ keys: "ctrl+s" });
  assert.equal(r.log.filter((l) => l.startsWith("begin")).length, 1);
  await r.ops.close();
  assert.ok(r.log.includes("end"));
});

test("the screen abilities are real, in the fixed list, and replace the old type_text and press_keys", () => {
  const all = allAbilities();
  const names = stableAbilities(all).map((a) => a.name);
  for (const n of ["screen_elements", "click_element", "type_text", "press_keys"]) assert.ok(names.includes(n), n);
  assert.equal(all.filter((a) => a.name === "type_text").length, 1);
  assert.equal(all.find((a) => a.name === "type_text").risk, "undoable");
  assert.ok(all.some((a) => a.name === "scroll_screen") && all.some((a) => a.name === "focus_window"));
});

test("a screen step's short line ends the request; a control list never does", async () => {
  const all = allAbilities();
  const call = (name, args = {}) => ({ function: { name, arguments: args } });
  const go = async (script, ext) => {
    let n = 0;
    const model = async () => ({ content: script[Math.min(n, script.length - 1)].content ?? "", toolCalls: script[Math.min(n++, script.length - 1)].calls ?? [] });
    const ctx = { abilities: stableAbilities(all), all, system: "s", quickDone: true, sir: "", confirm: async () => false, run: { step: async () => ({ ok: true, say: "" }), phrase: async () => ({ ok: true, say: "" }), call: async () => [], now: () => 0, ext } };
    const ev = [];
    for await (const e of runBrain("click save", ctx, model)) ev.push(e);
    return { last: ev[ev.length - 1], calls: n };
  };
  const a = await go([{ calls: [call("click_element", { name: "Save" })] }, { content: "x" }], { click_element: async () => ({ ok: true, say: "Clicked Save. New: File name.", spoken: "Clicked Save." }) });
  assert.equal(a.last.text, "Clicked Save.");
  assert.equal(a.calls, 1);
  const b = await go([{ calls: [call("screen_elements", {})] }, { content: "There's a Save button." }], { screen_elements: async () => ({ ok: true, say: "Window ...", more: true }) });
  assert.equal(b.last.text, "There's a Save button.");
  assert.equal(b.calls, 2);
});
