// Companion Part 1b in a fake page: the Companion page's Commands panel and What's new button stay in step with
// the settings, and the command handlers run with fake Omnex parts (settings, memory, timers).
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

function fakeSettings(init = {}) {
  const store = { ...init };
  return {
    store,
    answers: {
      settings_get_all: () => ({ ...store }),
      settings_set: ({ key, value }) => void (store[key] = value),
      companion_show: null,
      memory_save: ({ content }) => ({ id: "m1", projectId: null, kind: "fact", content, access: "all", source: "companion", createdAt: 1, updatedAt: 1 }),
      memory_delete: null,
      memory_list: [{ id: "m0", projectId: null, kind: "fact", content: "Likes green tea.", access: "all", source: "companion", createdAt: 1, updatedAt: 5 }],
    },
  };
}

test("Companion page: Commands panel, mode status and the What's new button", async () => {
  const f = fakeSettings({ "companion.on": "1", "companion.mode": "party" });
  // Pill Tabs: What's new and Test it are Advanced-mode buttons on the hub's title row.
  document.documentElement.dataset.mode = "advanced";
  const { CompanionPage } = await load("src/pages/CompanionPage.tsx");
  const s = await render(h(CompanionPage), f.answers);
  await settle(20);
  // Redesign P2: the full Commands panel opens from a card's "All settings" drawer.
  await s.click(s.host.querySelector('button[aria-label="All Modes and updates settings"]'));
  await settle();
  const t = s.text();
  assert.match(t, /Modes and updates/);
  assert.match(t, /Keep listening after it answers/);
  assert.match(t, /Party mode is on/);
  assert.match(t, /After an Omnex update/);
  assert.ok(s.button("What's new"));
  delete document.documentElement.dataset.mode;
  await s.click("End party mode");
  assert.equal(f.store["companion.mode"], "");
  const sel = s.host.querySelector('select[aria-label="After an Omnex update"]');
  await React.act(async () => {
    sel.value = "auto";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settle();
  assert.equal(f.store["companion.whatsNew"], "auto");
  await s.unmount();
});

test("handlers with fakes: modes and personality save settings, memory, reminders, games", async () => {
  const f = fakeSettings({ "companion.on": "1", "companion.liveliness": "0.5" });
  const s = await render(h("div"), f.answers);
  const { run1b } = await load("src/lib/companion/ops1b.ts");
  const { live } = await load("src/lib/companion/live.ts");
  const started = [];
  const ctx = { timers: { start: (secs, label, text) => (started.push({ secs, label, text }), "Okay, I'll remind you in 3 hours."), status: () => "There are no timers running.", cancel: () => 0 } };

  let r = await run1b("mode", "focus", ctx);
  assert.equal(r.say, "Focus mode. Shh.");
  assert.equal(f.store["companion.mode"], "focus");
  assert.equal(live.mode, "focus");
  r = await run1b("calmer", "", ctx);
  assert.equal(f.store["companion.personality"], "calm");
  assert.equal(f.store["companion.liveliness"], "0.25");
  f.store["companion.confirm"] = "sentence";
  r = await run1b("talkless", "", ctx);
  assert.equal(r.say, "Okay, short answers from now on.");
  f.store["companion.confirm"] = "animation";
  r = await run1b("goodjob", "", ctx);
  assert.equal(r.say, "");
  assert.equal(r.quiet, true);

  r = await run1b("remember", "i like green tea", ctx);
  assert.match(r.say, /remember that/);
  assert.equal(s.sent("memory_save")[0].args.content, "I like green tea.");
  assert.equal(live.lastMemory.id, "m1");
  r = await run1b("forgetmem", "", ctx);
  assert.equal(r.say, "Forgotten.");
  assert.equal(s.sent("memory_delete").length, 1);
  r = await run1b("recall", "", ctx);
  assert.match(r.say, /Likes green tea/);

  r = await run1b("remindat", "5 pm|stretch", ctx);
  assert.equal(started.length, 1);
  assert.equal(started[0].text, "stretch");
  assert.ok(started[0].secs > 0 && started[0].secs <= 86400);
  assert.match(r.say, /at 5 pm\.$/);

  live.game = { kind: "guess", secret: 40, tries: 0 };
  r = await run1b("guess", "20", ctx);
  assert.equal(r.say, "Higher!");
  assert.equal(live.game.tries, 1);
  live.game = null;
  r = await run1b("rps", "rock", ctx);
  assert.match(r.say, /Again\?$/);
  r = await run1b("feel", "", ctx);
  assert.ok(r.say.length > 3);
  r = await run1b("joke", "", ctx);
  assert.ok(r.say.length > 10);
  await s.unmount();
});
