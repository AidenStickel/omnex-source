// "Argus: awareness" card on the real screen (no Rust): the item switches saved as settings, the day log's days with
// Show and Delete, its pause switch as this PC's own key, and "Delete everything" asking first. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;

const DAYS = [{ name: "2026-12-27", secs: 7200 }, { name: "2026-12-22", secs: 18600 }];
const SUM = { from: "2026-12-22", to: "2026-12-22", totalSecs: 18600, projects: [{ name: "Omnex", secs: 9000 }], apps: [{ name: "Visual Studio Code", secs: 9600 }], games: [{ name: "Valorant", secs: 3900 }], days: [] };

test("awareness card: switches, the day log's days, delete asks first", async () => {
  const store = {};
  let asked = "";
  let answer = false;
  window.confirm = async (m) => ((asked = m), answer);
  const { AwareFull } = await load("src/components/argus/AwareCard.tsx");
  const s = await render(h(AwareFull), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    argus_daylog_days: DAYS,
    argus_daylog_status: { on: true, days: 2, bytes: 40960, now: "Visual Studio Code · Omnex" },
    argus_daylog_summary: SUM,
    argus_daylog_delete_day: 3,
    argus_daylog_clear: 9,
    argus_aware_forget_devices: null,
  });
  await settleUntil(() => /2026-12-22/.test(s.text()));
  assert.match(s.text(), /Logging now: Visual Studio Code · Omnex\./);
  assert.match(s.text(), /never synced/);
  assert.match(s.text(), /2026-12-22 · 5 hours 10 minutes/);
  const box = [...s.host.querySelectorAll("label")].find((l) => l.textContent.trim() === "Important email and messages").querySelector("input");
  await React.act(async () => box.click());
  await settleUntil(() => store["argus.aware.mail"] !== undefined);
  assert.equal(store["argus.aware.mail"], "0");
  await s.click(s.buttons().filter((b) => b.textContent === "Show")[1]);
  await settleUntil(() => /Projects:/.test(s.text()));
  assert.match(s.text(), /Projects: Omnex \(2 hours 30 minutes\)/);
  assert.match(s.text(), /Games: Valorant \(1 hour 5 minutes\)/);
  await s.click(s.buttons().filter((b) => b.textContent === "Delete")[0]);
  await settleUntil(() => s.sent("argus_daylog_delete_day").length > 0);
  assert.deepEqual(s.sent("argus_daylog_delete_day")[0].args, { day: "2026-12-27" });
  await s.click("Delete everything");
  await settleUntil(() => asked !== "");
  assert.match(asked, /Delete your whole day log\?/);
  assert.equal(s.sent("argus_daylog_clear").length, 0, "a No deletes nothing");
  const log = s.buttons().find((b) => b.getAttribute("aria-label") === "Day log");
  await s.click(log);
  await settleUntil(() => store["device.argus.daylog"] !== undefined);
  assert.equal(store["device.argus.daylog"], "0", "paused on this PC");
  await s.unmount();
});
