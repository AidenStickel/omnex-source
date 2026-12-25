// Voice Studio: the project model (lines, characters, voices, take requests, choosing takes, export list).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { addLines, autoMapCharacters, chosenTake, exportList, makeTake, newProject, normalizeProject, prepareTake, takeLineFrom, voiceOptions, MAIN_VOICE } from "../../src/lib/voice/studio/project.ts";
import { parseTxt } from "../../src/lib/voice/studio/script.ts";

const INFO = {
  kokoro: true, kokoroVoices: ["af_heart", "bm_george"], orpheus: true, orpheusFt: false, chatterbox: true, chatterboxVoices: ["default", "my-voice"],
  orpheusVoices: { voices: ["tara"], clone_voices: ["clone:omnex-justin", "clone:british-male-david-barnes"] },
};
const LIBRARY = { voices: [
  { id: "ambrose", name: "Ambrose", styles: ["storyteller"], source: "designed", design: { kokoro_mix: { bm_fable: 0.6, bm_george: 0.4 }, kokoro_speed: 0.9 } },
  { id: "fake", name: "Fake", source: "celebrity" },
  { id: "me", name: "Me", source: "own" },
] };

test("voice options come from the library, clones, Kokoro and Chatterbox; copies of celebrities never", () => {
  const v = voiceOptions(INFO, LIBRARY);
  const keys = v.map((x) => x.key);
  assert.ok(keys.includes("orpheus:char:ambrose"));
  assert.ok(!keys.includes("orpheus:char:fake"));
  assert.ok(keys.includes("orpheus:clone:omnex-justin"));
  assert.ok(!keys.includes("orpheus:tara"), "fine-tuned voices only when their server runs");
  assert.ok(keys.includes("kokoro:af_heart") && keys.includes("chatterbox:my-voice") && !keys.includes("chatterbox:default"));
  assert.equal(v.find((x) => x.key === "orpheus:char:me").group, "Your voices");
  assert.deepEqual(v.find((x) => x.key === "orpheus:char:ambrose").recipe.mix, { bm_fable: 0.6, bm_george: 0.4 });
  assert.equal(v.find((x) => x.key === "orpheus:clone:omnex-justin").name, "Justin (main)");
  assert.ok(!v.some((x) => x.engine === "elevenlabs"), "paid voices only when connected");
  const paid = voiceOptions(INFO, LIBRARY, [{ voiceId: "abc", name: "Rachel" }]).find((x) => x.engine === "elevenlabs");
  assert.equal(paid.group, "ElevenLabs (costs money)");
});

test("imported lines get new ids and characters; mapping uses names and roles", () => {
  let p = newProject("demo", "Demo", 1);
  p = addLines(p, parseTxt("Narrator: Once upon a time.\nGoblin (angry): Mine!").lines, 2);
  p = addLines(p, parseTxt("Goblin: Still mine.").lines, 3);
  assert.deepEqual(p.lines.map((l) => l.id), ["l1", "l2", "l3"]);
  assert.equal(p.nextLine, 4);
  assert.deepEqual(p.characters.map((c) => c.name), ["Narrator", "Goblin"]);
  assert.equal(p.lines[1].mode, "manual", "a line with a direction uses it");
  assert.equal(p.lines[0].mode, "auto");
  p = autoMapCharacters(p, voiceOptions(INFO, LIBRARY));
  assert.equal(p.characters[0].voice.voice, "char:ambrose");
  assert.equal(p.characters[1].voice, undefined);
});

test("a take request: Orpheus by default (main voice), tags kept for Orpheus, direction applied", () => {
  let p = addLines(newProject("demo", "Demo", 1), parseTxt("Goblin (laughing, angry): You fell for it!").lines, 2);
  const r = prepareTake(p, p.lines[0], 1);
  assert.equal(r.req.engine, "orpheus");
  assert.equal(r.req.voice, MAIN_VOICE.voice);
  assert.ok(r.req.text.startsWith("<laugh>"), r.req.text);
  assert.equal(r.expect.loudness, "loud");
  assert.ok(r.req.energy >= 0.85);
  // Kokoro draft of a designed voice uses its recipe and drops the tags.
  p = { ...p, characters: [{ name: "Goblin", effects: ["small_creature"], voice: { engine: "orpheus", voice: "char:ambrose", label: "Ambrose", recipe: { mix: { bm_fable: 1 }, lang: "gb", speed: 1, pitchSemitones: 0, roughness: 0, effects: [] } } }] };
  const d = prepareTake(p, p.lines[0], 2, true);
  assert.equal(d.req.engine, "kokoro");
  assert.deepEqual(d.req.recipe.mix, { bm_fable: 1 });
  assert.ok(!d.req.text.includes("<"), d.req.text);
  assert.deepEqual(d.req.effects, ["small_creature"]);
  // A cloned voice has no recipe, so no draft.
  p.characters[0].voice = { engine: "orpheus", voice: "clone:omnex-justin", label: "Justin" };
  assert.ok("error" in prepareTake(p, p.lines[0], 1, true));
  // A per-line engine choice wins.
  const k = prepareTake({ ...p, characters: [{ name: "Goblin", effects: [], voice: { engine: "kokoro", voice: "af_heart", label: "Heart" } }] }, p.lines[0], 1);
  assert.equal(k.req.engine, "kokoro");
  assert.equal(k.req.voice, "af_heart");
  assert.equal(k.req.recipe, undefined);
});

