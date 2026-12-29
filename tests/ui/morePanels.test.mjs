// More HUD panels (owner, 2026-12-28) and their narration, highlights only. Run: node --test tests/ui/morePanels.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answerFacts, answersPanel, cameraPanel, encodeOff, messagesHighlight, messagesPanel, MORE_IDS, musicHighlight, musicPanel, narration, omnexHighlight, omnexPanel, parseOff, pcHighlight, pcPanel, remindersHighlight, remindersPanel,
} from "../../src/lib/argus/talk/morePanels.ts";
import { cleanPanel } from "../../src/lib/argus/talk/hud.ts";

const now = 1_000_000;
const pc = (o = {}) => ({ cpu: 22, cpuC: 55, ramUsedMb: 30_000, ramTotalMb: 65_536, gpu: { name: "RX 6600", usedMb: 7_700, totalMb: 8_192, heatC: 70, load: 60 }, top: [{ name: "ollama.exe", what: "5.1 GB graphics" }], uptimeSecs: 7_200, netMbps: 2.5, ...o });

test("every panel id has a setting; the off list round-trips and ignores junk", () => {
  assert.equal(MORE_IDS.length, 7);
  const off = parseOff("pc, camera,nonsense");
  assert.deepEqual([...off].sort(), ["camera", "pc"]);
  assert.equal(encodeOff(off), "pc,camera");
  assert.equal(parseOff(undefined).size, 0, "all on by default");
});

test("reminders & timers: soonest first, today's routine, and the highlight", () => {
  const r = { items: [{ label: "tea", endsAt: now + 4 * 60000, reminder: false }, { label: "call mom", endsAt: now + 10 * 60000, reminder: true }, { label: "old", endsAt: now - 1, reminder: true }], routine: ["Gym at 6"] };
  const p = remindersPanel(r, now);
  assert.deepEqual(p.rows.map((x) => x.text), ["Timer: tea · in 4 min", "Reminder: call mom · in 10 min", "Today: Gym at 6"]);
  assert.equal(remindersHighlight(r, now), "Your tea has 4 minutes left.");
  assert.equal(remindersHighlight({ items: [{ label: "call mom", endsAt: now + 600000, reminder: true }], routine: [] }, now), "Your next reminder, call mom, is in 10 minutes.");
  assert.equal(remindersPanel({ items: [], routine: [] }, now), null);
});

test("messages & reports: rows, the highlight puts approvals first", () => {
  const m = { unread: ["Build done"], approvals: ["Install 5.14"], reports: ["Fixed chat order"], downloads: ["qwen3:4b"] };
  const p = messagesPanel(m);
  assert.equal(p.rows.length, 4);
  assert.equal(p.sub, "1 unread · 1 waiting · 1 reports");
  assert.equal(messagesHighlight(m), "1 thing needs your OK.");
  assert.equal(messagesHighlight({ unread: ["a", "b"], approvals: [], reports: [], downloads: [] }), "2 unread messages.");
  assert.equal(messagesPanel({ unread: [], approvals: [], reports: [], downloads: [] }), null);
});

test("what's new in Omnex", () => {
  const notes = [{ version: "5.13.0", title: "Companion", highlights: ["A desktop companion.", "Pick a character."] }];
  assert.equal(omnexPanel(notes).big, "Omnex 5.13.0");
  assert.equal(omnexHighlight(notes), "Omnex 5.13.0, Companion, is new.");
  assert.equal(omnexPanel([]), null);
});

test("PC details: meters with warnings, top apps, uptime and network; only a real problem is narrated", () => {
  const p = cleanPanel(pcPanel(pc()));
  assert.deepEqual(p.meters.map((m) => m.label), ["CPU", "Memory", "Graphics memory"]);
  assert.equal(p.meters[2].warn, true, "94% graphics memory");
  assert.equal(p.status, "Up 2 h 0 min · Network 2.5 MB/s");
  assert.equal(pcHighlight(pc()), "Graphics memory is 94% full.");
  assert.equal(pcHighlight(pc({ gpu: { name: "x", usedMb: 2000, totalMb: 8192, heatC: 60, load: 1 } })), null, "all well: nothing said");
  assert.equal(pcHighlight(pc({ gpu: null, cpuC: 95 })), "The processor is at 95 degrees.");
});

test("Music+: title, artist, lyric line, up next and art; narration names the artist", () => {
  const m = { title: "London Calling", artist: "The Clash", lyric: "London calling to the faraway towns", next: ["Train in Vain"], art: "data:image/png;base64,AAA", playing: true };
  const p = cleanPanel(musicPanel(m));
  assert.equal(p.big, "London Calling");
  assert.deepEqual(p.rows.map((r) => r.text), ["♪ London calling to the faraway towns", "Up next: Train in Vain"]);
  assert.equal(p.art, m.art);
  assert.equal(musicHighlight(m), "The Clash is playing.");
  assert.equal(musicHighlight({ ...m, playing: false }), null);
  assert.equal(musicPanel(null), null);
});

test("camera view only while the camera is on", () => {
  assert.equal(cameraPanel(null, false), null);
  assert.equal(cameraPanel("data:image/jpeg;base64,AAA", true).art, "data:image/jpeg;base64,AAA");
});

test("answers & lookups: list items or sentences with numbers; nothing for a plain answer", () => {
  assert.deepEqual(answerFacts("Here you go:\n1. Paris\n2. Rome\n3. Madrid"), ["Paris", "Rome", "Madrid"]);
  assert.deepEqual(answerFacts("The Eiffel Tower is 330 meters tall. It opened in 1889. It's lovely."), ["The Eiffel Tower is 330 meters tall.", "It opened in 1889."]);
  assert.equal(answersPanel("hi", "Hello there, sir."), null);
  assert.equal(answersPanel("how tall", "It is 330 meters tall.").rows[0].text, "It is 330 meters tall.");
});

test("narration: highlights only, at most three, and the quiet away line", () => {
  assert.equal(narration(["Graphics memory is 94% full.", null, "The Clash is playing."], { away: 0 }), "Graphics memory is 94% full. The Clash is playing. Nothing new while you were away.");
  assert.equal(narration([null, ""]), "");
  assert.equal(narration(["a.", "b.", "c.", "d."]), "a. b. c.");
});
