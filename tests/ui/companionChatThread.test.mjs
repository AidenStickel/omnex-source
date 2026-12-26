// Companion Part 1d: one thread for everything said or typed to the companion. Spoken requests (voice control's
// chat steps), the desktop companion's box, the global-shortcut box and the Companion page's line all land in the
// companion chat, in order, even before its tab is showing. (Voice control's hand-over: companionChatScreen.test.mjs.)
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { ThreadHub } from "../../src/lib/companion/chat/hub.ts";

function fakeView() {
  const got = [];
  return { got, view: { voice: (op) => got.push(["voice", op.op, op.text ?? op.key ?? ""]), typed: (text, source) => got.push(["typed", source, text]) } };
}

test("voice, typed, desktop and home requests reach the same view", () => {
  let loads = 0;
  const hub = new ThreadHub(() => loads++, () => 5);
  const v = fakeView();
  hub.attach(v.view);
  hub.voice({ op: "send", text: "what's the weather" });
  hub.typed("open chrome", "desktop");
  hub.typed("  summarize my notes ", "home");
  hub.typed("hi", "shortcut");
  hub.voice({ op: "model", key: "lmstudio::qwen" });
  assert.deepEqual(v.got, [
    ["voice", "send", "what's the weather"],
    ["typed", "desktop", "open chrome"],
    ["typed", "home", "summarize my notes"],
    ["typed", "shortcut", "hi"],
    ["voice", "model", "lmstudio::qwen"],
  ]);
  assert.equal(loads, 0);
  assert.deepEqual(hub.log.map((l) => l.source), ["shortcut", "home", "desktop", "voice"]);
  hub.typed("   ", "desktop");
  assert.equal(v.got.length, 5, "empty text is ignored");
});

test("before the page is drawn: requests wait, the page is asked to load, then they arrive in order", () => {
  let loads = 0;
  const hub = new ThreadHub(() => loads++);
  hub.voice({ op: "send", text: "first" });
  hub.typed("second", "desktop");
  assert.equal(loads, 2);
  assert.equal(hub.attached, false);
  const v = fakeView();
  hub.attach(v.view);
  assert.deepEqual(v.got, [["voice", "send", "first"], ["typed", "desktop", "second"]]);
  hub.detach(v.view);
  hub.typed("third", "home");
  const w = fakeView();
  hub.attach(w.view);
  assert.deepEqual(w.got, [["typed", "home", "third"]]);
  assert.equal(v.got.length, 2, "a detached view gets nothing more");
});

test("questions voice control asks with no page drawn get an answer at once (no waiting)", () => {
  const hub = new ThreadHub(() => {});
  let status = null;
  let last = null;
  let conv = null;
  hub.voice({ op: "status", reply: (s) => (status = s) });
  hub.voice({ op: "last", reply: (t) => (last = t) });
  hub.voice({ op: "conv", reply: (c) => (conv = c) });
  hub.voice({ op: "stop" });
  assert.deepEqual(status, { busy: false, lastId: null, lastText: "" });
  assert.equal(last, "");
  assert.deepEqual(conv, { id: null, title: "" });
  const v = fakeView();
  hub.attach(v.view);
  assert.deepEqual(v.got, [], "nothing was queued for them");
});
