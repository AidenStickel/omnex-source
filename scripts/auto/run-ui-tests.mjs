// Runs every tests/ui/*.test.mjs with node:test, then re-runs known flaky files alone once if they were the only
// failures (owner rule: retry companionChatScreen alone once; the builder rules list three more, and the two camera
// screen tests time out under heavy load: all pass alone). Concurrency is capped at 8 to keep the load down.
// Deterministic, no AI. Run from the repo root (or a worktree root):
//
//   node scripts/auto/run-ui-tests.mjs [--summary out.json] [--flaky a,b,c]
//
// Exit 0 = everything passed (maybe after the flaky re-run), 1 = failures.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";

export const FLAKY = ["companionChatScreen", "voice3Controller", "voiceCustomScreen", "voiceBrainViewScreen", "cameraAirScreen", "cameraGestureScreen", "glovesScreen", "chatPaneScreen"];

/** Which failed files may be retried: all of them must be on the flaky list (by base name). */
export function retryPlan(failedFiles, flaky = FLAKY) {
  const base = (f) => path.basename(f).replace(/\.test\.mjs$/, "");
  const failed = [...new Set(failedFiles)];
  if (failed.length === 0) return { retry: [], hard: [] };
  const hard = failed.filter((f) => !flaky.includes(base(f)));
  return hard.length ? { retry: [], hard } : { retry: failed, hard: [] };
}

async function runFiles(files, concurrency) {
  const failed = new Set();
  let pass = 0;
  let fail = 0;
  const stream = run({ files, concurrency });
  stream.on("test:fail", (d) => { if (d.file) failed.add(path.resolve(d.file)); if (d.nesting === 0) fail++; });
  stream.on("test:pass", (d) => { if (d.nesting === 0) pass++; });
  await new Promise((res, rej) => {
    const out = stream.compose(spec);
    out.on("data", (c) => process.stdout.write(c));
    out.on("end", res);
    out.on("error", rej);
  });
  return { failed: [...failed], pass, fail };
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
  const flaky = opt("flaky") ? opt("flaky").split(",").map((s) => s.trim()).filter(Boolean) : FLAKY;
  const dir = path.resolve("tests/ui");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => path.join(dir, f));
  const concurrency = Math.max(1, Math.min(8, os.availableParallelism() - 1));
  const first = await runFiles(files, concurrency);
  const summary = { files: files.length, pass: first.pass, fail: first.fail, failedFiles: first.failed.map((f) => path.basename(f)), retried: [], stillFailing: [] };
  let ok = first.failed.length === 0 && first.fail === 0;
  if (!ok) {
    const plan = retryPlan(first.failed, flaky);
    if (plan.retry.length) {
      ok = true;
      for (const f of plan.retry) {
        console.log(`\n# re-running flaky ${path.basename(f)} alone`);
        const again = await runFiles([f], 1);
        summary.retried.push(path.basename(f));
        if (again.failed.length || again.fail) { ok = false; summary.stillFailing.push(path.basename(f)); }
      }
    } else {
      summary.stillFailing = plan.hard.map((f) => path.basename(f));
      if (!summary.stillFailing.length) summary.stillFailing = ["(a failure without a file)"];
    }
  }
  summary.ok = ok;
  const out = opt("summary");
  if (out) fs.writeFileSync(out, JSON.stringify(summary, null, 1), "utf8");
  console.log(`\n# ui summary ${JSON.stringify(summary)}`);
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
