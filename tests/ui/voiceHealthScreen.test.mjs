// Voice extras: the Health sheet drawn in a fake page — lights, Start, Fix it, storage, export and import.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

async function sheet(extra = {}) {
  const state = { lm: false, hearing: true };
  const { HealthSheet } = await load("src/components/voicepage/extras/HealthSheet.tsx");
  const s = await render(h(HealthSheet), {
    running_services: () => [{ key: "lmstudio", running: state.lm }, { key: "clone-api", running: true }],
    hearing_control: ({ op }) => (op === "start" ? null : { parakeet: state.hearing, whisper: state.hearing }),
    voice3_embed: () => [[0.1, 0.2]],
    local_server_control: () => void (state.lm = true),
    voice3_storage: [{ key: "brain", label: "Brain", bytes: 2048, files: 1 }, { key: "recordings", label: "Recordings", bytes: 3 * 1024 * 1024, files: 12 }],
    voice3_export: "G:\\x\\omnex-voice-brain.json",
    voice3_import: ["brain", "quiz"],
    voice3_store: "",
    settings_get_all: { "device.voice.localModel": "lmstudio::qwen3.5-4b" },
    ...extra,
  });
  await settle(30);
  return { s, state };
}

test("health: lights, Fix it starts LM Studio, storage use", async () => {
  const { s } = await sheet();
  let t = s.text();
  assert.match(t, /LM Studio \(home AI\) · not running/);
  assert.match(t, /Meaning model \(LM Studio\) · not running/);
  assert.match(t, /Parakeet \(fast hearing\) · running/);
  assert.match(t, /Brain2 KB/);
  assert.match(t, /Recordings3\.0 MB12 files/);
  await s.click(s.button("Fix it"));
  await settle(20);
  assert.equal(s.sent("local_server_control").length, 1);
  t = s.text();
  assert.match(t, /LM Studio \(home AI\) · running/);
  assert.match(t, /Meaning model \(LM Studio\) · running/);
  await s.unmount();
});

test("data: export says where it went; import asks first, then reloads the brain", async () => {
  const { s } = await sheet();
  await s.click(s.button("Export the brain…"));
  await settleUntil(() => /Saved the voice brain/.test(s.text()));
  assert.match(s.text(), /Saved the voice brain to G:\\x\\omnex-voice-brain\.json/);
  await s.click(s.button("Import a brain…"));
  await settleUntil(() => /Imported:/.test(s.text()));
  assert.equal(s.sent("voice3_import").length, 1, "askYes said yes (the test page's confirm)");
  assert.match(s.text(), /Imported: brain, quiz/);
  await s.unmount();
});

test("review 11: no import while practice runs (it would write the old brain's results over the new one)", async () => {
  const { setTraining } = await load("src/lib/voice/v3/trainControl.ts");
  const { s } = await sheet();
  setTraining(true, "Testing myself…");
  await s.click(s.button("Import a brain…"));
  await settle(10);
  assert.equal(s.sent("voice3_import").length, 0);
  assert.match(s.text(), /Practice is running/);
  setTraining(false);
  await s.unmount();
});
