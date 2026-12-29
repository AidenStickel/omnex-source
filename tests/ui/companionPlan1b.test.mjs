// Companion Part 1b, the simple commands' plans: what each says (short and full sentence), which settings change
// so the Companion page stays in step, what the window does; plus follow-up listening and the new settings.
// Run: node --test tests/ui
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { aiStyle, bubbleMax, plan1b } from "../../src/lib/companion/plan1b.ts";
import { COMPANION_DEFAULTS, decodeCompanion, encodeCompanion } from "../../src/lib/companion/settings.ts";
import { followMs, live, resetLive } from "../../src/lib/companion/live.ts";
import fs from "node:fs";

const S = { ...COMPANION_DEFAULTS, on: true };
beforeEach(resetLive);

test("modes and personality change the page's settings", () => {
  assert.deepEqual(plan1b("mode", "focus", S).set, { mode: "focus" });
  assert.deepEqual(plan1b("mode", "off", { ...S, mode: "night" }).set, { mode: "" });
  assert.deepEqual(plan1b("mode", "focus", { ...S, mode: "focus" }).set, {}, "already on");
  assert.deepEqual(plan1b("mode", "party", S).tell, [{ op: "mode", arg: "party" }]);
  assert.deepEqual(plan1b("calmer", "", S).set, { personality: "calm", liveliness: 0.25 });
  assert.deepEqual(plan1b("playful", "", { ...S, liveliness: 0.9 }).set, { personality: "playful", liveliness: 1 });
  assert.deepEqual(plan1b("talkless", "", S).set, { replyLen: "short" });
  assert.deepEqual(plan1b("talkmore", "", S).set, { replyLen: "long" });
  assert.deepEqual(plan1b("talkless", "", { ...S, replyLen: "short" }).set, {});
  assert.deepEqual(plan1b("brain", "faster", S).set, { brain: "faster" });
  assert.deepEqual(plan1b("brain", "smarter", S).set, { brain: "smarter" });
});

test("renaming sets its name (also its wake word)", () => {
  const p = plan1b("rename", "pip", S);
  assert.deepEqual(p.set, { name: "Pip" });
  assert.match(p.long, /Hey Pip/);
  assert.deepEqual(plan1b("rename", "!!", S).set, {});
});

test("short word and full sentence for the confirm style; window orders", () => {
  const p = plan1b("goodjob", "", S);
  assert.equal(p.short, "Yay!");
  assert.match(p.long, /more often/);
  assert.deepEqual(p.tell, [{ op: "goodjob" }]);
  assert.deepEqual(plan1b("sayhi", "", S).tell, [{ op: "come" }, { op: "wave" }]);
  assert.deepEqual(plan1b("highfive", "", S).tell, [{ op: "highfive" }]);
  assert.equal(plan1b("joke", "", S), null, "ops1b runs the rest");
});

test("new settings decode with safe defaults and round-trip", () => {
  const d = decodeCompanion({});
  assert.deepEqual([d.mode, d.name, d.userName, d.replyLen, d.whatsNew, d.songs], ["", "", "", "normal", "ask", ""]);
  const r = decodeCompanion({ "companion.whatsNew": "auto", "companion.replyLen": "long", "companion.name": "Pip", "companion.followUpSecs": "45" });
  assert.deepEqual([r.whatsNew, r.replyLen, r.name, r.followUpSecs], ["auto", "long", "Pip", 30]);
  assert.equal(decodeCompanion({ "companion.whatsNew": "sometimes" }).whatsNew, "ask");
  assert.equal(encodeCompanion("focus"), "focus");
});

test("follow-up listening: the page's seconds, longer while it waits, the Voice page's when off", () => {
  assert.equal(followMs({ on: false, followUpSecs: 10 }), null);
  assert.equal(followMs({ on: true, followUpSecs: 0 }), null, "0: the Voice page's own window applies");
  assert.equal(followMs({ on: true, followUpSecs: 15 }), 15000);
  live.game = { kind: "rps" };
  assert.equal(followMs({ on: true, followUpSecs: 0 }), 20000);
  live.game = null;
  live.chat = true;
  assert.equal(followMs({ on: true, followUpSecs: 5 }), 120000);
  live.chat = false;
  live.offerUntil = Date.now() + 1000;
  assert.equal(followMs({ on: true, followUpSecs: 0 }), 20000);
});

test("the controller uses the companion's follow-up window", () => {
  const src = fs.readFileSync(new URL("../../src/lib/voice/controller.ts", import.meta.url), "utf8");
  assert.match(src, /followOverride \?\? \(this\.prefs\.followUp \? this\.limits\.followUp : 0\)/);
  const bridge = fs.readFileSync(new URL("../../src/lib/companion/mainBridge.ts", import.meta.url), "utf8");
  assert.match(bridge, /followOverride = followMs\(s\)/);
});

test("its own AI answers follow the personality and the answer length", () => {
  assert.match(aiStyle({ personality: "calm", customText: "", replyLen: "short" }), /calm.*one short sentence/);
  assert.match(aiStyle({ personality: "custom", customText: "A pirate", replyLen: "long" }), /A pirate.*five sentences/);
  assert.equal(bubbleMax("short"), 120);
});
