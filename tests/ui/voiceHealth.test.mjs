// Voice extras: service lights with Start buttons, one Fix-it button, warnings in the panel, and the start-up
// self-check (mic, hearing, speaking). Fake services only. Run: node --test tests/ui
import { test } from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { checkHealth, fixAll, lastHealth, needsRecheck, preferredMeaning, providerOf, RECHECK_MS, selfCheck, startPlan, warnings } from "../../src/lib/voice/v3/health.ts";

function fakes(state = {}) {
  const s = { lmstudio: true, embed: true, parakeet: true, whisper: true, orpheus: false, ...state };
  const started = [];
  return {
    s, started,
    deps: {
      services: async () => [{ key: "lmstudio", running: s.lmstudio }, { key: "clone-api", running: s.orpheus, canStart: true }, { key: "whisper-server", running: s.whisper }],
      hearing: async () => ({ parakeet: s.parakeet, whisper: s.whisper }),
      embedOk: async () => s.lmstudio && s.embed,
      start: async (key) => {
        started.push(key);
        if (key === "lmstudio") s.lmstudio = true;
        if (key === "hearing") (s.parakeet = true), (s.whisper = true);
        if (key === "orpheus") s.orpheus = true;
      },
    },
  };
}

test("five lights, each up or down", async () => {
  const f = fakes();
  const l = await checkHealth(f.deps);
  assert.deepEqual(l.map((x) => [x.key, x.up]), [["home", true], ["meaning", true], ["parakeet", true], ["whisper", true], ["orpheus", false]]);
  assert.equal(lastHealth().length, 5, "kept for the panel's warnings");
});

test("Fix-it starts only what is down, LM Studio before the meaning model", async () => {
  const f = fakes({ lmstudio: false, parakeet: false, whisper: false });
  const l = await checkHealth(f.deps);
  const after = await fixAll(l, f.deps);
  assert.deepEqual(f.started, ["lmstudio", "hearing", "orpheus"], "hearing starts once for Parakeet and whisper");
  assert.ok(after.every((x) => x.up), JSON.stringify(after));
  const g = fakes();
  await fixAll(await checkHealth(g.deps), g.deps);
  assert.deepEqual(g.started, ["orpheus"]);
});

