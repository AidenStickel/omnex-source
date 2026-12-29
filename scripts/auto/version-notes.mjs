// "What changed and what's new" PDF for one Omnex build (owner, 2026-12-28: every new test version goes to
// Desktop\Omnex Stuff\Versions with a PDF of everything changed and added). Deterministic: git history between the
// previous dropped version and this one, plus the Updates Guide entries in that range. No AI, no network.
// Usage: node scripts/auto/version-notes.mjs --repo N:\CodingStuff\Omnex --to <sha> [--from <sha>] --version 5.12.0 --out <pdf>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const arg = (k, d = "") => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const repo = arg("repo", "N:\\CodingStuff\\Omnex"), to = arg("to"), from = arg("from"), version = arg("version", "?"), out = arg("out");
if (!to || !out) { console.error("need --to and --out"); process.exit(2); }
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const range = from ? `${from}..${to}` : `${to}~40..${to}`;
const fmt = "%h\x1f%ad\x1f%s";
const lines = (s) => s ? s.split("\n").map((l) => l.split("\x1f")) : [];
let merges = [], commits = [];
try { merges = lines(git("log", range, "--merges", "--date=short", `--format=${fmt}`)); } catch {}
try { commits = lines(git("log", range, "--no-merges", "--date=short", `--format=${fmt}`)); } catch {}
const shas = new Set([...merges, ...commits].map((c) => c[0]));
let guide = [];
try {
  const u = JSON.parse(fs.readFileSync(path.join(repo, "docs/updates-guide/updates.json"), "utf8")).updates ?? [];
  const since = (merges.at(-1) ?? commits.at(-1) ?? [])[1] ?? "";
  guide = u.filter((e) => (e.commits ?? []).some((c) => shas.has(c.slice(0, 7))) || (since && e.date >= since));
} catch {}
const when = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const head = git("log", "-1", "--format=%h %s", to);
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:Letter;margin:.5in .6in}body{font-family:"Segoe UI",Arial,sans-serif;font-size:10pt;line-height:1.38;color:#1b1d22}
h1{font-size:18pt;margin:0 0 4px}h2{font-size:12pt;color:#0b5d6e;border-bottom:1.5px solid #19c3dc;padding-bottom:2px;margin:14px 0 6px}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #d6dbe3;padding:3px 6px;text-align:left;vertical-align:top;font-size:9pt}th{background:#eef2f6}
.box{background:#f1f8fa;border-left:3px solid #19c3dc;padding:5px 9px;margin:6px 0}code{font-family:Consolas,monospace;font-size:8.6pt}.u{margin:6px 0 10px}.u b{display:block}</style></head><body>
<h1>Omnex ${esc(version)} · build ${esc(to.slice(0, 7))}</h1>
<p><b>Purpose:</b> Show everything changed and added in this Omnex test version.</p>
<p><b>EX:</b> This build has ${merges.length} merged update${merges.length === 1 ? "" : "s"} and ${commits.length} individual change${commits.length === 1 ? "" : "s"} since ${from ? `build ${esc(from.slice(0, 7))}` : "the previous builds"}. ${guide.length ? `${guide.length} of them have full chapters in the Omnex Updates Guide.` : ""}</p>
<div class="box">Made ${esc(when)} · newest commit: <code>${esc(head)}</code> · install: run the <code>Omnex_*_setup.exe</code> in this folder (it upgrades your Omnex in place; your data stays). A backup is in <code>G:\\OmnexBackups</code>.</div>
${guide.length ? `<h2>What's new (from the Updates Guide)</h2>${guide.map((e) => `<div class="u"><b>${esc(e.date)} · ${esc(e.title)}</b>${esc(e.summary ?? "")}</div>`).join("")}<p style="font-size:8.6pt;color:#5b6472">Full how-to for each: docs/Omnex_Updates_Guide.pdf (also in Omnex Stuff).</p>` : ""}
<h2>Merged updates</h2>${merges.length ? `<table><tr><th>Date</th><th>Commit</th><th>What</th></tr>${merges.map((m) => `<tr><td>${esc(m[1])}</td><td><code>${esc(m[0])}</code></td><td>${esc(m[2])}</td></tr>`).join("")}</table>` : "<p>None in this range.</p>"}
<h2>Every change</h2>${commits.length ? `<table><tr><th>Date</th><th>Commit</th><th>Change</th></tr>${commits.map((m) => `<tr><td>${esc(m[1])}</td><td><code>${esc(m[0])}</code></td><td>${esc(m[2])}</td></tr>`).join("")}</table>` : "<p>None in this range.</p>"}
<h2>References</h2><p style="font-size:8.6pt">[1] Omnex git history, ${esc(range)}. [2] Omnex, "Omnex Updates Guide," docs/updates-guide/updates.json.</p>
</body></html>`;
const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT_CORE || "C:/Users/Aiden/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core";
const { chromium } = require(pwPath);
const b = await chromium.launch({ channel: "msedge" });
const p = await b.newPage();
await p.setContent(html, { waitUntil: "load" });
await p.pdf({ path: out, format: "Letter", printBackground: true, margin: { top: "0.5in", bottom: "0.5in", left: "0.55in", right: "0.55in" } });
await b.close();
console.log(out);
