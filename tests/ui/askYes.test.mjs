// Every "Are you sure?" question waits for a real yes. Tauri's dialog plugin turns window.confirm into an
// async function, so `if (window.confirm(...))` saw a Promise (always truthy) and ran the action without asking.
// askYes (src/lib/ask.ts) awaits the answer and treats anything but a real yes as no.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { askYes } from "../../src/lib/ask.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Runs fn with window.confirm replaced by `confirm`, and records the questions it was asked. */
async function withConfirm(confirm, fn) {
  const asked = [];
  const had = "window" in globalThis;
  const old = globalThis.window;
  globalThis.window = { confirm: (m) => { asked.push(m); return confirm(m); } };
  try {
    return { result: await fn(), asked };
  } finally {
    if (had) globalThis.window = old;
    else delete globalThis.window;
  }
}

test("a plain browser confirm: OK is yes, Cancel is no", async () => {
  const yes = await withConfirm(() => true, () => askYes("Delete it?"));
  assert.equal(yes.result, true);
  assert.deepEqual(yes.asked, ["Delete it?"]);
  const no = await withConfirm(() => false, () => askYes("Delete it?"));
  assert.equal(no.result, false);
});

test("Tauri's async confirm: the answer is awaited, so a pending question never counts as yes", async () => {
  const yes = await withConfirm(async () => true, () => askYes("Stop every running AI task?"));
  assert.equal(yes.result, true);
  const no = await withConfirm(async () => false, () => askYes("Stop every running AI task?"));
  assert.equal(no.result, false, "a Promise that resolves false is a no");
  const late = await withConfirm(() => new Promise((r) => setTimeout(() => r(false), 20)), () => askYes("Later?"));
  assert.equal(late.result, false, "the slow answer is waited for");
});

test("only a real yes counts; a refused or broken dialog is a no", async () => {
  for (const odd of ["Ok", 1, "yes", {}, undefined, null]) {
    const r = await withConfirm(() => odd, () => askYes("Sure?"));
    assert.equal(r.result, false, `confirm returning ${JSON.stringify(odd)}`);
  }
  const rejected = await withConfirm(() => Promise.reject(new Error("dialog.message not allowed")), () => askYes("Sure?"));
  assert.equal(rejected.result, false, "a rejected dialog never proceeds");
  const thrown = await withConfirm(() => { throw new Error("no dialog"); }, () => askYes("Sure?"));
  assert.equal(thrown.result, false, "a throwing dialog never proceeds");
});

test("with no window at all the answer is no", async () => {
  const had = "window" in globalThis;
  const old = globalThis.window;
  delete globalThis.window;
  try {
    assert.equal(await askYes("Sure?"), false);
  } finally {
    if (had) globalThis.window = old;
  }
});

function sources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.(tsx?|jsx?|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

test("no screen calls window.confirm directly; every question goes through askYes", () => {
  const left = [];
  for (const file of sources(join(root, "src"))) {
    const rel = relative(root, file).replace(/\\/g, "/");
    if (rel === "src/lib/ask.ts") continue;
    readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
      if (/\bwindow\.confirm\s*\(/.test(line)) left.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(left, [], "use `await askYes(...)` from src/lib/ask.ts instead");
});

test("the app may show its own Yes/No dialog: the window capability grants dialog:allow-message", () => {
  const cap = JSON.parse(readFileSync(join(root, "src-tauri", "capabilities", "default.json"), "utf8"));
  assert.ok(cap.windows.includes("main") && cap.windows.includes("omnex-*"), "main and the omnex-* windows");
  assert.ok(cap.permissions.includes("dialog:allow-message"), "without it the confirm dialog is refused");
  const wide = cap.permissions.filter((p) => typeof p === "string" && p.startsWith("dialog:") && p !== "dialog:allow-message");
  assert.deepEqual(wide, [], "no broader dialog permissions");
});
