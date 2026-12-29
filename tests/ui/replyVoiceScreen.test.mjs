// Fast Brain step 1, Task 5: the reply voice row on the Voice page: cloned voice by default, the choice is saved and
// used at once. Run: node --test tests/ui/replyVoiceScreen.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

after(close);

test("the cloned voice is picked by default; picking Auto saves it and applies it now", async () => {
  const { ReplyVoiceRow } = await load("src/components/voice/ReplyVoiceRow.tsx");
  const rv = await load("src/lib/voice/v3/replyVoice.ts");
  const s = await render(React.createElement(ReplyVoiceRow), { settings_get_all: {}, settings_set: null });
  assert.match(s.text(), /Reply voice/);
  assert.match(s.text(), /0\.6× real time/);
  const radios = [...s.host.querySelectorAll('input[type="radio"]')];
  assert.equal(radios.length, 3);
  assert.equal(radios[0].checked, true, "cloned voice first and picked");
  await React.act(async () => radios[1].click());
  await s.settle();
  assert.deepEqual(s.sent("settings_set").at(-1)?.args, { key: "device.voice.replyVoice", value: "auto" });
  assert.equal(rv.replyVoiceNow(), "auto");
});
