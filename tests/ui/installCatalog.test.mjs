// Installs catalog: the owner's game and app tools, categories, download pages and winget ids.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CATEGORIES, INSTALLS, LEVELS } from "../../src/lib/installCatalog.ts";

const rs = (p) => readFileSync(new URL(`../../src-tauri/src/${p}`, import.meta.url), "utf8");
const installsRs = rs("installs.rs");
const makerRs = rs("installs/maker.rs");
const placeRs = rs("installs/place.rs");

/** Rust download pages: `"id" => "https://…"` in installs.rs and `id: "…", … url: "https://…"` in maker.rs. */
function rustPages() {
  const pages = new Map();
  for (const m of installsRs.matchAll(/"([a-z0-9-]+)" => "(https:\/\/[^"]+)"/g)) pages.set(m[1], m[2]);
  for (const block of makerRs.split("Rule {").slice(1)) {
    const id = block.match(/id: "([^"]+)"/)?.[1];
    const url = block.match(/url: "([^"]+)"/)?.[1];
    if (id && url) pages.set(id, url);
  }
  return pages;
}

/** Rust winget packages: `Package { id: "…", winget: "…", … }`. */
function rustPackages() {
  return new Map([...placeRs.matchAll(/Package \{ id: "([^"]+)", winget: "([^"]+)"/g)].map((m) => [m[1], m[2]]));
}

const MAKER = ["godot", "roblox-studio", "flutter", "android-studio", "xcode", "jdk", "vscode", "visualstudio", "rust", "python", "gh", "copilot-cli", "vercel", "audacity", "ffmpeg"];

test("ids are unique and every category and level is known", () => {
  const ids = INSTALLS.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  const cats = new Set(CATEGORIES.map((c) => c.id));
  const levels = new Set(LEVELS.map((l) => l.id));
  for (const i of INSTALLS) {
    assert.ok(cats.has(i.category), `${i.id}: ${i.category}`);
    assert.ok(levels.has(i.level), `${i.id}: ${i.level}`);
    for (const n of i.needs ?? []) assert.ok(ids.includes(n), `${i.id} needs unknown ${n}`);
  }
  assert.equal(new Set(CATEGORIES.map((c) => c.id)).size, CATEGORIES.length);
});

test("the owner's game and app tools are all in the catalog and grouped as tools you use", () => {
  for (const id of MAKER) {
    const i = INSTALLS.find((x) => x.id === id);
    assert.ok(i, id);
    assert.ok(i.maker, `${id} is a maker tool`);
    assert.ok(["games", "devtools", "design"].includes(i.category), `${id}: ${i.category}`);
    assert.equal(i.level, "optional", `${id} stays optional`);
    assert.ok(i.unlocks.length && i.steps.length && i.tagline && i.about, id);
  }
  for (const c of ["games", "devtools", "design"]) assert.match(CATEGORIES.find((x) => x.id === c).hint, /tools you use/);
  // The existing entries stay.
  for (const id of ["webview2", "tailscale", "ollama", "lmstudio", "git", "claude-cli", "codex-cli", "node", "docker", "omnex-mobile"]) assert.ok(INSTALLS.some((i) => i.id === id), id);
});

test("every catalog item opens an official https page and has a detection rule", () => {
  const pages = rustPages();
  for (const i of INSTALLS) {
    assert.ok(pages.get(i.id)?.startsWith("https://"), `${i.id} has no https download page in Rust`);
  }
  for (const id of MAKER) assert.ok(makerRs.includes(`id: "${id}"`), `${id} has no detection rule`);
});

test("catalog winget ids match the ids Omnex installs with", () => {
  const pkgs = rustPackages();
  for (const i of INSTALLS) {
    const m = i.winCommand?.match(/^winget install ([\w.]+)$/);
    if (!m || i.id === "webview2") continue;
    assert.equal(pkgs.get(i.id), m[1], `${i.id}: catalog says ${m[1]}, installer uses ${pkgs.get(i.id)}`);
  }
  for (const [id] of pkgs) assert.ok(INSTALLS.some((i) => i.id === id), `package ${id} isn't in the catalog`);
});

test("the catalog holds no personal paths or emails", () => {
  const text = JSON.stringify(INSTALLS);
  assert.doesNotMatch(text, /[A-Z]:\\\\Users\\\\|\/Users\/[a-z]|@[a-z0-9-]+\.(com|net|org)/i);
});
