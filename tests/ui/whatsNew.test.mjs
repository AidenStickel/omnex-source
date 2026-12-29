// Fast Brain step 1, Task 0: "what's new" is a quick briefing (time, weather, reminders, while away, Omnex changes,
// messages and alerts), at most about 20 s, never stuck on a slow source. Run: node --test tests/ui/whatsNew.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { composeNews, gatherNews, MAX_WORDS, messagesItem, NOTHING, OPENER, omnexChanges, remindersItem, whatsNew } from "../../src/lib/voice/v3/whatsNew.ts";

const item = (id, say) => ({ id, say, lines: [say] });

test("sources come back in briefing order; slow and failing ones are left out", async () => {
  const items = await gatherNews(
    {
      messages: () => item("messages", "You have 2 unread messages."),
      time: () => item("time", "It's 7:40 PM."),
      weather: () => new Promise((r) => setTimeout(() => r(item("weather", "Late.")), 200)),
      away: () => Promise.reject(new Error("down")),
      omnex: () => null,
    },
    50,
  );
  assert.deepEqual(items.map((i) => i.id), ["time", "messages"]);
});

test("the briefing: opener, items in order, and “nothing else” when only the time spoke", () => {
  const only = composeNews([item("time", "It's 7:40 PM.")]);
  assert.equal(only.say, `${OPENER} It's 7:40 PM. ${NOTHING}`);
  const full = composeNews([item("time", "It's 7:40 PM."), item("reminders", "One timer: 4 minutes left.")]);
  assert.equal(full.say, `${OPENER} It's 7:40 PM. One timer: 4 minutes left.`);
  assert.deepEqual(full.items.map((i) => i.id), ["time", "reminders"]);
});

test("at most about 20 seconds: items that don't fit are skipped", () => {
  const long = Array.from({ length: 40 }, () => "word").join(" ");
  const r = composeNews([item("time", "It's noon."), item("away", long), item("omnex", long), item("messages", "One message.")]);
  assert.ok(r.say.split(/\s+/).length <= MAX_WORDS, r.say);
  assert.deepEqual(r.items.map((i) => i.id), ["time", "away", "messages"]);
});

test("whatsNew joins it all into one spoken line", async () => {
  const s = await whatsNew({ sources: { time: () => item("time", "It's noon."), omnex: () => item("omnex", "Omnex 5.13, Companion.") }, limitMs: 50 });
  assert.equal(s, `${OPENER} It's noon. Omnex 5.13, Companion.`);
});

test("Omnex changes since the last time it was asked", () => {
  const notes = [
    { version: "5.13.0", date: "2026-12-26", title: "Companion", highlights: ["A desktop companion.", "Pick a character."] },
    { version: "5.12.0", date: "2026-12-05", title: "Massive Hotfix Update", highlights: ["317 fixes."] },
  ];
  assert.equal(omnexChanges(notes, "2026-12-26"), null);
  assert.equal(omnexChanges(notes, "2026-12-10").say, "Omnex 5.13.0, Companion.");
  assert.equal(omnexChanges(notes, "2026-12-01").say, "Omnex 5.13.0, Companion and 1 earlier update.");
  assert.equal(omnexChanges(notes, "").lines[0], "Omnex 5.13.0: Companion");
});

test("messages and alerts; reminders; nothing to say gives null", () => {
  assert.equal(messagesItem({ unread: [], approvals: [], reports: [], downloads: [] }), null);
  const m = messagesItem({ unread: ["Build finished", "x"], approvals: ["Install 5.14"], reports: ["Fixed the chat order"], downloads: ["qwen3:4b"] });
  assert.equal(m.say, "You have 2 unread messages, the latest: Build finished. 1 approval is waiting for you. The worker sent 1 report. qwen3:4b finished downloading.");
  assert.equal(m.lines.length, 4);
  assert.equal(remindersItem("No timers running."), null);
  assert.equal(remindersItem("One timer: 4 minutes left.").say, "One timer: 4 minutes left.");
});

test("the briefing's own HUD panel is “while you were away” (the rest have richer panels)", async () => {
  const { newsPanels } = await import("../../src/lib/voice/v3/newsPanels.ts");
  const p = newsPanels([item("time", "noon"), item("away", "a download finished"), item("messages", "2 unread")]);
  assert.deepEqual(p.map((x) => [x.id, x.title]), [["news-away", "While you were away"]]);
});

// Owner, 2026-12-28: the panel and the briefing showed "Omnex 5.13.0 / Companion"; the newest Updates Guide entries
// come first now.
test("what's new in Omnex: the Updates Guide's newest entries first, then releases, by date", async () => {
  const { readFileSync } = await import("node:fs");
  const { newestNotes, noteName } = await import("../../src/lib/newsNotes.ts");
  const { CHANGELOG } = await import("../../src/lib/changelog.ts");
  const { omnexPanel, omnexHighlight } = await import("../../src/lib/argus/talk/morePanels.ts");
  const guide = JSON.parse(readFileSync(new URL("../../docs/updates-guide/updates.json", import.meta.url), "utf8")).updates;
  const notes = newestNotes(CHANGELOG, guide);
  assert.equal(notes[0].title, guide[0].title, "the newest guide entry leads");
  assert.ok(notes[0].date >= CHANGELOG[0].date);
  for (let i = 1; i < notes.length; i++) assert.ok(notes[i - 1].date >= notes[i].date, "newest first");
  assert.equal(omnexPanel(notes).big, guide[0].title);
  assert.equal(omnexHighlight(notes), `New in Omnex: ${guide[0].title}.`);
  assert.equal(omnexChanges(notes, "").lines[0], guide[0].title);
  assert.equal(noteName({ version: "5.12.0", title: "x" }), "Omnex 5.12.0");
  const same = newestNotes([{ version: "9.0.0", date: "2027-01-02", title: "R", highlights: [] }], [{ date: "2027-01-02", title: "G1" }, { date: "2027-01-02", title: "G2" }]);
  assert.deepEqual(same.map((n) => n.title), ["G1", "G2", "R"], "on the same day the guide's order, then the release");
});
