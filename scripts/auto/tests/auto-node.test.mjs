// node:test checks for the Node helpers in scripts/auto (run: node --test scripts/auto/tests/).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { safeSettings, FORCED } from "../sqlite-tool.mjs";
import { validateScenario, realErrors, STEP_TYPES } from "../cdp-check.mjs";
import { retryPlan, FLAKY } from "../run-ui-tests.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const scenario = (n) => JSON.parse(fs.readFileSync(path.join(here, "..", "scenarios", n), "utf8"));

test("safeSettings keeps looks and drops secrets, accounts, paths and device switches", () => {
  const rows = [
    ["theme", "slate"], ["ui.advancedMode", "1"], ["companion.persona", "argus"],
    ["provider.anthropic.apiKey", "x"], ["github.token", "x"], ["auth.session", "x"], ["sync.vaultKey", "x"],
    ["profile.email", "x"], ["notes.folder", "x"], ["device.voice.wakeEnabled", "1"], ["camera.enabled", "1"],
    ["engine.autostart", "1"], ["device.voice.serverUrl", "http://127.0.0.1:8095"],
    ["harmless.name", "sk-ant-api03-zzz"], ["harmless.path", "D:\\stuff"], ["mail", "me@example.invalid"], ["blob", "x".repeat(5000)],
  ].map(([key, value]) => ({ key, value }));
  const s = safeSettings(rows);
  assert.equal(s.theme, "slate");
  assert.equal(s["ui.advancedMode"], "1");
  assert.equal(s["companion.persona"], "argus");
  for (const k of ["provider.anthropic.apiKey", "github.token", "auth.session", "sync.vaultKey", "profile.email", "notes.folder", "device.voice.wakeEnabled", "camera.enabled", "engine.autostart", "device.voice.serverUrl", "harmless.name", "harmless.path", "mail", "blob"]) {
    assert.equal(k in s, false, k);
  }
  for (const [k, v] of Object.entries(FORCED)) assert.equal(s[k], v);
});

test("the shipped scenarios are valid", () => {
  for (const n of ["livecheck.json", "lab-scenarios.json"]) assert.deepEqual(validateScenario(scenario(n)), [], n);
});

test("the live check covers the install bar", () => {
  const s = scenario("livecheck.json");
  const types = s.steps.map((x) => x.type);
  assert.equal(types[0], "waitPage");
  for (const t of ["listeners", "invoke", "noConsoleErrors", "eval"]) assert.ok(types.includes(t), t);
  assert.ok(s.steps.some((x) => x.cmd === "settings_get_all"));
  assert.ok(s.steps.every((x) => !x.soft), "no soft steps in the install bar");
});

test("the Lab suite opens every hub and runs typed voice commands", () => {
  const s = scenario("lab-scenarios.json");
  const pages = s.steps.filter((x) => x.type === "navigate").map((x) => x.page);
  for (const p of ["overview", "chat", "companion", "camera", "code", "notes", "models", "downloads", "settings"]) assert.ok(pages.includes(p), p);
  const said = s.steps.filter((x) => x.type === "voice").map((x) => x.text);
  assert.deepEqual(said, ["what time is it", "open the notes page"]);
  assert.ok(s.steps.some((x) => x.type === "speakToFile"));
});

test("validateScenario catches mistakes", () => {
  assert.ok(validateScenario({ steps: [] }).length);
  assert.ok(validateScenario({ steps: [{ type: "fly" }] }).length);
  assert.ok(validateScenario({ steps: [{ type: "eval" }] }).length);
  assert.ok(validateScenario({ steps: [{ type: "waitPage" }], ignoreConsole: ["("] }).length);
  assert.ok(STEP_TYPES.includes("speakToFile"));
});

test("realErrors drops ignored console lines", () => {
  const errs = ["Failed to load resource: net::ERR_CONNECTION_REFUSED", "TypeError: x is undefined"];
  assert.deepEqual(realErrors(errs, ["net::ERR_CONNECTION_REFUSED"]), ["TypeError: x is undefined"]);
});

test("retryPlan retries only when every failure is a known flaky file", () => {
  assert.deepEqual(retryPlan([]), { retry: [], hard: [] });
  const flaky = path.join("tests", "ui", "companionChatScreen.test.mjs");
  const real = path.join("tests", "ui", "notesScreen.test.mjs");
  assert.deepEqual(retryPlan([flaky]).retry, [flaky]);
  assert.deepEqual(retryPlan([flaky, real]), { retry: [], hard: [real] });
  assert.ok(FLAKY.includes("companionChatScreen"));
});
