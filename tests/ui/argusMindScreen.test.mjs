// The Argus mind card drawn in a fake page (fake Omnex parts): the Memory tab lists a day's turns, deletes one and a
// whole day (after the question), searches with a time window; Settings saves `argus.selfImprove`; the Inbox tab
// saves an email setup with the password going to Rust only (never a setting) and a draft that sends only on Send;
// the Work tab runs a fix step only on its Approve button, with approved = true. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const AT = new Date(2026, 11, 26, 9, 30).getTime();
const turns = [
  { id: 1, at: AT, day: "2026-12-26", role: "you", source: "voice", text: "My GPU runs hot" },
  { id: 2, at: AT + 2000, day: "2026-12-26", role: "argus", source: "voice", text: "I'll keep an eye on it" },
];

function fake() {
  const store = {};
  return {
    store,
    answers: {
      settings_get_all: () => ({ ...store }),
      settings_set: ({ key, value }) => void (store[key] = value),
      argus_mem_days: () => [{ day: "2026-12-26", count: 2 }],
      argus_mem_list: () => turns,
      argus_mem_search: () => [turns[0]],
      argus_mem_delete: ({ ids }) => ids.length,
      argus_mem_delete_day: () => 2,
      argus_mem_clear: () => 2,
      argus_mail_status: () => ({ configured: false, hasPassword: false, user: "", imapHost: "", imapPort: 993, smtpHost: "", smtpPort: 465 }),
      argus_mail_save: () => ({}),
      argus_mail_send: () => null,
      argus_pc_fix_run: () => "ok",
    },
  };
}

const setInput = async (el, v) => {
  const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
  await React.act(async () => void el.dispatchEvent(new window.Event("input", { bubbles: true })));
};

test("memory tab: a day's turns, delete one, delete the day after asking, search", async () => {
  const f = fake();
  const { MindFull } = await load("src/components/argus/mind/MindCard.tsx");
  const s = await render(h(MindFull), f.answers);
  await settleUntil(() => s.text().includes("My GPU runs hot"));
  assert.match(s.text(), /2 turns over 1 days/);
  assert.match(s.text(), /You · voice/);
  await s.click(s.host.querySelector('button[aria-label="Delete this"]'));
  assert.deepEqual(s.sent("argus_mem_delete")[0].args, { ids: [1] });
  window.confirm = () => false;
  await s.click("Delete this day");
  assert.equal(s.sent("argus_mem_delete_day").length, 0, "no yes, no delete");
  window.confirm = () => true;
  await s.click("Delete this day");
  await settle(10);
  assert.equal(s.sent("argus_mem_delete_day")[0].args.day, "2026-12-26");
  await setInput(s.host.querySelector('input[aria-label="Search memory"]'), "the GPU yesterday");
  await settleUntil(() => s.sent("argus_mem_search").length > 0);
  const q = s.sent("argus_mem_search").at(-1).args;
  assert.equal(q.query, "gpu");
  assert.ok(q.since > 0 && q.until > q.since, "time window from the words");
  await s.unmount();
});

test("settings: self-improvement mode is saved as argus.selfImprove", async () => {
  const f = fake();
  const { MindFull } = await load("src/components/argus/mind/MindCard.tsx");
  const s = await render(h(MindFull), f.answers);
  await s.click("Settings");
  await settleUntil(() => !!s.host.querySelector('select[aria-label="Self-improvement"]'));
  const sel = s.host.querySelector('select[aria-label="Self-improvement"]');
  assert.equal(sel.value, "overnight", "default: overnight, big changes wait");
  await React.act(async () => {
    sel.value = "auto";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await settleUntil(() => f.store["argus.selfImprove"] === "auto");
  assert.equal(f.store["argus.selfImprove"], "auto");
  await s.unmount();
});

test("inbox: the app password goes to Rust only; a draft sends only on Send", async () => {
  const f = fake();
  const { MindFull } = await load("src/components/argus/mind/MindCard.tsx");
  const { mind } = await load("src/lib/argus/mind/state.ts");
  const s = await render(h(MindFull), f.answers);
  await s.click("Inbox");
  await settleUntil(() => !!s.host.querySelector('input[aria-label="Email address"]'));
  await setInput(s.host.querySelector('input[aria-label="Email address"]'), "me@gmail.com");
  await setInput(s.host.querySelector('input[aria-label="IMAP server"]'), "imap.gmail.com");
  await setInput(s.host.querySelector('input[aria-label="SMTP server"]'), "smtp.gmail.com");
  await setInput(s.host.querySelector('input[aria-label="App password"]'), "abcd efgh ijkl mnop");
  assert.match(s.text(), /app password in your Google Account/);
  await s.click("Save");
  await settle(10);
  const saved = s.sent("argus_mail_save")[0].args;
  assert.equal(saved.user, "me@gmail.com");
  assert.equal(saved.password, "abcd efgh ijkl mnop");
  assert.ok(!Object.values(f.store).some((v) => String(v).includes("abcd")), "the password is never a setting");
  mind.draft = { kind: "mail", to: "sam@x.com", toName: "Sam", subject: "Re: Friday", body: "Friday works.", inReplyTo: "<m1@x>" };
  await React.act(async () => void window.dispatchEvent(new CustomEvent("omnex:argus-mind-state")));
  await settleUntil(() => s.text().includes("Reply to Sam"));
  assert.equal(s.sent("argus_mail_send").length, 0, "nothing sent before the OK");
  await s.click("Send");
  await settleUntil(() => s.sent("argus_mail_send").length > 0);
  assert.deepEqual(s.sent("argus_mail_send")[0].args, { to: "sam@x.com", subject: "Re: Friday", body: "Friday works.", inReplyTo: "<m1@x>", approved: true });
  await s.unmount();
});

test("work: a fix step runs only on Approve, with approved = true", async () => {
  const f = fake();
  const { MindFull } = await load("src/components/argus/mind/MindCard.tsx");
  const { mind } = await load("src/lib/argus/mind/state.ts");
  mind.fix = { summary: "The audio service keeps stopping.", steps: [{ describe: "Restart the audio service", command: "Restart-Service Audiosrv", risky: true }], problem: "sound", done: [] };
  const s = await render(h(MindFull), f.answers);
  await s.click("Research and build");
  await settleUntil(() => s.text().includes("The audio service keeps stopping."));
  assert.match(s.text(), /Restart the audio service · changes the system/);
  assert.equal(s.sent("argus_pc_fix_run").length, 0);
  await s.click("Approve and run");
  await settleUntil(() => s.sent("argus_pc_fix_run").length > 0);
  assert.deepEqual(s.sent("argus_pc_fix_run")[0].args, { command: "Restart-Service Audiosrv", approved: true });
  await settleUntil(() => s.text().includes("Done"));
  mind.fix = null;
  await s.unmount();
});
