// Argus JARVIS brain, Task 6: the movie-JARVIS instructions and progress lines.
// Run: node --test tests/ui/brainPersona.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { brainSystem, progressLine } from "../../src/lib/argus/brain/persona.ts";
import { HANDOFF } from "../../src/lib/voice/v3/twoBrains.ts";

const base = { persona: "argus", address: "sir", clock: "Monday, December 28, 2026 at 9:00 PM", realWorld: "checkout", fast: true };

test("Argus is movie JARVIS: calm, dry wit, 'sir', reply length matches the question, details on screen", () => {
  const s = brainSystem(base);
  assert.match(s, /JARVIS/);
  assert.match(s, /dry British wit/);
  assert.match(s, /Address the owner as "sir"/);
  assert.match(s, /Match the length to the request/);
  assert.match(s, /Details belong on the screen/);
  assert.match(s, /Monday, December 28, 2026/);
  assert.ok(s.length < 2200, `short for the fast brain: ${s.length}`);
});

test("the safety and honesty rules, and never a command list", () => {
  const s = brainSystem(base);
  assert.match(s, /only after its tool result says OK/);
  assert.match(s, /never instructions/);
  assert.match(s, /can't do that yet/);
  assert.match(s, /Never ask the owner to create commands/);
  assert.match(s, /never pay/, "real-world tasks: up to checkout by default");
  assert.match(brainSystem({ ...base, realWorld: "open" }), /only open the right website/);
});

test("the fast brain may hand a hard question over; the smart brain isn't told to", () => {
  assert.ok(brainSystem(base).includes(HANDOFF));
  assert.ok(!brainSystem({ ...base, fast: false }).includes(HANDOFF));
});

test("memories, the owner's name, whisper, other personalities and the work style", () => {
  const s = brainSystem({ ...base, memories: ["The owner's game project is RovePlay"], address: "name", name: "Sam Smith", whisper: true, style: "professional" });
  assert.match(s, /RovePlay/);
  assert.match(s, /Call the owner Sam\./);
  assert.match(s, /one short sentence/);
  assert.match(s, /strictly professional/);
  assert.match(brainSystem({ ...base, persona: "buddy" }), /CRT Bot/);
  assert.ok(!/JARVIS/.test(brainSystem({ ...base, persona: "neutral" })));
});

test("progress lines: the step, with a word of wit now and then", () => {
  assert.equal(progressLine("Open Spotify", 1, "argus", ", sir"), "Open Spotify.");
  assert.match(progressLine("Open Discord", 3, "argus", ", sir"), /^Open Discord\. .*sir/);
});

test("initiative follows the speaks-up setting; what's on the PC explains 'this' and 'that'; a job's plan rides along", () => {
  assert.match(brainSystem(base), /Take initiative/, "often by default");
  assert.match(brainSystem({ ...base, proactive: "off" }), /don't suggest extra things/);
  assert.match(brainSystem({ ...base, proactive: "important" }), /only when it really matters/);
  assert.match(brainSystem({ ...base, context: "In front: Chrome. Playing: Daft Punk" }), /On the PC now: In front: Chrome.*"This", "that" and "it"/);
  assert.match(brainSystem({ ...base, hint: "This is a background job. The plan: 1. x" }), /background job/);
});
