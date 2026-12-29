// Fast Brain step 1, Task 0: a leading "Hey Argus" / "Argus" / "Hey Pal" comes off before any matching, so a command
// said with the name while Argus already listens still works. Run: node --test tests/ui/voiceAddress.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { addressNames, stripAddress } from "../../src/lib/voice/v3/address.ts";

const names = addressNames("Hey Argus");

test("the owner's examples", () => {
  assert.equal(stripAddress("Hey Argus, open Spotify", names), "open Spotify");
  assert.equal(stripAddress("Argus open notepad and spotify", names), "open notepad and spotify");
  assert.equal(stripAddress("argus", names), "");
  assert.equal(stripAddress("Argus.", names), "");
  assert.equal(stripAddress("Hey Pal, what's new?", names), "what's new?");
  assert.equal(stripAddress("I like Argus", names), "I like Argus");
});

test("fillers, greetings, repeats and how speech engines write the name", () => {
  assert.equal(stripAddress("Um, hey Argus, what's new", names), "what's new");
  assert.equal(stripAddress("ok argus stop listening", names), "stop listening");
  assert.equal(stripAddress("Hey Argus. Hey Argus, open Spotify.", names), "open Spotify.");
  assert.equal(stripAddress("Argos, what time is it", names), "what time is it");
  assert.equal(stripAddress("So open Spotify", names), "So open Spotify");
  assert.equal(stripAddress("hey there", names), "hey there");
});

test("the wake phrase's own name counts too", () => {
  const n = addressNames("Hey Omnex");
  assert.ok(n.includes("omnex") && n.includes("argus"));
  assert.equal(stripAddress("Hey Omnex open settings", n), "open settings");
  assert.equal(stripAddress("open Omnex settings", n), "open Omnex settings");
});
