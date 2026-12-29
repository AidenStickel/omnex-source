// Argus brain part 2, Task 4: websites with the owner's accounts, through the Chrome bridge (mocked).
// Run: node --test tests/ui/brainWeb.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarAdd, calendarDay, dayOf, fullUrl, gmailCompose, gmailInbox, pageSummary, webOps, whenOf } from "../../src/lib/argus/brain/web.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { riskOf } from "../../src/lib/argus/brain/abilities.ts";

const NOW = new Date(2026, 11, 28, 20, 0); // Monday 28 December 2026, 8 PM

function rig(o = {}) {
  const calls = [], asked = [];
  const d = {
    web: async (op, args) => {
      calls.push([op, args]);
      if (op === "read") return { title: "Inbox (3) - Gmail", url: "https://mail.google.com/mail/u/0/#inbox", text: "Dad - Dinner Sunday? ... Steam - Your receipt", elements: [{ label: "Compose" }, { label: "Search mail" }, { label: "" }] };
      if (op === "act" && o.risky && !args.confirmed) return { needsYes: true, label: o.risky };
      return { ok: true, msg: `did ${args.op ?? op}` };
    },
    confirm: async (q) => (asked.push(q), !!o.yes),
    steam: async (what, name) => calls.push(["steam", { what, name }]),
    sleep: async () => {},
    now: () => NOW,
  };
  return { ops: webOps(d), calls, asked };
}

test("links for Gmail, a ready draft, Google Calendar days and filled-in events", () => {
  assert.equal(gmailInbox(), "https://mail.google.com/mail/u/0/#inbox");
  assert.equal(gmailInbox("from:dad"), "https://mail.google.com/mail/u/0/#search/from%3Adad");
  assert.equal(gmailCompose("Dad", "Hi there", "See you & bye"), "https://mail.google.com/mail/?view=cm&fs=1&to=Dad&su=Hi%20there&body=See%20you%20%26%20bye");
  assert.equal(calendarDay(new Date(2026, 11, 30)), "https://calendar.google.com/calendar/r/day/2026/12/30");
  assert.equal(calendarAdd("Dentist", new Date(2026, 11, 30, 15, 0), 30), "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Dentist&dates=20261230T150000/20261230T153000");
  assert.equal(fullUrl("reddit.com"), "https://reddit.com");
  assert.equal(fullUrl("https://x.test/a"), "https://x.test/a");
});

test("days and times in plain words", () => {
  assert.equal(dayOf("tomorrow", NOW).getDate(), 29);
  assert.equal(dayOf("friday", NOW).getDate(), 1, "the coming Friday is 1 January");
  assert.equal(dayOf("monday", NOW).getDate(), 4, "today's weekday means next week");
  assert.equal(dayOf("2026-12-31", NOW).getDate(), 31);
  assert.equal(dayOf("someday", NOW), null);
  const t = whenOf("tomorrow at 3pm", NOW);
  assert.deepEqual([t.getDate(), t.getHours(), t.getMinutes()], [29, 15, 0]);
  const u = whenOf("friday 9:30", NOW);
  assert.deepEqual([u.getMonth(), u.getDate(), u.getHours(), u.getMinutes()], [0, 1, 9, 30]);
  assert.equal(whenOf("2026-12-30T08:15", NOW).getHours(), 8);
  assert.equal(whenOf("whenever", NOW), null);
});

test("reading the inbox opens Gmail in the owner's Chrome and returns the page for the brain", async () => {
  const r = rig();
  const res = await r.ops.gmail_check({});
  assert.deepEqual(r.calls[0], ["open", { url: "https://mail.google.com/mail/u/0/#inbox" }]);
  assert.equal(r.calls[1][0], "read");
  assert.ok(res.ok && res.more, "the model summarizes it");
  assert.match(res.say, /Dad - Dinner Sunday/);
  assert.match(res.say, /Compose; Search mail\./);
});

test("a draft is prepared, never sent; sending stops and asks (review focus 2)", async () => {
  const r = rig();
  const d = await r.ops.gmail_draft({ to: "Dad", subject: "Sunday", body: "Yes!" });
  assert.match(d.say, /ready in Chrome, not sent/);
  assert.equal(r.calls.filter(([op]) => op === "act").length, 0);
  // The page's own Send asks first: no yes, nothing clicked.
  const r2 = rig({ risky: "Send" });
  const no = await r2.ops.browser_click({ target: "Send" });
  assert.equal(no.ok, false);
  assert.match(r2.asked[0], /press “Send”/);
  assert.equal(r2.calls.filter(([, a]) => a.confirmed === true).length, 0);
  const r3 = rig({ risky: "Send", yes: true });
  assert.ok((await r3.ops.browser_click({ target: "Send" })).ok);
  assert.equal(r3.calls.at(-1)[1].confirmed, true);
});

test("the send abilities ask through the brain's own yes; drafts and reads don't", () => {
  const all = allAbilities();
  const risk = (n) => riskOf(all.find((a) => a.name === n), {});
  for (const n of ["gmail_send", "discord_send"]) assert.equal(risk(n), "ask", n);
  for (const n of ["gmail_check", "gmail_draft", "discord_read", "discord_draft", "google_calendar_day", "browser_read"]) assert.notEqual(risk(n), "ask", n);
});

test("calendar events are filled in and saved; Discord drafts stay in the box; Steam pages open", async () => {
  const r = rig();
  const c = await r.ops.google_calendar_add({ title: "Dentist", when: "tomorrow 3pm", minutes: 30 });
  assert.ok(c.ok);
  assert.match(r.calls[0][1].url, /dates=20261229T150000\/20261229T153000/);
  assert.deepEqual(r.calls.at(-1), ["act", { op: "click", target: "Save", confirmed: true }]);
  assert.equal((await r.ops.google_calendar_add({ title: "x", when: "someday" })).ok, false);
  const dd = await r.ops.discord_draft({ text: "gg" });
  assert.match(dd.say, /not sent/);
  assert.equal(r.calls.at(-1)[1].op, "type");
  await r.ops.steam_open({ what: "friends" });
  assert.deepEqual(r.calls.at(-1), ["steam", { what: "friends", name: "" }]);
});

test("a page summary is short and lists what can be clicked", () => {
  const long = { title: "T", url: "https://x.test", text: "word ".repeat(400), elements: Array.from({ length: 40 }, (_, i) => ({ label: `B${i}` })) };
  const s = pageSummary(long);
  assert.ok(s.length < 1300, `${s.length}`);
  assert.match(s, /B19\.$/);
});
