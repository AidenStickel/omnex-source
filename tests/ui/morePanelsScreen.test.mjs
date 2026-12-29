// More HUD panels: each has an on/off on the Argus talk card (all on by default), saved as one list.
// Run: node --test tests/ui/morePanelsScreen.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

after(close);

test("seven panel switches, all on; turning PC details off saves it", async () => {
  const { MorePanelsRows } = await load("src/components/argus/MorePanelsRows.tsx");
  const s = await render(React.createElement(MorePanelsRows), { settings_get_all: {}, settings_set: null });
  for (const t of ["Reminders & timers", "Messages & reports", "What's new in Omnex", "PC details", "Music+", "Camera view", "Answers & lookups"]) assert.match(s.text(), new RegExp(t.replace(/[+&]/g, "\\$&")));
  const sw = [...s.host.querySelectorAll('[role="switch"]')];
  assert.equal(sw.length, 7);
  assert.ok(sw.every((x) => x.getAttribute("aria-checked") === "true"), "all on by default");
  await s.click(s.host.querySelector('[aria-label="PC details panel"]'));
  assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.argus.panelsOff", value: "pc" });
});
