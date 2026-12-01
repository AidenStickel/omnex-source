// Builds docs/Omnex_Theme_Graphite_x_Aurora.pdf: five ways to merge Graphite Pro and Aurora Glass into a more
// professional theme, each shown on real Omnex screens (sample data). Images in docs/theme-merge-looks/img.
// Run: node docs/theme-merge-looks/build.mjs
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LOOKS } from "./looks.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "Omnex_Theme_Graphite_x_Aurora.pdf");
const img = (n) => pathToFileURL(join(here, "img", n + ".jpg")).href;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const swatch = (l, k, label) => `<span class="sw"><i style="background:${l.vars[k]}"></i>${label}<small>${esc(l.vars[k])}</small></span>`;
const COMMON = [
  "Solid buttons: no gradients, no glow",
  "One color for menu icons (no colored emoji tiles); a slim accent line marks the page you're on",
  "Thin solid meters and charts in one data color; amber and red only for warnings",
  "Numbers that don't jump as they change (tabular figures)",
  "Tighter corners and quieter backgrounds; the logo without its glow",
  "Per-AI colors kept small (dots and avatars) so they still tell AIs apart",
];

const page = (l, i) => `<section class="look">
  <div class="lh"><span class="num">${i + 1}</span><div><h2>${esc(l.name)}</h2><p>${esc(l.pitch)}</p></div></div>
  <div class="sws">${swatch(l, "--lk-bg-color", "Background")}${swatch(l, "--lk-surface", "Cards")}${swatch(l, "--lk-accent", "Accent")}${swatch(l, "--lk-meter", "Data")}${swatch(l, "--lk-text", "Text")}<span class="sw"><i style="border-radius:${l.vars["--lk-r"]}"></i>Corners<small>${esc(l.vars["--lk-r"])}</small></span></div>
  <img class="big" src="${img(l.id + "-overview")}">
  <div class="two"><img src="${img(l.id + "-chat")}"><img src="${img(l.id + "-usage")}"></div>
</section>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex · Graphite × Aurora</title><style>
@page { size: 11in 8.5in; margin: .35in .45in .45in; @bottom-right { content: counter(page) " / " counter(pages); font: 8px "Segoe UI", sans-serif; color: #8a84a8; } }
@page :first { @bottom-right { content: none; } }
* { box-sizing: border-box; } body { margin: 0; font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; color: #1c1c22; font-size: 10pt; }
.cover { height: 7.6in; border-radius: 18px; padding: 44px; display: flex; flex-direction: column; justify-content: space-between; color: #ececf1;
  background: radial-gradient(40% 60% at 0% 30%, rgba(139,92,246,.35), transparent 70%), radial-gradient(35% 50% at 100% 0%, rgba(20,184,166,.18), transparent 70%), #141518; }
.cover h1 { font-size: 34pt; margin: 8px 0 0; letter-spacing: -.02em; } .cover p { color: #b4b6c2; font-size: 12.5pt; max-width: 7.4in; }
.kick { letter-spacing: .3em; font-size: 9.5pt; color: #a99ff9; font-weight: 700; }
.cover ul { columns: 2; color: #c9cad3; font-size: 10pt; } .cover li { break-inside: avoid; margin: 3px 0; }
.names { display: flex; gap: 10px; } .names span { flex: 1; border: 1px solid rgba(255,255,255,.12); border-radius: 10px; padding: 10px 12px; font-size: 10pt; } .names b { display: block; font-size: 12pt; color: #fff; }
.look, .base { page-break-before: always; height: 7.65in; display: flex; flex-direction: column; gap: 6px; }
.lh { display: flex; gap: 12px; align-items: flex-start; } .lh h2 { margin: 0; font-size: 17pt; } .lh p { margin: 2px 0 0; color: #55556a; font-size: 10pt; max-width: 9in; }
.num { width: 34px; height: 34px; border-radius: 9px; background: #1c1c22; color: #fff; display: grid; place-items: center; font-weight: 800; flex: none; }
.sws { display: flex; gap: 14px; flex-wrap: wrap; } .sw { display: flex; align-items: center; gap: 6px; font-size: 8.6pt; color: #444; }
.sw i { width: 16px; height: 16px; border: 1px solid #ccc; border-radius: 4px; display: inline-block; background: #f3f3f6; } .sw small { color: #888; font-size: 7.6pt; max-width: 1.4in; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
img { width: 100%; border-radius: 8px; border: 1px solid #ddd; display: block; }
.big { height: 3.9in; object-fit: cover; object-position: top left; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; } .two img { height: 2.75in; object-fit: cover; object-position: top left; }
.note { color: #55556a; font-size: 9.6pt; }
</style></head><body>
<div class="cover"><div><div class="kick">OMNEX · NEW THEME</div><h1>Graphite × Aurora: five professional looks</h1>
<p>Graphite Pro's calm, dense workspace merged with a quiet touch of Aurora Glass, made more professional and less cartoony. Every image is a real Omnex screen (sample data), so what you see is what the theme would look like.</p></div>
<div><p style="font-size:10.5pt;color:#ddd;margin:0 0 6px">What all five share</p><ul>${COMMON.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>
<div class="names">${LOOKS.map((l, i) => `<span><b>${i + 1}. ${esc(l.name)}</b>${esc(l.pitch.split(":")[0].split(";")[0])}</span>`).join("")}</div></div>
<section class="base"><div class="lh"><span class="num">·</span><div><h2>Today: Aurora Glass</h2><p>For comparison: gradients on buttons and meters, colored icon tiles and glow.</p></div></div>
<img class="big" src="${img("current-aurora-overview")}"><div class="two"><img src="${img("current-aurora-chat")}"><img src="${img("current-aurora-usage")}"></div></section>
${LOOKS.map(page).join("")}
</body></html>`;
const file = join(here, "looks.html");
writeFileSync(file, html, "utf8");
const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
await promisify(execFile)(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(mkdtempSync(join(tmpdir(), "omnex-lk-")), "p")}`, "--virtual-time-budget=10000", `--print-to-pdf=${OUT}`, pathToFileURL(file).href], { windowsHide: true });
console.log("wrote", OUT);
