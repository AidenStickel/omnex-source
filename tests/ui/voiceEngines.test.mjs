// Voice control: settings decoding, engine choice rules (offline forces local) and the hotkey.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseEngines, decodePrefs, DEFAULT_PREFS, hotkeyMatches, parseHotkey, PREF_KEYS } from "../../src/lib/voice/engines.ts";

const env = (o = {}) => ({ offline: false, localHearing: true, openaiKey: true, elevenlabsKey: true, ...o });
const prefs = (o = {}) => ({ ...DEFAULT_PREFS, enabled: true, ...o });

test("voice control is off by default and every default is free and on this PC", () => {
  const p = decodePrefs({});
  assert.equal(p.enabled, false);
  assert.equal(p.wakePhrase, "Hey Argus");
  assert.equal(p.hearing, "local");
  assert.equal(p.understanding, "local");
  // Owner's pick: the British Assistant on the local Orpheus server (free, on this PC); Kokoro stays the fast voice.
  assert.equal(p.speaking, "server");
  assert.equal(p.serverVoice, "clone:omnex-justin");
  assert.equal(p.fastQuick, true);
  assert.equal(p.naturalSid, 3, "af_heart");
  assert.equal(p.naturalSpeed, 1);
  assert.equal(p.saveAudio, false);
});

test("the natural voice runs on this PC once its files are there, else the system voices", () => {
  assert.equal(chooseEngines(prefs({ speaking: "natural" }), env({ naturalVoice: true })).speaking, "natural");
  const missing = chooseEngines(prefs({ speaking: "natural" }), env({ naturalVoice: false }));
  assert.equal(missing.speaking, "local");
  assert.ok(missing.notes.some((n) => /Installs|natural voice/i.test(n)));
  // Offline mode keeps the natural voice: it never leaves the PC.
  assert.equal(chooseEngines(prefs({ speaking: "natural" }), env({ naturalVoice: true, offline: true })).speaking, "natural");
});

test("a paid engine is never picked on its own, and a failing local engine never falls back to the cloud", () => {
  const e = chooseEngines(prefs({ hearing: "local", understanding: "local", speaking: "natural" }), env({ localHearing: false, naturalVoice: false }));
  assert.equal(e.hearing, null);
  assert.equal(e.understanding?.engine, "local");
  assert.notEqual(e.speaking, "cloud");
});

test("a local speech server (Orpheus, Chatterbox) speaks when it's running; otherwise Kokoro, then system voices", () => {
  assert.equal(DEFAULT_PREFS.serverUrl, "http://127.0.0.1:8095", "the gated clone API");
  assert.equal(chooseEngines(prefs({ speaking: "server" }), env({ serverVoice: true })).speaking, "server");
  const down = chooseEngines(prefs({ speaking: "server" }), env({ serverVoice: false, naturalVoice: true }));
  assert.equal(down.speaking, "natural");
  assert.ok(down.notes.some((n) => /speech server/i.test(n)));
  assert.equal(chooseEngines(prefs({ speaking: "server" }), env({ serverVoice: false, naturalVoice: false })).speaking, "local");
  // It's on this PC, so offline mode keeps it.
  assert.equal(chooseEngines(prefs({ speaking: "server" }), env({ serverVoice: true, offline: true })).speaking, "server");
  const p = decodePrefs({ [PREF_KEYS.speaking]: "server", [PREF_KEYS.serverUrl]: "http://127.0.0.1:8092", [PREF_KEYS.serverVoice]: "default" });
  assert.equal(p.speaking, "server");
  assert.equal(p.serverVoice, "default");
});

test("speed and voice settings are kept in range", () => {
  const p = decodePrefs({ [PREF_KEYS.naturalSpeed]: "9", [PREF_KEYS.naturalSid]: "-4" });
  assert.equal(p.naturalSpeed, 2);
  assert.equal(p.naturalSid, 3);
  assert.equal(decodePrefs({ [PREF_KEYS.naturalSpeed]: "0.1" }).naturalSpeed, 0.5);
});

test("settings are stored per device (never synced) and decode back", () => {
  for (const k of Object.values(PREF_KEYS)) assert.ok(k.startsWith("device.voice."), k);
  const p = decodePrefs({ [PREF_KEYS.enabled]: "1", [PREF_KEYS.wakePhrase]: "Jarvis", [PREF_KEYS.hearing]: "cloud", [PREF_KEYS.start]: "wake" });
  assert.equal(p.enabled, true);
  assert.equal(p.wakePhrase, "Jarvis");
  assert.equal(p.hearing, "cloud");
  assert.equal(p.start, "wake");
  // Unknown values fall back to safe defaults.
  const q = decodePrefs({ [PREF_KEYS.hearing]: "satellite", [PREF_KEYS.speaking]: "loud", [PREF_KEYS.wakePhrase]: "   " });
  assert.equal(q.hearing, "local");
  assert.equal(q.speaking, "server", "unknown values fall back to the free default (the local speech server)");
  assert.equal(q.wakePhrase, "Hey Argus");
});

