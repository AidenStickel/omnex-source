// Tune everything (owner, 2026-12-26: "I want every single part of the companion and its systems to be fully tunable
// to however i want"): the registry, the getter, the settings store format, presets, import and export.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TUNABLES, tune, tuneDef, tuneDefault, tuneLine, cleanValue, decodeTune, encodeTune, setTuneValues, applyTuneRaw,
  tuneValues, tuneWrites, exportTune, importTune, onTune, tuneStoreKey,
} from "../../src/lib/companion/tune.ts";
import { TUNE_GROUPS } from "../../src/lib/companion/tuneKit.ts";
import { BUILTIN_PRESETS, parsePresets, presetValues, withPreset, withoutPreset } from "../../src/lib/companion/tunePresets.ts";
import { MUSIC_GAP_MS } from "../../src/lib/companion/pools.ts";
import { DRAG_LINE_MS } from "../../src/lib/companion/rough.ts";
import { lyricClock } from "../../src/lib/companion/lrc.ts";

const reset = () => setTuneValues({});

test("the registry is big, every key is unique, every entry is complete and in a known group", () => {
  assert.ok(TUNABLES.length >= 200, `only ${TUNABLES.length} tunables`);
  const keys = TUNABLES.map((d) => d.key);
  assert.equal(new Set(keys).size, keys.length, "duplicate keys");
  for (const d of TUNABLES) {
    assert.ok(d.label && d.help, `${d.key} needs a label and help`);
    assert.ok(TUNE_GROUPS.includes(d.group), `${d.key}: unknown group ${d.group}`);
    if (d.type === "slider") {
      assert.ok(d.min <= d.default && d.default <= d.max, `${d.key}: default ${d.default} outside ${d.min}..${d.max}`);
      assert.ok(d.step > 0, `${d.key}: step`);
    }
    if (d.type === "choice") assert.ok(d.choices.includes(d.default), `${d.key}: default not a choice`);
    if (d.type === "lines") assert.ok(d.default.length > 0 && d.default.every((l) => typeof l === "string" && l.trim()), `${d.key}: built-in lines`);
  }
});

test("defaults equal the old constants, so nothing changes until the owner tunes it", () => {
  reset();
  assert.equal(tune("music.gapMs"), 100);
  assert.equal(MUSIC_GAP_MS, 100);
  assert.equal(tune("rough.dragLineMs"), 180000);
  assert.equal(DRAG_LINE_MS, 180000);
  assert.equal(tune("lyrics.offsetMs"), 0);
  assert.equal(tune("anim.speed"), 1);
  assert.equal(tuneDefault("lyrics.offsetMs"), 0);
  const off = tuneDef("lyrics.offsetMs");
  assert.equal(off.min, -3000);
  assert.equal(off.max, 3000);
});

test("tune() reads the owner's value live and falls back to the default for bad stored values", () => {
  reset();
  let calls = 0;
  const un = onTune(() => calls++);
  applyTuneRaw({ [tuneStoreKey("music.gapMs")]: "750", [tuneStoreKey("lyrics.offsetMs")]: "-400" });
  assert.equal(tune("music.gapMs"), 750);
  assert.equal(lyricClock(10000), 9600, "the lyrics clock follows the offset");
  applyTuneRaw({ [tuneStoreKey("music.gapMs")]: "banana", [tuneStoreKey("rough.dragLineMs")]: "", [tuneStoreKey("music.on")]: "maybe" });
  assert.equal(tune("music.gapMs"), 100);
  assert.equal(tune("rough.dragLineMs"), 180000);
  assert.equal(tune("music.on"), true);
  assert.equal(lyricClock(10000), 10000);
  assert.equal(calls, 2);
  un();
  reset();
});

test("numbers are clamped to their limits; choices, switches, text and lines are checked", () => {
  const off = tuneDef("lyrics.offsetMs");
  assert.equal(cleanValue(off, 99999), 3000);
  assert.equal(cleanValue(off, "-99999"), -3000);
  assert.equal(cleanValue(off, 0), undefined, "the default is not stored");
  assert.equal(cleanValue(off, NaN), undefined);
  const wave = tuneDef("sound.wave");
  assert.equal(cleanValue(wave, "sine"), "sine");
  assert.equal(cleanValue(wave, "kazoo"), undefined);
  const on = tuneDef("music.on");
  assert.equal(cleanValue(on, "0"), false);
  assert.equal(cleanValue(on, "yes please"), undefined);
  const lines = TUNABLES.find((d) => d.type === "lines");
  assert.deepEqual(cleanValue(lines, ["  Hi!  ", "", 7, "Yo"]), ["Hi!", "Yo"]);
  assert.equal(cleanValue(lines, []), undefined, "an empty list means the built-in lines");
  assert.equal(cleanValue(lines, "not json"), undefined);
  const text = TUNABLES.find((d) => d.type === "text");
  if (text) {
    assert.equal(cleanValue(text, "   "), undefined);
    assert.equal(cleanValue(text, "x".repeat(text.max + 50)).length, text.max);
  }
});