test("no voice and no Orpheus default → a plain message instead of a request", () => {
  const p = addLines({ ...newProject("d", "D", 1), engine: "kokoro" }, parseTxt("Hero: Hi").lines, 2);
  assert.match(prepareTake(p, p.lines[0], 1).error, /Pick a voice for Hero/);
});

test("takes are checked; the picked take, else the best, is exported in script order", () => {
  let p = addLines(newProject("demo", "Demo", 1), parseTxt("A: Hello there friend.\nB: Bye.").lines, 2);
  const prep = prepareTake(p, p.lines[0], 1);
  const good = makeTake({ file: "takes/l1/a.wav", metrics: { seconds: 1.6, meanDb: -18, peakDb: -3, silenceRatio: 0.1, clipped: 0 }, gate: { ok: true, attempts: 1 } }, prep, 100);
  const bad = makeTake({ file: "takes/l1/b.wav", metrics: { seconds: 0.2, meanDb: -18, peakDb: -3, silenceRatio: 0.1, clipped: 0 } }, prep, 200);
  assert.equal(good.check.ok, true);
  assert.equal(bad.check.ok, false);
  p = { ...p, lines: [{ ...p.lines[0], takes: [bad, good] }, p.lines[1]] };
  assert.equal(chosenTake(p.lines[0]).file, "takes/l1/a.wav");
  p.lines[0].chosen = bad.id;
  assert.equal(chosenTake(p.lines[0]).file, "takes/l1/b.wav", "your pick wins");
  const ex = exportList(p);
  assert.equal(ex.lines.length, 1);
  assert.equal(ex.missing, 1);
  assert.deepEqual(Object.keys(ex.lines[0]).sort(), ["character", "file", "id", "key", "seconds", "text"]);
});

test("old or hand-edited project files are filled in, broken ones refused", () => {
  const p = normalizeProject({ id: "x", lines: [{ id: "l1", text: "Hi", character: "" }, { nope: 1 }], takeCount: 99 });
  assert.equal(p.lines.length, 1);
  assert.equal(p.lines[0].character, "Narrator");
  assert.equal(p.takeCount, 6);
  assert.equal(p.export.format, "wav");
  assert.equal(p.nextLine, 2);
  assert.equal(normalizeProject({ name: "no id" }), null);
});

test("a per-line engine must fit the character's voice (Kokoro drafts excepted)", () => {
  const p0 = addLines(newProject("d", "D", 1), parseTxt("Guard: Halt!").lines, 2);
  const p = { ...p0, characters: [{ name: "Guard", effects: [], voice: { engine: "orpheus", voice: "char:atlas", label: "Atlas" } }] };
  const line = { ...p.lines[0], engine: "elevenlabs" };
  assert.match(prepareTake(p, line, 1).error, /ElevenLabs voice for Guard/);
  assert.match(prepareTake(p, { ...line, engine: "chatterbox" }, 1).error, /Chatterbox voice for Guard/);
  const el = { ...p, characters: [{ name: "Guard", effects: [], voice: { engine: "elevenlabs", voice: "abc123", label: "Rachel" } }] };
  const r = prepareTake(el, p.lines[0], 1);
  assert.equal(r.req.engine, "elevenlabs");
  assert.equal(r.req.voice, "abc123");
  assert.ok(!r.req.text.includes("<"));
});

test("a finished line's takes are merged into the project as it is now (edits made meanwhile stay)", () => {
  const start = addLines(newProject("d", "D", 1), parseTxt("A: one\nB: two").lines, 2);
  const generated = { ...start, lines: [{ ...start.lines[0], takes: [{ id: "t1" }], chosen: "t1" }, start.lines[1]] };
  const edited = { ...start, name: "Renamed", lines: [start.lines[0], { ...start.lines[1], text: "two, edited" }] };
  const merged = takeLineFrom(edited, generated, "l1");
  assert.equal(merged.name, "Renamed");
  assert.equal(merged.lines[1].text, "two, edited");
  assert.deepEqual(merged.lines[0].takes, [{ id: "t1" }]);
  assert.equal(merged.lines[0].chosen, "t1");
  assert.equal(takeLineFrom(edited, generated, "nope"), edited);
});
