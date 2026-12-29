// Voice Studio: new voices. Description → voice settings (keyword parser and the local AI's answer, both
// validated), sliders → Kokoro blend weights, and mixing existing voices. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PARAMS, EFFECT_IDS, KOKORO_TRAITS, buildDesignPrompt, mergeParams, paramsToBlend, paramsToRecipe, parseDescription,
  parseDesignAnswer, referenceText, uniqueVoiceId, validateParams,
} from "../../src/lib/voice/studio/design.ts";
import { mixRecipes, normalizeWeights, recipeFor } from "../../src/lib/voice/studio/blend.ts";

const sum = (m) => Object.values(m).reduce((s, w) => s + w, 0);

test("a description in words maps to voice settings", () => {
  const r = parseDescription("gruff old pirate, deep, slow, raspy");
  assert.equal(r.params.gender, "male");
  assert.ok(r.params.age >= 0.8, `age ${r.params.age}`);
  assert.ok(r.params.pitch <= -0.5, `pitch ${r.params.pitch}`);
  assert.ok(r.params.speed < 1, `speed ${r.params.speed}`);
  assert.ok(r.params.roughness >= 0.6, `rough ${r.params.roughness}`);
  assert.ok(r.matched.includes("gruff") && r.matched.includes("deep"));
  // The guess about a pirate's gender is said out loud.
  assert.ok(r.notes.some((n) => /pirate/i.test(n)), r.notes.join("|"));
});

test("descriptions pick gender, accent, energy and character effects", () => {
  const a = parseDescription("cheerful young British woman, fast and bubbly");
  assert.equal(a.params.gender, "female");
  assert.equal(a.params.accent, "gb");
  assert.ok(a.params.energy >= 0.8);
  assert.ok(a.params.speed > 1);
  assert.ok(a.params.age <= 0.3);
  const b = parseDescription("a robot announcer over the radio");
  assert.deepEqual([...b.params.effects].sort(), ["radio", "robot"]);
  const c = parseDescription("tiny goblin, squeaky");
  assert.ok(c.params.effects.includes("small_creature"));
  assert.ok(c.params.pitch > 0.4);
  const d = parseDescription("a Scottish innkeeper");
  assert.equal(d.params.accent, "gb");
  assert.ok(d.notes.some((n) => /closest/i.test(n)));
  // Words that say nothing about the voice leave the defaults alone.
  assert.deepEqual(parseDescription("hello there").params, DEFAULT_PARAMS);
});

test("validation keeps every setting in range and names what was wrong", () => {
  const v = validateParams({ gender: "robot", age: 3, pitch: -9, accent: "fr", energy: "loud", roughness: 0.4, speed: 0.2, effects: ["robot", "laser"] });
  assert.equal(v.params.gender, DEFAULT_PARAMS.gender);
  assert.equal(v.params.age, 1);
  assert.equal(v.params.pitch, -1);
  assert.equal(v.params.accent, DEFAULT_PARAMS.accent);
  assert.equal(v.params.energy, DEFAULT_PARAMS.energy);
  assert.equal(v.params.roughness, 0.4);
  assert.equal(v.params.speed, 0.7);
  assert.deepEqual(v.params.effects, ["robot"]);
  for (const k of ["gender", "age", "pitch", "accent", "energy", "speed", "laser"]) assert.ok(v.errors.some((e) => e.includes(k)), `no error about ${k}: ${v.errors.join("|")}`);
  assert.deepEqual(validateParams(DEFAULT_PARAMS).errors, []);
  assert.deepEqual(validateParams(null).params, DEFAULT_PARAMS);
});

test("the local AI's answer is read only when it is valid JSON; the keyword guess fills the gaps", () => {
  const prompt = buildDesignPrompt("gruff old pirate");
  assert.ok(prompt.system.includes("JSON"));
  for (const id of EFFECT_IDS) assert.ok(prompt.system.includes(id), id);
  assert.ok(prompt.user.includes("gruff old pirate"));
  const good = parseDesignAnswer('Sure! ```json\n{"gender":"male","age":0.9,"pitch":-0.7,"accent":"gb","energy":0.5,"roughness":0.8,"speed":0.85,"effects":[]}\n```');
  assert.ok(good.ok);
  assert.equal(good.params.age, 0.9);
  const bad = parseDesignAnswer("I think a deep voice would be nice.");
  assert.equal(bad.ok, false);
  const kw = parseDescription("gruff old pirate").params;
  const merged = mergeParams(kw, { ok: true, params: { ...DEFAULT_PARAMS, accent: "gb", roughness: 0.9 }, given: ["accent", "roughness"] });
  assert.equal(merged.accent, "gb");
  assert.equal(merged.roughness, 0.9);
  assert.equal(merged.age, kw.age, "keyword age kept where the AI said nothing");
  assert.deepEqual(mergeParams(kw, bad), kw);
});

