// "Update voice commands" on the real screens: thousands of suggestions scroll smoothly (only rows in view are
// drawn), search and bulk switches work, AI suggestions join as they arrive, the review is kept between windows,
// and Settings shows the total with export and import. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { emit } from "@tauri-apps/api/event";
import { close, load, React, render } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
// The screens send page events (new Event / new CustomEvent); they must be the page's own kind, not Node's.
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;
after(() => { window.confirm = () => true; });

const app = (i) => ({ id: `app:tool ${i}`, kind: "app", name: `Tool ${i}`, path: `/sm/Tool ${i}.lnk`, exe: null, shortcut: true, label: `Tool ${i}`, tags: [] });
const N = 3_000;
const targets = Array.from({ length: N }, (_, i) => app(i));
const plain = targets.map((t, i) => ({ phrase: `open tool ${i}`, kind: "app", steps: [{ action: "open_app", args: { name: t.label } }], targets: [t.id], source: "plain" }));
const job = { id: "job1", status: "running", total: 200, done: 3, failed: 0, things: N, found: 9, ai: "LM Studio · qwen3.5-4b", elapsedMs: 210_000, etaMs: 13_790_000, note: null, stage: "ai" };
const report = { targets, candidates: plain, ai: "LM Studio · qwen3.5-4b", note: null, roots: ["N:\\CodingStuff"], tookMs: 2100, listed: 900, outOfBudget: true, job };
const empty = JSON.stringify({ v: 1, commands: [], targets: {}, scannedAt: 0 });

async function setText(s, label, text) {
  const box = s.host.querySelector(`input[aria-label="${label}"]`);
  assert.ok(box, `${label} box`);
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, text);
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await s.settle();
}

const rows = (s) => s.host.querySelectorAll('[role="listitem"]').length;

function answers(extra = {}) {
  return {
    settings_get_all: {},
    voice_learned_get: empty,
    voice_scan_pending_get: null,
    voice_scan_job_status: null,
    voice_commands_scan: report,
    voice_scan_job_results: [],
    voice_scan_pending_put: null,
    voice_scan_job_control: ({ action }) => ({ ...job, status: action === "pause" ? "paused" : action === "stop" ? "stopped" : "running" }),
    voice_learned_save: ({ store }) => JSON.parse(store).commands.length,
    voice_scan_discard: null,
    ...extra,
  };
}

test("3,000 suggestions: only the rows in view are drawn, search and bulk switches work, and the review is kept", async () => {
  const { VoiceCommandsReview } = await load("src/components/VoiceCommandsReview.tsx");
  const s = await render(h(VoiceCommandsReview, { onClose: () => {} }), answers());
  await s.settle(450);
  assert.match(s.text(), /3000 suggested commands to review/);
  assert.ok(rows(s) > 5 && rows(s) < 40, `${rows(s)} rows drawn`);
  assert.match(s.text(), /3\/200 batches \(3000 things\) · 9 suggestions · about 3\.8 h left/);
  assert.match(s.text(), /Include more/, "the time budget ran out: offer to look longer");
  const kept = s.sent("voice_scan_pending_put");
  assert.ok(kept.length >= 1, "the review is saved as soon as it shows");
  assert.equal(JSON.parse(kept.at(-1).args.review).items.length, N);

  await setText(s, "Search suggestions", "tool 12");
  const hits = plain.filter((c) => c.phrase.includes("12")).length; // every word must appear
  assert.match(s.text(), new RegExp(`Showing ${hits} of 3000`));
  await s.click("Turn shown on");
  assert.match(s.text(), new RegExp(`Save and turn on ${hits}`));

  // An AI batch arrives while the window is open.
  await React.act(async () => {
    await emit("omnex://voice-scan-found", { jobId: "job1", batch: 3, candidates: [{ phrase: "tool time", kind: "app", steps: [{ action: "open_app", args: { name: "Tool 5" } }], targets: ["app:tool 5"], source: "ai" }] });
  });
  await s.settle(450);
  assert.match(s.text(), /3001 suggested commands/);

  await s.click("Pause");
  assert.deepEqual(s.sent("voice_scan_job_control").map((c) => c.args.action), ["pause"]);
  assert.match(s.text(), /Resume/);

  await s.click(`Save and turn on ${hits}`);
  const saved = JSON.parse(s.sent("voice_learned_save")[0].args.store);
  assert.equal(saved.commands.length, 3001, "every suggestion is saved, no 500 cap");
  assert.equal(saved.commands.filter((c) => c.on).length, hits);
  assert.equal(s.sent("voice_scan_discard").length, 0, "the AI is still going: the review stays");
  assert.match(s.text(), new RegExp(`Saved\\. ${hits} new commands are ready`));
  await s.unmount();
});