test("offline mode forces every stage local", () => {
  const e = chooseEngines(prefs({ start: "wake", hearing: "cloud", understanding: "cloud", speaking: "cloud" }), env({ offline: true }));
  assert.equal(e.hearing, "local");
  assert.equal(e.understanding?.engine, "local");
  assert.equal(e.speaking, "local");
  assert.ok(e.wake);
  assert.ok(e.notes.some((n) => /offline/i.test(n)));
});

test("the wake phrase is only ever heard locally", () => {
  assert.equal(chooseEngines(prefs({ start: "wake", hearing: "cloud" }), env()).wake, true);
  const noLocal = chooseEngines(prefs({ start: "wake", hearing: "cloud" }), env({ localHearing: false }));
  assert.equal(noLocal.wake, false, "no local speech server: no wake phrase, never cloud");
  assert.equal(noLocal.hotkey, true);
  assert.equal(noLocal.hearing, "cloud", "cloud hearing still works after the hotkey");
  assert.ok(noLocal.notes.some((n) => /hotkey/i.test(n)));
});

test("cloud hearing needs a key and is never picked silently instead of local", () => {
  assert.equal(chooseEngines(prefs({ hearing: "cloud" }), env()).hearing, "cloud");
  assert.equal(chooseEngines(prefs({ hearing: "cloud" }), env({ openaiKey: false })).hearing, "local");
  const none = chooseEngines(prefs({ hearing: "local" }), env({ localHearing: false }));
  assert.equal(none.hearing, null, "local chosen but missing: no hearing, no silent cloud");
  assert.ok(none.notes.length > 0);
});

test("understanding uses the chosen AI, and 'off' means commands only", () => {
  assert.deepEqual(chooseEngines(prefs({ understanding: "cloud", cloudModel: "openai::gpt-4o-mini" }), env()).understanding, { engine: "cloud", model: "openai::gpt-4o-mini" });
  assert.deepEqual(chooseEngines(prefs({ understanding: "local", localModel: "" }), env()).understanding, { engine: "local", model: "auto" });
  assert.equal(chooseEngines(prefs({ understanding: "off" }), env()).understanding, null);
  // Cloud chosen without a model: no AI step (and a note), rather than a guess.
  const noModel = chooseEngines(prefs({ understanding: "cloud", cloudModel: "" }), env());
  assert.equal(noModel.understanding, null);
  assert.ok(noModel.notes.length > 0);
});

test("cloud voices need their key; otherwise this computer's voices", () => {
  assert.equal(chooseEngines(prefs({ speaking: "cloud", cloudVoice: "elevenlabs" }), env()).speaking, "cloud");
  assert.equal(chooseEngines(prefs({ speaking: "cloud", cloudVoice: "elevenlabs" }), env({ elevenlabsKey: false })).speaking, "local");
  assert.equal(chooseEngines(prefs({ speaking: "cloud", cloudVoice: "openai" }), env({ openaiKey: false })).speaking, "local");
  assert.equal(chooseEngines(prefs({ speaking: "off" }), env()).speaking, "off");
});

test("disabled voice control turns everything off", () => {
  const e = chooseEngines({ ...DEFAULT_PREFS, enabled: false }, env());
  assert.equal(e.wake, false);
  assert.equal(e.hotkey, false);
});

test("hotkeys parse and match key events", () => {
  const k = parseHotkey("Ctrl+Shift+Space");
  assert.deepEqual(k, { ctrl: true, shift: true, alt: false, meta: false, key: "space" });
  assert.ok(hotkeyMatches(k, { ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, key: " ", code: "Space" }));
  assert.ok(!hotkeyMatches(k, { ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, key: " ", code: "Space" }));
  const f = parseHotkey("alt+v");
  assert.ok(hotkeyMatches(f, { ctrlKey: false, shiftKey: false, altKey: true, metaKey: false, key: "v", code: "KeyV" }));
  assert.ok(hotkeyMatches(parseHotkey("F9"), { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, key: "F9", code: "F9" }));
  assert.equal(parseHotkey(""), null);
  assert.equal(parseHotkey("Ctrl+"), null);
});