test("encode and decode round-trip through the settings store", () => {
  const lines = TUNABLES.find((d) => d.type === "lines");
  const values = { "music.gapMs": 2000, "music.on": false, "sound.wave": "sine", [lines.key]: ["One", "Two"] };
  const raw = {};
  for (const [k, v] of Object.entries(values)) raw[tuneStoreKey(k)] = encodeTune(tuneDef(k), v);
  assert.equal(raw[tuneStoreKey("music.on")], "0");
  assert.equal(raw[tuneStoreKey(lines.key)], JSON.stringify(["One", "Two"]));
  assert.deepEqual(decodeTune(raw), values);
  assert.equal(encodeTune(tuneDef("music.gapMs"), 100), "", "back to default writes an empty value");
});

test("lines tunables: the owner's list, else the built-in one", () => {
  reset();
  const lines = TUNABLES.find((d) => d.type === "lines");
  assert.equal(tuneLine(lines.key, () => 0), lines.default[0]);
  setTuneValues({ [lines.key]: ["Custom line"] });
  assert.equal(tuneLine(lines.key, () => 0.99), "Custom line");
  setTuneValues({ [lines.key]: [] });
  assert.equal(tuneLine(lines.key, () => 0), lines.default[0]);
  reset();
});

test("saves write only what changed, with an empty value for back-to-default", () => {
  const w = tuneWrites({ "music.gapMs": 500, "anim.speed": 2 }, { "music.gapMs": 500, "lyrics.offsetMs": 250 });
  assert.deepEqual(w.sort(), [[tuneStoreKey("anim.speed"), ""], [tuneStoreKey("lyrics.offsetMs"), "250"]].sort());
});

test("the three built-in presets use real keys and in-range values, and apply as the whole set", () => {
  assert.deepEqual(BUILTIN_PRESETS.map((p) => p.name), ["Chill", "Hyper", "Quiet work"]);
  for (const p of BUILTIN_PRESETS) {
    for (const [k, v] of Object.entries(p.values)) {
      const d = tuneDef(k);
      assert.ok(d, `${p.name}: unknown key ${k}`);
      assert.notEqual(cleanValue(d, v), undefined, `${p.name}: ${k} = ${v} is the default or out of range`);
    }
    assert.ok(Object.keys(p.values).length >= 8);
  }
  setTuneValues({ "lyrics.offsetMs": 500 });
  const chill = BUILTIN_PRESETS[0];
  setTuneValues(presetValues(chill.values));
  assert.equal(tune("anim.speed"), chill.values["anim.speed"]);
  assert.equal(tune("lyrics.offsetMs"), 0, "a preset replaces the whole set");
  reset();
});

test("saved presets: save, load, delete; junk in the store is dropped", () => {
  let store = withPreset({}, "  Movie night ", { "music.gapMs": 3000, "nope.key": 1 });
  let all = parsePresets(store);
  assert.deepEqual(all, { "Movie night": { "music.gapMs": 3000 } });
  store = withPreset(all, "Loud", { "anim.speed": 99 });
  all = parsePresets(store);
  assert.equal(all.Loud["anim.speed"], 4, "clamped");
  assert.deepEqual(Object.keys(parsePresets(withoutPreset(all, "Movie night"))), ["Loud"]);
  assert.deepEqual(parsePresets("{oops"), {});
  assert.deepEqual(parsePresets("[1,2]"), {});
  assert.deepEqual(parsePresets(JSON.stringify({ x: 5, "": {} })), {});
});

test("export and import: unknown keys are skipped, numbers clamped, junk ignored", () => {
  reset();
  setTuneValues({ "music.gapMs": 800, "lyrics.offsetMs": -250 });
  const file = exportTune(tuneValues());
  const back = importTune(file);
  assert.deepEqual(back.values, { "music.gapMs": 800, "lyrics.offsetMs": -250 });
  assert.equal(back.skipped, 0);
  const junk = importTune(JSON.stringify({ omnexTune: 1, values: { "lyrics.offsetMs": 123456, "made.up": 3, "music.on": "purple", "sound.wave": 42 } }));
  assert.deepEqual(junk.values, { "lyrics.offsetMs": 3000 });
  assert.equal(junk.skipped, 3);
  assert.deepEqual(importTune("not json at all"), { values: {}, skipped: 0 });
  assert.deepEqual(importTune("[1,2,3]"), { values: {}, skipped: 0 });
  assert.deepEqual(importTune("null"), { values: {}, skipped: 0 });
  assert.deepEqual(importTune(JSON.stringify({ "anim.speed": 0.01 })).values, { "anim.speed": 0.25 }, "a plain object works too");
  reset();
});
