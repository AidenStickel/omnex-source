// Installs: local voice generation, purpose categories, model links, bundles and the voice lab.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUNDLES, CATEGORIES, INSTALLS, bundleItems, forPlatform, getAction, inCategory, modelsFor, sortRecommended } from "../../src/lib/installCatalog.ts";
import { downloadNote, labSummary, serverLine } from "../../src/lib/voiceLab.ts";

const rs = (p) => readFileSync(new URL(`../../src-tauri/src/${p}`, import.meta.url), "utf8");
const downloadsRs = rs("installs/downloads.rs");
const voiceTtsRs = rs("voice_tts.rs");
const installsRs = rs("installs.rs");

const VOICE = ["whisper-cpp", "whisper-base-en", "llama-cpp", "voice-runtime", "voice-kokoro", "voice-kokoro-small", "voice-asr-parakeet", "voice-asr-live", "orpheus-ft", "orpheus-pretrained", "snac-24khz", "chatterbox", "voicelab"];
const OTHERS = ["ffmpeg", "lmstudio", "uv", "rustdesk", "node", "python311"];
const LICENSES = ["MIT", "Apache-2.0", "CC-BY-4.0", "NVIDIA Open Model License", "AGPL-3.0", "MIT or Apache-2.0", "BSD-2-Clause", "Proprietary", "Free (proprietary)", "Your own scripts", "Python Software Foundation License", "GPL-2.0", "LGPL-2.1 or GPL"];

/** Verified downloads in Rust: `Item { id: "…", … files: &[ VFile { name, url, sha256, size } ] }`. */
function rustItems() {
  const items = new Map();
  for (const block of downloadsRs.split("    Item {").slice(1)) {
    const id = block.match(/id: "([^"]+)"/)?.[1];
    if (!id || id === "voice-test") continue;
    const files = [...block.matchAll(/url: "([^"]+)",\s*sha256: "([^"]+)",\s*size: ([\d_]+)/g)].map((m) => ({ url: m[1], sha256: m[2], size: Number(m[3].replace(/_/g, "")) }));
    items.set(id, files);
  }
  return items;
}

test("every voice tool the owner uses is in the Voice category with a license, size and plain description", () => {
  for (const id of [...VOICE, ...OTHERS]) assert.ok(INSTALLS.some((i) => i.id === id), `${id} is missing`);
  for (const id of VOICE) {
    const i = INSTALLS.find((x) => x.id === id);
    assert.equal(i.category, "voice", id);
    assert.ok(i.tagline && i.about && i.unlocks.length && i.steps.length, id);
    assert.ok(LICENSES.includes(i.license), `${id}: license ${i.license}`);
    assert.ok(i.id === "voicelab" || i.sizeBytes > 1_000_000, `${id}: size`);
  }
});

test("categories are the four purpose blocks and every item has one", () => {
  assert.deepEqual(CATEGORIES.map((c) => c.id), ["ai", "voice", "dev", "media"]);
  for (const c of CATEGORIES) assert.ok(c.title && c.hint);
  for (const i of INSTALLS) {
    assert.ok(["ai", "voice", "dev", "media"].includes(i.category), `${i.id}: ${i.category}`);
    assert.ok(["app", "model", "service"].includes(i.kind), `${i.id}: kind ${i.kind}`);
    assert.equal(typeof i.recommendedRank, "number", i.id);
    assert.equal(typeof i.free, "boolean", i.id);
    assert.equal(typeof i.openSource, "boolean", i.id);
    assert.equal(typeof i.needsAccount, "boolean", i.id);
    assert.equal(typeof i.costsMoney, "boolean", i.id);
    assert.ok(i.platforms.length && i.platforms.every((p) => ["windows", "mac", "android"].includes(p)), i.id);
    assert.ok(i.sizeBytes === undefined || (Number.isInteger(i.sizeBytes) && i.sizeBytes > 0), i.id);
    if (i.costsMoney) assert.equal(i.free, false, `${i.id} costs money, so it isn't free`);
  }
});

test("model files link to their tool and also show under AI & models", () => {
  const models = INSTALLS.filter((i) => i.kind === "model");
  assert.deepEqual(models.map((m) => m.id).sort(), ["orpheus-ft", "orpheus-pretrained", "snac-24khz", "voice-asr-live", "voice-asr-parakeet", "voice-kokoro", "voice-kokoro-small", "whisper-base-en"]);
  for (const m of models) {
    const tool = INSTALLS.find((i) => i.id === m.forTool);
    assert.ok(tool && tool.kind !== "model", `${m.id} → ${m.forTool}`);
    assert.ok(inCategory(m, "ai") && inCategory(m, m.category), m.id);
  }
  assert.deepEqual(modelsFor("whisper-cpp").map((m) => m.id), ["whisper-base-en"]);
  assert.deepEqual(modelsFor("llama-cpp").map((m) => m.id).sort(), ["orpheus-ft", "orpheus-pretrained"]);
  assert.ok(!inCategory(INSTALLS.find((i) => i.id === "llama-cpp"), "dev"));
});

test("recommended first: Orpheus above Chatterbox, whisper.cpp above its model, ties by name", () => {
  const order = sortRecommended(INSTALLS.filter((i) => inCategory(i, "voice"))).map((i) => i.id);
  const at = (id) => order.indexOf(id);
  assert.ok(at("orpheus-ft") < at("chatterbox"));
  assert.ok(at("whisper-cpp") < at("whisper-base-en"));
  assert.ok(at("voice-kokoro") < at("voice-kokoro-small"));
  const a = { id: "a", name: "B", recommendedRank: 5 }, b = { id: "b", name: "A", recommendedRank: 5 };
  assert.deepEqual(sortRecommended([a, b]).map((x) => x.id), ["b", "a"]);
});

