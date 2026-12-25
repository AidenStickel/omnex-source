// The app crashed at start with STATUS_STACK_OVERFLOW in a debug build on Windows:
// Windows gives the main thread 1 MB, and Omnex's startup and command handler need more.
// build.rs must ask the linker for a bigger main-thread stack on Windows (MSVC).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Windows builds give the main thread at least 8 MB of stack", () => {
  const src = readFileSync(new URL("../../src-tauri/build.rs", import.meta.url), "utf8");
  const m = src.match(/rustc-link-arg=\/STACK:(\d+)/);
  assert.ok(m, "build.rs passes /STACK to the MSVC linker");
  assert.ok(Number(m[1]) >= 8 * 1024 * 1024, "at least 8 MB");
  assert.match(src, /CARGO_CFG_TARGET_ENV/, "only for the MSVC toolchain, which understands /STACK");
});
