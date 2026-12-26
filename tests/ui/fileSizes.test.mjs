// N200: smaller files. A home model reads a source file in one go only when it fits in about 8,000 tokens, so no
// source file should need more than that. Files that were already bigger when N200 started are listed in
// file-size-caps.json with a cap: they may shrink but never grow past it, and they leave the list once they fit.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");

/** Most tokens a source file may need. */
export const TOKEN_LIMIT = 8_000;
/** Rough tokens for source code: one per 4 characters. */
// Line endings don't count: a Windows checkout (CRLF) and CI (LF) must measure the same file the same way.
export const tokens = (text) => Math.ceil([...text.replace(/\r\n/g, "\n")].length / 4);

const FOLDERS = ["src", "src-tauri/src", "mobile/lib", "extension"];
const SOURCE = /\.(rs|ts|tsx|css|dart|js|mjs)$/;

/** Every source file under FOLDERS, as forward-slash paths from the repo root. */
function sources() {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(p);
      } else if (SOURCE.test(e.name)) out.push(relative(root, p).split(sep).join("/"));
    }
  };
  for (const f of FOLDERS) {
    try {
      if (statSync(join(root, f)).isDirectory()) walk(join(root, f));
    } catch {
      // folder missing in this checkout
    }
  }
  return out.sort();
}

const caps = JSON.parse(readFileSync(join(here, "file-size-caps.json"), "utf8")).caps;
const measured = new Map(sources().map((f) => [f, tokens(readFileSync(join(root, f), "utf8"))]));

test("the token estimate counts characters, not bytes", () => {
  assert.equal(tokens("abcd"), 1);
  assert.equal(tokens("abcde"), 2);
  assert.equal(tokens("日本語日"), 1);
  assert.equal(tokens(""), 0);
});

test("the scan finds the app's source files", () => {
  assert.ok(measured.has("src/App.tsx"));
  assert.ok(measured.has("src-tauri/src/lib.rs"));
  assert.ok(measured.size > 200, `only ${measured.size} files found`);
});

test("no new source file needs more than 8,000 tokens", () => {
  const over = [...measured].filter(([f, t]) => t > TOKEN_LIMIT && !(f in caps)).map(([f, t]) => `${f} (${t})`);
  assert.deepEqual(over, [], "Split these files by job (N200) so each fits in 8,000 tokens");
});

test("files over the limit never grow past their cap", () => {
  const grown = Object.entries(caps)
    .filter(([f, cap]) => measured.has(f) && measured.get(f) > cap)
    .map(([f, cap]) => `${f} (${measured.get(f)} > ${cap})`);
  assert.deepEqual(grown, [], "Move the new code into a smaller file instead of growing these");
});

test("a capped file leaves the list once it fits or is gone", () => {
  const stale = Object.keys(caps).filter((f) => !measured.has(f) || measured.get(f) <= TOKEN_LIMIT);
  assert.deepEqual(stale, [], "Remove these from tests/ui/file-size-caps.json");
});

test("the files N200 names are split: chat pane, git, storage, gateway and the api layer", () => {
  const named = [
    "src/components/ChatPane.tsx",
    "src-tauri/src/code/git.rs",
    "src-tauri/src/storage.rs",
    "src-tauri/src/gateway.rs",
    "src/lib/api.ts",
  ];
  for (const f of named) {
    assert.ok(!(f in caps), `${f} still has a cap`);
    if (measured.has(f)) assert.ok(measured.get(f) <= TOKEN_LIMIT, `${f} needs ${measured.get(f)} tokens`);
  }
});