test("only items for this computer are shown", () => {
  const win = forPlatform(INSTALLS, "windows").map((i) => i.id);
  const mac = forPlatform(INSTALLS, "mac").map((i) => i.id);
  assert.ok(win.includes("voicelab") && win.includes("llama-cpp") && !win.includes("xcode") && !win.includes("omnex-mobile"));
  assert.ok(mac.includes("xcode") && mac.includes("orpheus-ft") && !mac.includes("voicelab") && !mac.includes("visualstudio"));
});

test("paid or account items are marked", () => {
  const by = (id) => INSTALLS.find((i) => i.id === id);
  assert.ok(by("claude-cli").costsMoney && by("claude-cli").needsAccount);
  assert.ok(by("copilot-cli").costsMoney);
  assert.ok(by("tailscale").needsAccount && by("tailscale").free);
  for (const id of VOICE) assert.ok(by(id).free && !by(id).costsMoney && !by(id).needsAccount, id);
  for (const id of ["whisper-cpp", "llama-cpp", "orpheus-ft", "chatterbox", "rustdesk", "uv"]) assert.ok(by(id).openSource, id);
});

test("downloads match the verified Rust list: official https URLs, SHA-256 and sizes", () => {
  const items = rustItems();
  const downloads = INSTALLS.filter((i) => getAction(i) === "dialog" && items.has(i.id));
  assert.deepEqual(downloads.map((i) => i.id).sort(), [...items.keys()].sort(), "every Rust download is a catalog item that opens the install dialog");
  for (const [id, files] of items) {
    assert.ok(files.length, id);
    const total = files.reduce((n, f) => n + f.size, 0);
    assert.equal(INSTALLS.find((i) => i.id === id).sizeBytes, total, `${id}: catalog size is the download size`);
    for (const f of files) {
      assert.match(f.url, /^https:\/\/(github\.com\/(ggml-org|rustdesk)\/|huggingface\.co\/)/, f.url);
      assert.match(f.sha256, /^[0-9a-f]{64}$/, `${id} hash`);
      assert.ok(f.size > 1_000_000, `${id} size`);
    }
  }
  // The natural voice bundles keep their own GitHub downloads.
  for (const id of ["voice-runtime", "voice-kokoro", "voice-kokoro-small", "voice-asr-parakeet", "voice-asr-live"]) assert.ok(voiceTtsRs.includes(`id: "${id}"`), id);
});

test("guides and the voice lab never offer a one-click download", () => {
  const by = (id) => INSTALLS.find((i) => i.id === id);
  assert.equal(getAction(by("chatterbox")), "howto");
  assert.equal(getAction(by("orpheus-pretrained")), "howto");
  assert.equal(getAction(by("voicelab")), "status");
  assert.equal(getAction(by("omnex-mobile")), "site");
  assert.equal(getAction(by("orpheus-ft")), "dialog");
  assert.ok(!rustItems().has("chatterbox") && !rustItems().has("orpheus-pretrained") && !rustItems().has("voicelab"));
  assert.match(by("chatterbox").steps.join(" "), /3\.11/);
  assert.match(by("orpheus-pretrained").steps.join(" "), /convert_hf_to_gguf/);
  for (const id of ["chatterbox", "orpheus-pretrained", "voicelab", "uv", "rustdesk"]) assert.match(installsRs, new RegExp(`"${id}" => "https://`), id);
});

test("bundles list real items and install in order", () => {
  assert.deepEqual(BUNDLES.map((b) => b.id), ["local-voice", "local-ai", "pc-essentials", "game-dev"]);
  for (const b of BUNDLES) {
    assert.ok(b.name && b.about && b.items.length >= 2, b.id);
    assert.equal(bundleItems(b).length, b.items.length, `${b.id} lists only catalog items`);
  }
  const voice = BUNDLES[0].items;
  for (const id of ["whisper-cpp", "whisper-base-en", "llama-cpp", "orpheus-ft", "orpheus-pretrained", "snac-24khz", "voice-runtime", "voice-kokoro", "ffmpeg"]) assert.ok(voice.includes(id), id);
  assert.ok(voice.indexOf("llama-cpp") < voice.indexOf("orpheus-ft"), "the tool before its model");
  assert.ok(BUNDLES[1].items.includes("lmstudio") && BUNDLES[1].items.includes("llama-cpp"));
  assert.ok(["godot", "git", "vscode"].every((id) => BUNDLES[3].items.includes(id)));
});

test("voice lab lines read plainly", () => {
  const s = (o) => ({ key: "k", name: "Orpheus speech API", port: 8091, running: false, script: "x.cmd", startedByOmnex: false, canStart: true, canStop: false, waitingFor: [], ...o });
  assert.deepEqual(serverLine(s({ running: true })), { text: "● Running on port 8091", tone: "ok" });
  assert.deepEqual(serverLine(s({ running: true, startedByOmnex: true })), { text: "● Running on port 8091 (started by Omnex)", tone: "ok" });
  assert.equal(serverLine(s({ waitingFor: [8090] })).text, "Stopped · needs port 8090 first");
  assert.equal(serverLine(s({ script: null, canStart: false })).text, "Stopped · no start script");
  assert.equal(serverLine(s({})).tone, "muted");
  assert.equal(labSummary([s({ running: true }), s({}), s({ running: true })]), "2 of 3 voice servers running");
  assert.equal(labSummary([]), "No voice servers found");
});

test("the install dialog says where a verified download comes from", () => {
  assert.match(downloadNote("Hugging Face"), /from Hugging Face.*SHA-256/);
  assert.match(downloadNote("GitHub"), /picks up where it stopped/);
});