test("a failed save keeps the review, and a closed window offers it again without a new scan", async () => {
  const { VoiceCommandsReview } = await load("src/components/VoiceCommandsReview.tsx");
  const s = await render(h(VoiceCommandsReview, { onClose: () => {} }), answers({ voice_learned_save: () => { throw "Database error: disk full"; } }));
  await s.settle(450);
  await s.click("Save");
  assert.match(s.text(), /Couldn't save: .*disk full.*Your review is kept/);
  assert.match(s.text(), /3000 suggested commands/);
  await s.unmount();

  const pending = JSON.stringify({ v: 1, report: { ...report, job: null }, items: plain.slice(0, 40).map((c) => ({ key: `plain:${c.phrase}`, ...c, on: true, deleted: false, conflict: null })), at: 1_766_000_000_000 });
  const again = await render(h(VoiceCommandsReview, { onClose: () => {} }), answers({ voice_scan_pending_get: pending, voice_scan_job_status: { ...job, status: "paused" }, voice_scan_job_results: [{ phrase: "toolbox", kind: "app", steps: [{ action: "open_app", args: { name: "Tool 1" } }], targets: ["app:tool 1"], source: "ai" }] }));
  await again.settle(50);
  assert.match(again.text(), /You have a review from .* with 40 suggestions that aren't saved yet/);
  await again.click("Continue that review");
  assert.equal(again.sent("voice_commands_scan").length, 0, "no new scan");
  assert.match(again.text(), /41 suggested commands/, "suggestions the AI made while the window was closed join");
  assert.match(again.text(), /Save and turn on 40/);
  await again.click("Resume");
  assert.deepEqual(again.sent("voice_scan_job_control").map((c) => c.args.action), ["resume"]);
  await again.unmount();
});

test("Settings shows the total, switches and removes the shown ones, and exports and imports", async () => {
  const { LearnedCommandsSettings } = await load("src/components/voice/LearnedCommandsSettings.tsx");
  const store = { v: 1, commands: plain.slice(0, 2_500).map((c, i) => ({ ...c, on: i % 2 === 0 })), targets: Object.fromEntries(targets.map((t) => [t.id, t])), scannedAt: 1 };
  const file = JSON.stringify({ ...store, commands: [...store.commands.slice(0, 5), { ...plain[2_600], on: true }] });
  // Like the table: every change is there when the card loads again.
  let db = structuredClone(store);
  const s = await render(h(LearnedCommandsSettings), {
    voice_learned_get: () => JSON.stringify(db),
    settings_get_all: {},
    voice_scan_default_roots: ["N:\\CodingStuff"],
    voice_learned_set_on: ({ phrases, on }) => {
      db.commands = db.commands.map((c) => (phrases.includes(c.phrase) ? { ...c, on } : c));
      return phrases.length;
    },
    voice_learned_remove: ({ phrases }) => {
      db.commands = db.commands.filter((c) => !phrases.includes(c.phrase));
      return phrases.length;
    },
    voice_learned_export: "C:\\Users\\me\\Documents\\omnex-voice-commands.json",
    voice_learned_import_pick: file,
    voice_learned_save: ({ store: st }) => {
      db = JSON.parse(st);
      return db.commands.length;
    },
  });
  assert.match(s.text(), /2,500 commands · 1,250 on · no limit/);
  assert.ok(rows(s) < 40, `${rows(s)} rows drawn`);
  await setText(s, "Search learned commands", "tool 24");
  const hits = store.commands.filter((c) => c.phrase.includes("24")).length;
  await s.click("Turn shown off");
  assert.equal(s.sent("voice_learned_set_on")[0].args.phrases.length, hits);
  assert.equal(s.sent("voice_learned_set_on")[0].args.on, false);
  window.confirm = async () => true;
  await s.click("Remove shown");
  await s.settle(20);
  assert.equal(s.sent("voice_learned_remove")[0].args.phrases.length, hits);
  const left = 2_500 - hits;
  assert.match(s.text(), new RegExp(`${left.toLocaleString()} commands`));
  await s.click("Export");
  assert.match(s.text(), new RegExp(`Saved ${left} commands to .*omnex-voice-commands\\.json`));
  await s.click("Import");
  assert.match(s.text(), /Added 1 command, switched off/);
  const saved = JSON.parse(s.sent("voice_learned_save")[0].args.store);
  assert.equal(saved.commands.length, left + 1);
  assert.equal(saved.commands.at(-1).on, false);
  await s.unmount();
});