test("sliders → Kokoro blend: 2–3 voices of the right gender and accent, weights add up to 1", () => {
  const male = paramsToBlend({ ...DEFAULT_PARAMS, gender: "male", accent: "gb", age: 0.9, pitch: -0.7 });
  const names = Object.keys(male.mix);
  assert.ok(names.length >= 2 && names.length <= 3, names.join(","));
  assert.ok(names.every((n) => n.startsWith("bm_")), names.join(","));
  assert.ok(names.includes("bm_george"), "the deepest, oldest British man is in the mix");
  assert.ok(Math.abs(sum(male.mix) - 1) < 1e-9);
  const female = paramsToBlend({ ...DEFAULT_PARAMS, gender: "female", accent: "us", age: 0.2, energy: 0.9, pitch: 0.5 });
  assert.ok(Object.keys(female.mix).every((n) => n.startsWith("af_")));
  const neutral = paramsToBlend({ ...DEFAULT_PARAMS, gender: "neutral", accent: "us" });
  const keys = Object.keys(neutral.mix);
  assert.ok(keys.some((n) => n.startsWith("af_")) && keys.some((n) => n.startsWith("am_")));
  // The same settings always give the same blend.
  assert.deepEqual(paramsToBlend({ ...DEFAULT_PARAMS }), paramsToBlend({ ...DEFAULT_PARAMS }));
  for (const t of Object.keys(KOKORO_TRAITS)) assert.match(t, /^[ab][fm]_/);
});

test("pitch left over after the blend becomes a small pitch shift, and roughness and effects carry through", () => {
  const r = paramsToRecipe({ ...DEFAULT_PARAMS, gender: "male", pitch: -1, roughness: 0.7, speed: 0.85, effects: ["cave"] });
  assert.ok(r.pitchSemitones < 0 && r.pitchSemitones >= -6, String(r.pitchSemitones));
  assert.equal(r.speed, 0.85);
  assert.equal(r.roughness, 0.7);
  assert.deepEqual(r.effects, ["cave"]);
  assert.ok(Math.abs(sum(r.mix) - 1) < 1e-9);
  assert.equal(r.lang, "us");
});

test("blend weight math: drops zero, negative and broken weights, keeps the top 5, sums to exactly 1", () => {
  const n = normalizeWeights({ a: 2, b: 1, c: 1, d: 0, e: -3, f: Number.NaN });
  assert.deepEqual(Object.keys(n).sort(), ["a", "b", "c"]);
  assert.equal(n.a, 0.5);
  assert.equal(sum(n), 1);
  const thirds = normalizeWeights({ a: 1, b: 1, c: 1 });
  assert.equal(sum(thirds), 1);
  assert.ok(Object.values(thirds).every((w) => Math.abs(w - 1 / 3) < 0.002));
  const many = normalizeWeights({ a: 6, b: 5, c: 4, d: 3, e: 2, f: 1 });
  assert.equal(Object.keys(many).length, 5);
  assert.equal(many.f, undefined);
  assert.deepEqual(normalizeWeights({}), {});
  assert.deepEqual(normalizeWeights({ a: 0 }), {});
});

test("mixing existing voices flattens their Kokoro recipes by weight", () => {
  const atlas = { key: "orpheus:atlas", name: "Atlas", design: { kokoro_mix: { bm_george: 0.5, bm_daniel: 0.3, bm_fable: 0.2 }, kokoro_speed: 0.9 } };
  const heart = { key: "kokoro:af_heart", id: "af_heart", name: "Heart", engine: "kokoro" };
  assert.deepEqual(recipeFor(heart).mix, { af_heart: 1 });
  assert.equal(recipeFor({ key: "orpheus:clone:omnex-justin", name: "Justin" }).mix, null);
  const r = mixRecipes([{ voice: atlas, weight: 3 }, { voice: heart, weight: 1 }]);
  assert.ok(r.ok);
  assert.equal(r.mix.af_heart, 0.25);
  assert.equal(r.mix.bm_george, 0.375);
  assert.ok(Math.abs(sum(r.mix) - 1) < 1e-9);
  assert.ok(Math.abs(r.speed - (0.9 * 0.75 + 1 * 0.25)) < 1e-9);
  const bad = mixRecipes([{ voice: atlas, weight: 1 }, { voice: { key: "orpheus:clone:x", name: "X" }, weight: 1 }]);
  assert.equal(bad.ok, false);
  assert.ok(bad.problems[0].includes("X"));
  assert.equal(mixRecipes([{ voice: atlas, weight: 1 }]).ok, false, "mixing needs two or more voices");
});

test("reference text is plain, original and about ten seconds long", () => {
  for (const e of [0.1, 0.5, 0.95]) {
    const t = referenceText({ ...DEFAULT_PARAMS, energy: e });
    const words = t.split(/\s+/).length;
    assert.ok(words >= 22 && words <= 45, `${words} words`);
    assert.ok(!/[<>[\]]/.test(t));
  }
});

test("new voice ids are short, safe and never clash with one you have", () => {
  assert.equal(uniqueVoiceId("Old Pirate!", []), "old-pirate");
  assert.equal(uniqueVoiceId("Old Pirate", ["old-pirate", "old-pirate-2"]), "old-pirate-3");
  assert.equal(uniqueVoiceId("../../evil", []), "evil");
  assert.match(uniqueVoiceId("", []), /^voice(-\d+)?$/);
  assert.ok(uniqueVoiceId("x".repeat(100), []).length <= 40);
});
