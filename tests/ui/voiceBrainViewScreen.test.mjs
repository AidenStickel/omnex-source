// Voice extras: the brain view drawn in a fake page (Memory sheet). Fake embeddings only. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";
import { fakeEmbed } from "./fakeEmbed.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

test("brain view: meanings, the small model's score, closest meanings for a phrase, mix-ups", async () => {
  const { MeaningIndex } = await load("src/lib/voice/v3/meaning.ts");
  const ix = new MeaningIndex();
  await ix.build([
    { phrase: "play the music", steps: [{ action: "media", args: { op: "play" } }], source: "builtin" },
    { phrase: "volume up", steps: [{ action: "volume", args: { op: "up" } }], source: "builtin" },
  ], fakeEmbed());
  const stored = ix.toStore();
  const { voiceController } = await load("src/components/VoiceControl.tsx");
  const { emptyBrain, logRun, markWrong } = await load("src/lib/voice/v3/learning.ts");
  const r = logRun(emptyBrain(), "stop it", "Pause the music", 1);
  voiceController().store.brain = markWrong(r.brain, r.id, "stop the timer", 1);
  const { default: BrainView } = await load("src/components/voicepage/extras/BrainView.tsx");
  const fake = fakeEmbed();
  const s = await render(h(BrainView), {
    voice3_store: ({ kind }) => (kind === "meanings" ? stored : kind === "brainmodel" ? JSON.stringify({ v: 1, model: "m", heldOut: 0.9, nn: 0.8, at: 1 }) : ""),
    voice3_embed: ({ texts }) => fake(texts.map((t) => t.replace(/^classification: /, ""))),
  });
  await settle(30);
  assert.match(s.text(), /2 meanings/);
  assert.match(s.text(), /small model: 90% right on new phrases \(plain matching 80%\), in use/);
  assert.match(s.text(), /Pause the music instead of “stop the timer”/);
  const box = s.host.querySelector('input[aria-label="A phrase to look up"]');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, "play the music now");
  await React.act(async () => void box.dispatchEvent(new window.Event("input", { bubbles: true })));
  await s.click(s.button("Closest meanings"));
  await settle(20);
  const items = [...s.host.querySelectorAll("ol li")].map((li) => li.textContent);
  assert.equal(items.length, 2);
  assert.match(items[0], /like “play the music”/);
  await s.unmount();
});
