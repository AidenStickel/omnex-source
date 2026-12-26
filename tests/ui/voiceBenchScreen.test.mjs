// Voice extras: the Benchmarks card drawn in a fake page (Analytics sheet). Fakes only. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

const rec = (id, name, current) => ({ model: { id, name, source: "lmstudio", reference: id, installed: true }, current });

test("thinking benchmark: rows per local AI, a winner note, Switch goes through the slot test", async () => {
  const { voiceController } = await load("src/components/VoiceControl.tsx");
  const { emptyBrain, logRun, markWrong } = await load("src/lib/voice/v3/learning.ts");
  const r = logRun(emptyBrain(), "tai pillow", "", 1, { failed: "notFound" });
  voiceController().store.brain = markWrong(r.brain, r.id, "pause the music", 1);
  const { default: BenchCard } = await load("src/components/voicepage/extras/BenchCard.tsx");
  const board = { slots: [{ slot: "thinking", recs: [rec("small", "Small AI", true), rec("big", "Big AI", false)] }] };
  const s = await render(h(BenchCard), {
    model_slots_call: ({ op, args }) => (op === "board" ? board : op === "switch" ? { report: { applied: true, message: `Switched to ${args.model}.` } } : null),
    voice_understand: ({ modelKey }) => (modelKey === "lmstudio::big" ? JSON.stringify({ actions: [{ action: "media", args: { op: "pause" } }] }) : "{}"),
    voice3_store: "",
    notification_add: null,
  });
  await s.click(s.button("Thinking benchmark"));
  await settleUntil(() => /Benchmark: Big AI/.test(s.text()) && s.sent("notification_add").length > 0, 8000);
  const t = s.text();
  assert.match(t, /Small AI \(in use\)0\/1/);
  assert.match(t, /Big AI1\/1/);
  assert.match(t, /Benchmark: Big AI understands your commands better \(100% vs 0%\)/);
  assert.equal(s.sent("notification_add").length, 1, "the note goes to the Inbox");
  await s.click(s.button("Switch (tested first)"));
  await settleUntil(() => /Switched to big/.test(s.text()));
  const sw = s.sent("model_slots_call").find((c) => c.args.op === "switch");
  assert.deepEqual(sw.args.args, { slot: "thinking", model: "big", force: false });
  assert.match(s.text(), /Switched to big/);
  await s.unmount();
});
