// New PC setup: catalog additions, detection mapping, checklist states and actions, the pick per hardware
// tier, the recommended bundle and "Copy my setup" (never secrets). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUNDLES, getAction, INSTALLS } from "../../src/lib/installCatalog.ts";
import { SETUP_ITEMS } from "../../src/lib/installCatalogSetup.ts";
import {
  actionFor, checklist, driverFor, exportSetup, GROUPS, looksSecret, missingHere, nextSteps, PARTS, parseSetup, recommendedBundle, rowState,
  safeSettings, summary, tierOf, TIERS, visibleParts,
} from "../../src/lib/pcSetup.ts";
import { bundleRequest, pickerHint, readBundleRequest } from "../../src/lib/setupHints.ts";

const rs = (p) => readFileSync(new URL(`../../src-tauri/src/${p}`, import.meta.url), "utf8");
const installsRs = rs("installs.rs");
const npmRs = rs("installs/npm.rs");
const pages = new Map([...installsRs.matchAll(/"([a-z0-9-]+)" => "(https:\/\/[^"]+)"/g)].map((m) => [m[1], m[2]]));

const GB = 1024 ** 3;
const hw = (vramMb, ramGb, brand = "nvidia", unified = false) => ({ gpu: "Card", brand, vramMb, unified, ramBytes: ramGb * GB });
const st = (installed, running = null) => ({ installed, running, applies: true });
const allMissing = () => Object.fromEntries(INSTALLS.map((i) => [i.id, st(false)]));

test("catalog: the new items are in Installs with official pages, and npm tools name current packages", () => {
  const ids = SETUP_ITEMS.map((i) => i.id);
  assert.deepEqual(ids, ["opencode", "pi", "gemini-cli", "gpu-nvidia", "gpu-amd"]);
  for (const i of SETUP_ITEMS) {
    assert.ok(INSTALLS.some((x) => x.id === i.id), i.id);
    assert.match(pages.get(i.id) ?? "", /^https:\/\/(opencode\.ai|github\.com|www\.nvidia\.com|www\.amd\.com)\//, i.id);
    assert.ok(i.about.length > 40 && i.steps.length >= 2, i.id);
  }
  assert.equal(new Set(INSTALLS.map((i) => i.id)).size, INSTALLS.length, "ids are unique");
  // Each npm item's packages match the Rust list exactly (the only names Omnex runs).
  for (const i of INSTALLS.filter((x) => x.npm)) {
    const block = npmRs.match(new RegExp(`id: "${i.id}"[^\\n]*packages: &\\[([^\\]]+)\\]`));
    assert.ok(block, `${i.id} is in npm.rs`);
    assert.deepEqual([...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]), i.npm.split(" "), i.id);
    assert.equal(getAction(i), "npm", i.id);
    assert.ok(i.needs?.includes("node"), `${i.id} needs Node.js`);
  }
  assert.equal(INSTALLS.find((i) => i.id === "opencode").npm, "@opencode/cli");
  assert.ok(!JSON.stringify(INSTALLS).includes("npm install -g opencode-ai"), "the retired OpenCode name is gone");
  assert.equal(getAction(INSTALLS.find((i) => i.id === "gpu-amd")), "site");
});

test("catalog: detection covers the new items, and the essentials bundle lists real items", () => {
  for (const id of ["opencode", "gemini-cli", "pi"]) assert.match(installsRs, new RegExp(`npm_tool\\("${id}"\\)`));
  for (const id of ["gpu-nvidia", "gpu-amd"]) assert.match(installsRs, new RegExp(`gpu_driver\\("${id}"\\)`));
  const b = BUNDLES.find((x) => x.id === "pc-essentials");
  assert.ok(b && b.items.every((id) => INSTALLS.some((i) => i.id === id)));
});

test("rows follow the recommended order, eight groups, every part points at a real install or check", () => {
  assert.deepEqual(GROUPS.map((g) => g.id), ["basics", "accounts", "localai", "voice", "companion", "code", "sync", "extras"]);
  for (const p of PARTS) assert.ok(p.special || INSTALLS.some((i) => i.id === p.install), p.id);
  const rows = checklist({ platform: "windows", status: allMissing(), hardware: hw(8176, 16), engines: [], camera: { have: 0, total: 4 }, speechRunning: false });
  const order = rows.map((r) => GROUPS.findIndex((g) => g.id === r.part.group));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(rows[0].part.id, "webview2");
});

test("states: Ready, Missing, Optional, Not running and Checking", () => {
  const f = { platform: "windows", status: { ...allMissing(), lmstudio: st(true, false), git: st(true), ollama: st(false), "omnex-mobile": st(null), "voice-kokoro-small": st(true) } };
  const part = (id) => PARTS.find((p) => p.id === id);
  assert.equal(rowState(part("lmstudio"), f), "off", "installed, server not running");
  assert.equal(rowState(part("git"), f), "ready");
  assert.equal(rowState(part("node"), f), "missing", "recommended and absent");
  assert.equal(rowState(part("ollama"), f), "optional", "optional and absent");
  assert.equal(rowState(part("omnex-mobile"), f), "optional", "this PC can't tell");
  assert.equal(rowState(part("voice-kokoro"), f), "ready", "the smaller voices count");
  assert.equal(rowState(part("git"), { platform: "windows" }), "checking");
  assert.equal(rowState(part("camera-models"), { ...f, camera: { have: 4, total: 4 } }), "ready");
  assert.equal(rowState(part("camera-models"), { ...f, camera: { have: 2, total: 4 } }), "missing");
  assert.equal(rowState(part("home-model"), { ...f, engines: [{ label: "LM Studio", models: ["qwen3-8b"] }] }), "ready");
  assert.equal(rowState(part("home-model"), { ...f, engines: [{ label: "LM Studio", models: [] }] }), "missing");
  // The speech server: running, installed but stopped, or not installed.
  assert.equal(rowState(part("speech-server"), { ...f, speechRunning: true }), "ready");
  assert.equal(rowState(part("speech-server"), { ...f, speechRunning: false }), "missing");
  const withWhisper = { ...f, status: { ...f.status, "whisper-cpp": st(true), "whisper-base-en": st(true) }, speechRunning: false };
  assert.equal(rowState(part("speech-server"), withWhisper), "off");
});

test("actions: install, npm, Node first, driver page, wizard, start speech, camera download, open when ready", () => {
  const part = (id) => PARTS.find((p) => p.id === id);
  const f = { platform: "windows", status: allMissing(), hardware: hw(12288, 32, "amd") };
  assert.deepEqual(actionFor(part("lmstudio"), "missing", f), { kind: "install", label: "Install", target: "lmstudio" });
  assert.deepEqual(actionFor(part("opencode"), "optional", f), { kind: "install", label: "Install Node.js first", target: "node" });
  const withNode = { ...f, status: { ...f.status, node: st(true) } };
  assert.deepEqual(actionFor(part("opencode"), "optional", withNode), { kind: "npm", label: "Install", target: "opencode" });
  assert.deepEqual(actionFor(part("gpu-driver"), "optional", f), { kind: "site", label: "Open driver page", target: "gpu-amd" });
  assert.equal(actionFor(part("home-model"), "missing", f).kind, "wizard");
  assert.equal(actionFor(part("speech-server"), "off", f).kind, "speech");
  assert.deepEqual(actionFor(part("speech-server"), "missing", f), { kind: "install", label: "Install whisper.cpp first", target: "whisper-cpp" });
  assert.equal(actionFor(part("camera-models"), "missing", f).kind, "camera");
  assert.deepEqual(actionFor(part("git"), "ready", f), { kind: "page", label: "Open", target: "code" });
  assert.equal(actionFor(part("tailscale"), "off", f).target, "server");
});

test("rows that don't apply are left out: drivers by card brand, Mac-only and Windows-only items", () => {
  const ids = (f) => visibleParts(f).map((p) => p.id);
  assert.ok(ids({ platform: "windows", hardware: hw(8176, 16, "nvidia") }).includes("gpu-driver"));
  assert.ok(!ids({ platform: "windows", hardware: hw(null, 16, "") }).includes("gpu-driver"), "no card, no driver link");
  assert.ok(!ids({ platform: "mac", hardware: hw(null, 16, "apple", true) }).includes("gpu-driver"));
  assert.ok(!ids({ platform: "mac" }).includes("webview2"), "WebView2 is Windows only");
  assert.ok(!ids({ platform: "windows", status: { ...allMissing(), docker: { installed: false, running: null, applies: false } } }).includes("docker"));
  assert.equal(driverFor(hw(8176, 16, "AMD")), "gpu-amd");
});

test("summary and next steps count what's needed and list missing before not running", () => {
  const rows = checklist({ platform: "windows", status: { ...allMissing(), webview2: st(true), lmstudio: st(true, false) }, hardware: hw(8176, 16), engines: [], camera: { have: 4, total: 4 }, speechRunning: false });
  const s = summary(rows);
  assert.equal(s.total, rows.length);
  assert.ok(s.ready >= 2 && s.missing > 0 && s.off === 1);
  assert.ok(s.pct > 0 && s.pct < 100);
  const next = nextSteps(rows, 50);
  assert.ok(next.findIndex((r) => r.state === "off") > next.findLastIndex((r) => r.state === "missing"));
});

test("hardware tiers: minimum, good, best (and Apple silicon by RAM)", () => {
  assert.equal(tierOf(null), "minimum");
  assert.equal(tierOf(hw(null, 32, "")), "minimum", "no graphics card");
  assert.equal(tierOf(hw(4096, 16)), "minimum", "4 GB card");
  assert.equal(tierOf(hw(8176, 8)), "minimum", "8 GB RAM");
  assert.equal(tierOf(hw(8176, 15.9)), "good", "8 GB card, 16 GB RAM as reported");
  assert.equal(tierOf(hw(12282, 31.9)), "best");
  assert.equal(tierOf(hw(24564, 16)), "good", "big card, 16 GB RAM");
  assert.equal(tierOf(hw(null, 16, "apple", true)), "good");
  assert.equal(tierOf(hw(null, 36, "apple", true)), "best");
});

test("recommended picks per tier and the bundle request the Installs page reads", () => {
  assert.ok(TIERS.minimum.picks.includes("voice-kokoro-small") && !TIERS.minimum.picks.includes("voice-kokoro"));
  assert.ok(TIERS.good.picks.includes("voice-kokoro") && TIERS.good.picks.includes("voice-asr-live"));
  assert.match(TIERS.good.model, /8B/);
  for (const t of Object.values(TIERS)) assert.ok(t.picks.every((id) => INSTALLS.some((i) => i.id === id)));
  const min = recommendedBundle("minimum");
  assert.deepEqual(min.untick.sort(), ["voice-asr-live", "voice-kokoro"]);
  assert.deepEqual(recommendedBundle("best").untick, ["voice-kokoro-small"]);
  const raw = bundleRequest(min.id, min.untick);
  assert.deepEqual(readBundleRequest(raw), { id: "pc-essentials", untick: min.untick });
  assert.equal(readBundleRequest("not json"), null);
  assert.equal(readBundleRequest(JSON.stringify({ id: "../x" })), null);
  assert.deepEqual(readBundleRequest(JSON.stringify({ id: "pc-essentials", untick: ["ok", "<script>"] })).untick, ["ok"]);
});

test("Copy my setup: items and look settings only, never keys, tokens, emails, addresses or paths", () => {
  const rows = checklist({ platform: "windows", status: { ...allMissing(), git: st(true), lmstudio: st(true, false) }, hardware: hw(8176, 16), engines: [], camera: null, speechRunning: false });
  const settings = {
    theme: "linear", themeVariant: "graphite", advancedMode: true, codeLook: 7, menuOrder: '["chat","code"]',
    apiKey: "sk-ant-abc123", githubToken: "ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", email: "me@example.com", serverUrl: "https://my-pc.tail1234.ts.net:8443",
    budgetMonthlyUsd: "5", activeProject: "default", lastSeenVersion: "5.12.0",
    // An allowed key whose value looks like a secret is dropped too.
    shellMenu: "eyJhbGciOiJIUzI1NiJ9.payload.sig",
  };
  const file = exportSetup(rows, settings, new Date("2026-12-26T10:00:00Z"), "windows");
  assert.deepEqual(file.items, ["git", "lmstudio"]);
  assert.deepEqual(Object.keys(file.settings).sort(), ["advancedMode", "codeLook", "menuOrder", "theme", "themeVariant"]);
  const text = JSON.stringify(file);
  for (const bad of ["sk-", "ghp_", "@", "ts.net", "https://", "eyJ", "5.12.0"]) assert.ok(!text.includes(bad), bad);
  assert.equal(file.made, "2026-12-26");
  // Import re-checks everything: unknown items and smuggled settings are dropped.
  const evil = JSON.stringify({ ...file, items: ["git", "rm -rf", "node"], settings: { ...file.settings, apiKey: "sk-1", theme: "C:\\Users\\me\\x" } });
  const back = parseSetup(evil);
  assert.ok(back.ok);
  assert.deepEqual(back.file.items, ["git", "node"]);
  assert.ok(!("apiKey" in back.file.settings) && !("theme" in back.file.settings));
  assert.equal(parseSetup("hello").ok, false);
  assert.equal(parseSetup(JSON.stringify({ kind: "other" })).ok, false);
  // What the other PC had that this one doesn't.
  assert.deepEqual(missingHere(back.file, rows).map((r) => r.part.id), ["node"]);
  assert.ok(looksSecret("me@example.com") && looksSecret("100.64.1.2") && looksSecret("C:\\Users\\x") && !looksSecret("graphite"));
  assert.deepEqual(safeSettings({ reduceMotion: false, introVolume: 0.5 }), { reduceMotion: false });
});

test("the model picker points a new user at New PC setup instead of a raw connection error", () => {
  assert.match(pickerHint({ id: "lmstudio", kind: "local", detail: "error sending request: connection refused" }), /LM Studio isn't running here · install or start it in Installs → New PC setup/);
  assert.match(pickerHint({ id: "ollama", kind: "local", detail: "" }), /Ollama/);
  assert.equal(pickerHint({ id: "lmstudio", kind: "local", detail: "Model is loading" }), "Model is loading");
  assert.equal(pickerHint({ id: "anthropic", kind: "cloud", detail: "Add an API key" }), "Add an API key");
});

test("speech errors and the voice page send a new user to New PC setup", () => {
  assert.match(rs("speech.rs"), /Open Installs → New PC setup to install whisper\.cpp and its base\.en model/);
  const voice = readFileSync(new URL("../../src/pages/VoicePage.tsx", import.meta.url), "utf8");
  assert.match(voice, /onSetup=\{\(\) => window\.dispatchEvent\(new CustomEvent\("omnex:navigate", \{ detail: "pcsetup" \}\)\)\}/);
});