test("a service that can't start says so and the rest still start", async () => {
  const f = fakes({ lmstudio: false });
  f.deps.start = async (key) => {
    f.started.push(key);
    if (key === "lmstudio") throw new Error("LM Studio isn't installed");
  };
  const after = await fixAll(await checkHealth(f.deps), f.deps);
  assert.deepEqual(f.started, ["lmstudio", "orpheus"]);
  assert.match(after.find((x) => x.key === "home").note, /isn't installed/);
});

test("warnings in plain words", async () => {
  const off = await checkHealth(fakes({ embed: false }).deps);
  assert.deepEqual(warnings(off), ["The meaning model is off, so understanding is limited."]);
  const deaf = await checkHealth(fakes({ parakeet: false, whisper: false, lmstudio: false }).deps);
  const w = warnings(deaf);
  assert.ok(w.includes("Hearing on this PC is off, so spoken commands can't be heard."));
  assert.ok(w.includes("LM Studio is off, so the home AI and the meaning model can't help."));
  assert.deepEqual(warnings(await checkHealth(fakes().deps)), [], "the voice server being off is not a warning");
});

test("start-up self-check: mic, hearing and speaking, with a quiet result", async () => {
  const ok = await selfCheck({ mic: async () => true, hearing: async () => true, speaking: async () => true }, 5);
  assert.deepEqual([ok.ok, ok.at], [true, 5]);
  assert.match(ok.text, /all good/);
  const bad = await selfCheck({ mic: async () => false, hearing: async () => true, speaking: async () => { throw new Error("x"); } }, 5);
  assert.equal(bad.ok, false);
  assert.equal(bad.text, "Start-up check: no microphone found; speaking didn't work.");
});

test("the meaning model is kept warm and a sleeping one isn't called 'not running' (live 2026-12-25)", () => {
  const src = fs.readFileSync(new URL("../../src/lib/voice/v3/health.ts", import.meta.url), "utf8");
  assert.match(src, /KEEP_WARM_MS = 20 \* 60 \* 1000/, "under LM Studio's 60-minute auto-unload");
  assert.match(src, /keepMeaningWarm\(true\);/, "starts with the start-up check");
  assert.match(src, /pingMeaning\(\)\.then\(\(ok\) => ok \|\| new Promise/, "a failed first try wakes it and asks again");
});

test("the lights are checked again every minute while one is down, so a stale 'LM Studio is off' clears", () => {
  assert.equal(RECHECK_MS, 60000);
  assert.equal(needsRecheck([{ key: "lmstudio", name: "LM Studio", up: false }]), true);
  assert.equal(needsRecheck([{ key: "lmstudio", name: "LM Studio", up: true }, { key: "whisper", name: "w", up: true }]), false);
  assert.equal(needsRecheck([]), false);
});

// Owner, 2026-12-28: "LM Studio is off, so the home AI and the meaning model can't help" while the home AI was Ollama.
function ollamaFakes(state = {}, raw = { "device.voice.localModel": "ollama::qwen3:4b", "device.voice.meaningModel": "ollama::nomic-embed-text" }) {
  const s = { lmstudio: false, ollama: true, embed: true, parakeet: true, whisper: true, orpheus: true, ...state };
  const started = [];
  return {
    s, started,
    deps: {
      services: async () => [{ key: "lmstudio", running: s.lmstudio }, { key: "clone-api", running: s.orpheus }, { key: "whisper-server", running: s.whisper }],
      hearing: async () => ({ parakeet: s.parakeet, whisper: s.whisper }),
      embedOk: async () => (raw["device.voice.meaningModel"]?.startsWith("ollama::") ? s.ollama : s.lmstudio) && s.embed,
      settings: async () => raw,
      providerUp: async (id) => (id === "ollama" ? s.ollama : id === "auto" ? s.ollama || s.lmstudio : false),
      start: async (key) => {
        started.push(key);
        if (key === "ollama") s.ollama = true;
        if (key === "lmstudio") s.lmstudio = true;
      },
    },
  };
}

test("the lights follow the configured providers: Ollama up and LM Studio off is all good", async () => {
  const l = await checkHealth(ollamaFakes().deps);
  assert.deepEqual(l.slice(0, 2).map((x) => [x.key, x.up, x.host, x.name]), [["home", true, "ollama", "Ollama (home AI)"], ["meaning", true, "ollama", "Meaning model (Ollama)"]]);
  assert.deepEqual(warnings(l), [], "LM Studio isn't used, so it isn't mentioned");
});

test("Ollama off: the warning names Ollama, and Fix it starts Ollama (once) instead of LM Studio", async () => {
  const f = ollamaFakes({ ollama: false });
  const l = await checkHealth(f.deps);
  assert.deepEqual(warnings(l), ["Ollama is off, so the home AI and the meaning model can't help."]);
  assert.deepEqual(startPlan(l).map((x) => x.key), ["ollama"]);
  const after = await fixAll(l, f.deps);
  assert.deepEqual(f.started, ["ollama"]);
  assert.ok(after.every((x) => x.up));
});

test("mixed providers: the home AI on Ollama, the meaning model in LM Studio", async () => {
  const f = ollamaFakes({}, { "device.voice.localModel": "ollama::qwen3:4b" });
  const l = await checkHealth(f.deps);
  assert.equal(l.find((x) => x.key === "meaning").host, "lmstudio");
  assert.deepEqual(warnings(l), ["LM Studio is off, so the meaning model can't help."], "named only because the meaning model uses it");
  assert.deepEqual(startPlan(l).map((x) => x.key), ["lmstudio"]);
});

test("no home AI picked: 'auto' is up when any local one runs, and nothing is started for it", async () => {
  const f = ollamaFakes({ ollama: false }, { "device.voice.meaningModel": "ollama::nomic-embed-text" });
  const l = await checkHealth(f.deps);
  assert.equal(l[0].host, "auto");
  assert.equal(l[0].name, "Home AI");
  assert.ok(warnings(l).includes("No home AI is running, so harder commands can't get help."));
  assert.deepEqual(startPlan(l).map((x) => x.key), ["ollama"], "only the meaning model's Ollama");
});

test("model keys and the preferred meaning model", () => {
  assert.equal(providerOf("ollama::qwen3:4b"), "ollama");
  assert.equal(providerOf("lmstudio::qwen3.5-4b"), "lmstudio");
  assert.equal(providerOf(""), "auto");
  assert.equal(providerOf("auto"), "auto");
  assert.equal(preferredMeaning("", ["qwen3:4b", "nomic-embed-text:latest"]), "ollama::nomic-embed-text");
  assert.equal(preferredMeaning(undefined, ["nomic-embed-text"]), "ollama::nomic-embed-text");
  assert.equal(preferredMeaning("lmstudio::x", ["nomic-embed-text"]), null, "a chosen one stays");
  assert.equal(preferredMeaning("", ["qwen3:4b"]), null);
});
