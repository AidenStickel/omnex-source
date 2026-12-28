// Voice fixes 2026-12-28 (owner: "the voice not completely saying everything and cutting off message early or
// saying gibberish at end"): a main-voice line the server marks for the quick voice is said with Kokoro instead,
// and Kokoro gets the whole reply ahead so it learns its new words at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUICK_VOICE_MARK, wantsQuickVoice } from "../../src/lib/voice/text.ts";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the quick-voice mark matches the Rust side", () => {
  assert.equal(QUICK_VOICE_MARK, "[quick voice]");
  assert.match(read("src-tauri/src/voice.rs"), /pub const QUICK_VOICE: &str = "\[quick voice\]";/);
});

test("only errors carrying the mark hand the line to the quick voice", () => {
  assert.equal(wantsQuickVoice("[quick voice] the main voice's take failed its check (extra speech (1 words))"), true);
  assert.equal(wantsQuickVoice(new Error("[quick voice] a short line the reply cache doesn't have")), true);
  assert.equal(wantsQuickVoice({ message: "[quick voice] x" }), true);
  assert.equal(wantsQuickVoice("The speech server at http://127.0.0.1:8095 didn't answer."), false);
  assert.equal(wantsQuickVoice(undefined), false);
  assert.equal(wantsQuickVoice(null), false);
});

test("the speaker asks the server to check lines and falls back per line", () => {
  const src = read("src/lib/voice/v3/speaker.ts");
  assert.match(src, /checked = !!env\.naturalVoice/, "checks only when the quick voice can stand in");
  assert.match(src, /"voice_speak_server", \{[^}]*checked \}/);
  assert.match(src, /wantsQuickVoice\(e\)/);
  assert.equal((src.match(/this\.serverSynth\(s, tone\)/g) || []).length, 2, "replies and lesson lines both");
  assert.match(src, /standIns\.delete\(url\)/, "stand-ins are not cached as the main voice");
});

test("the short lines that failed most are warm in the quick voice", () => {
  const src = read("src/lib/voice/v3/speaker.ts");
  for (const s of ["Okay.", "Opened.", "Got it.", "Sure."]) assert.ok(src.includes(`"${s}"`), s);
});

test("Kokoro gets the whole reply with its first sentence", () => {
  const src = read("src/lib/voice/v3/speaker.ts");
  assert.match(src, /"voice_tts_local", \{ text: s, sid: quickSid, speed: prefs\.naturalSpeed, ahead: a \}/);
  assert.match(read("src-tauri/src/voice_tts.rs"), /pub async fn voice_tts_local\(app: AppHandle, text: String, sid: u32, speed: f64, ahead: Option<String>\)/);
});
