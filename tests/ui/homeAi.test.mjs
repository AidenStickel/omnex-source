// Code with the home AI (N181): the Cloud / Home switch helpers. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLine, fillPreset, HOME_AI_PRESET, otherPlace, placeName, placeOf, startDecision } from "../../src/lib/homeAi.ts";

const ready = { state: "ready", message: "The home AI is ready.", models: ["qwen3-coder-30b"], url: "http://127.0.0.1:8080", go: "go" };
const loading = { state: "loading", message: "The home model is still loading.", models: [], url: "http://127.0.0.1:8080", go: "warn", warning: "The home model is still loading. Wait a moment, then try again." };
const missing = { state: "missing", message: "Nothing answers at http://127.0.0.1:8080. Start the home AI server.", models: [], url: "http://127.0.0.1:8080", go: "stop", warning: "Nothing answers at http://127.0.0.1:8080. Start the home AI server." };

test("every session shows Home or Cloud; old sessions are Cloud", () => {
  assert.equal(placeName(placeOf({ place: "home" })), "Home");
  assert.equal(placeName(placeOf({ place: "" })), "Cloud");
  assert.equal(placeName(placeOf({})), "Cloud");
  assert.equal(otherPlace("home"), "cloud");
  assert.equal(otherPlace("cloud"), "home");
});

test("the Home AI preset fills the values; the model comes from the server's list and stays editable", () => {
  assert.deepEqual(HOME_AI_PRESET, { baseUrl: "http://127.0.0.1:8080", model: "", effort: "medium" });
  assert.deepEqual(fillPreset(null, ["qwen3-coder-30b", "gemma"]), { baseUrl: "http://127.0.0.1:8080", model: "qwen3-coder-30b", effort: "medium" });
  assert.deepEqual(fillPreset({ baseUrl: "http://192.168.1.5:9000/", model: " mine ", effort: "HIGH" }, ["qwen3-coder-30b"]), { baseUrl: "http://192.168.1.5:9000", model: "mine", effort: "high" });
  assert.equal(fillPreset({ effort: "turbo" }).effort, "medium");
});

test("a missing server stops the start with its warning; a loading one asks once, then starts anyway", () => {
  assert.equal(startDecision(missing, false), "stop");
  assert.equal(startDecision(missing, true), "stop");
  assert.equal(startDecision(loading, false), "ask");
  assert.equal(startDecision(loading, true), "force");
  assert.equal(startDecision(ready, false), "go");
  assert.deepEqual(checkLine(missing), { tone: "err", text: missing.warning });
  assert.equal(checkLine(loading).tone, "warn");
  assert.match(checkLine(ready).text, /ready\. Models: qwen3-coder-30b/);
  assert.equal(checkLine(null).tone, "muted");
});

test("a Home session shows the home model's name, not Claude Code (owner, 2026-12-28)", async () => {
  const { homeAgentName, HOME_AGENT_TITLE } = await import("../../src/lib/homeAi.ts");
  assert.equal(homeAgentName({ place: "home", homeAi: { baseUrl: "http://127.0.0.1:11434", model: "qwen4:35b-a3b", effort: "medium" } }), "qwen4:35b-a3b");
  assert.equal(homeAgentName({ place: "home", homeAi: null }), "Home AI");
  assert.equal(homeAgentName({ place: "cloud" }), null);
  assert.equal(homeAgentName({}), null);
  assert.match(HOME_AGENT_TITLE, /home AI on this PC/);
});
