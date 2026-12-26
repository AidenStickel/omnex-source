// N201: checks on every change. The GitHub workflow must build and test on Windows and Linux, check the phone
// app, use no secrets, and a broken change must turn it red. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const yml = readFileSync(resolve(root, ".github/workflows/checks.yml"), "utf8").replace(/\r\n/g, "\n");

/** The workflow's jobs as { name: text of the job }, from the two-space keys under `jobs:`. */
function jobs(text) {
  const body = text.slice(text.indexOf("\njobs:\n") + 7);
  const out = {};
  let name = null;
  for (const line of body.split("\n")) {
    const m = /^ {2}([\w-]+):\s*$/.exec(line);
    if (m) out[(name = m[1])] = "";
    else if (name && (line.startsWith("   ") || line.trim() === "")) out[name] += line + "\n";
    else if (line.trim() && !line.startsWith(" ")) break;
  }
  return out;
}
const J = jobs(yml);
const code = (s) => s.replace(/^\s*#.*$/gm, "");

test("every push and pull request is checked", () => {
  assert.match(yml, /^on:\n(?:.*\n)*? {2}push:/m);
  assert.match(yml, /^ {2}pull_request:/m);
});

test("Windows and Linux both build, run cargo test and clippy", () => {
  const rust = J.rust;
  assert.ok(rust, "a rust job");
  // Linux is pinned to 24.04: ubuntu-latest moved to 26.04, whose PipeWire headers break the libspa crate.
  assert.match(rust, /os: \[windows-latest, ubuntu-24\.04\]/);
  assert.match(rust, /npm run build/, "Tauri needs the built web files to compile");
  assert.match(rust, /cargo test/);
  assert.match(rust, /cargo clippy --all-targets -- -D warnings/, "a new clippy warning turns it red");
  assert.match(rust, /fail-fast: false/, "one system failing still shows the other's result");
});

test("the web side builds and runs the screen tests", () => {
  assert.match(J.web, /npm ci/);
  assert.match(J.web, /npm run build/);
  // By glob: Node 24 on the runners doesn't take a folder.
  assert.match(J.web, /node --test "tests\/ui\/\*\.test\.mjs"/);
});

test("the phone app is analyzed and tested", () => {
  assert.match(J.phone, /working-directory: mobile/);
  assert.match(J.phone, /flutter analyze/);
  assert.match(J.phone, /flutter test/);
  const cert = J.phone.indexOf("openssl req");
  assert.ok(cert > 0 && cert < J.phone.indexOf("run: flutter test"), "the shared test certificate is made once, before the tests race to make it");
});

test("one summary check fails when any job fails, so a merge can be blocked on it", () => {
  const all = J["all-checks"];
  assert.match(all, /if: always\(\)/);
  assert.match(all, /needs: \[web, rust, phone\]/);
  for (const j of ["web", "rust", "phone"]) assert.match(all, new RegExp(`needs\\.${j}\\.result \\}\\}" = success`));
});

test("no signing keys or other secrets, and the token can only read", () => {
  const c = code(yml);
  assert.doesNotMatch(c, /secrets\./);
  assert.doesNotMatch(c, /TAURI_SIGNING|PRIVATE_KEY|\.key\b|omnex\.key/i);
  assert.match(yml, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(c, /tauri build|publish|release\.ps1/, "this workflow checks; it never builds a release");
});

test("every job has a time limit, and the fast web lane fits the 20 minute target", () => {
  for (const [name, text] of Object.entries(J)) assert.match(text, /timeout-minutes: \d+/, `${name} has a time limit`);
  assert.ok(Number(/timeout-minutes: (\d+)/.exec(J.web)[1]) <= 20);
  assert.match(yml, /cancel-in-progress: true/, "a newer push replaces an older run");
});

test("a broken change shows red: a wrong screen test fails and the run still ends", () => {
  const started = Date.now();
  // A fresh test run of its own (without this run's marker, node would skip it as a nested run).
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ["--test", "tests/screens/must-fail.fixture.mjs"], { cwd: root, env, encoding: "utf8", timeout: 90_000 });
  assert.notEqual(r.error?.code, "ETIMEDOUT", "a failing screen test must not hang the run");
  assert.equal(r.status, 1, `expected the broken change to fail:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /✖ a broken change/);
  assert.match(r.stdout, /ℹ fail 1/);
  assert.ok(Date.now() - started < 90_000);
});
