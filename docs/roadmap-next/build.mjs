// Builds docs/Omnex_Roadmap_Next_Chapter.pdf: every shipped release, ten future releases with a
// layout concept each, and four bonus layouts. Headless Edge renders the mockups and prints the PDF.
//   node docs/roadmap-next/build.mjs        (render + PDF)
//   node docs/roadmap-next/build.mjs pdf    (PDF from existing shots)
// Ideas only: the official plan is still docs/roadmap.json.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { FUTURE, BONUS } from "./content.mjs";
import { MOCKS, hex } from "./mockups.mjs";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "Omnex_Roadmap_Next_Chapter.pdf");
const MOCK = join(here, "mockups"), SHOTS = join(here, "shots");
const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const logo = `data:image/png;base64,${readFileSync(join(here, "..", "..", "src", "assets", "omnex-logo.png")).toString("base64")}`;
const roadmap = JSON.parse(readFileSync(join(here, "..", "roadmap.json"), "utf8"));
const work = mkdtempSync(join(tmpdir(), "omnex-roadmap-next-"));
mkdirSync(MOCK, { recursive: true }); mkdirSync(SHOTS, { recursive: true });

const jobs = [...FUTURE.map((f, i) => ({ key: f.mock, file: `${String(i + 1).padStart(2, "0")}-${f.v}-${f.mock}` })),
  ...BONUS.map((b, i) => ({ key: b.mock, file: `b${i + 1}-${b.mock}` }))];
for (const j of jobs) if (!MOCKS[j.key]) throw new Error(`No mockup ${j.key}`);

if (process.argv[2] !== "pdf") {
  await Promise.all(jobs.map(async (j, w) => {
    const html = join(MOCK, j.file + ".html"), png = join(SHOTS, j.file + ".png");
    writeFileSync(html, MOCKS[j.key]());
    await run(edge, ["--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1.5", `--user-data-dir=${join(work, "p" + w)}`,
      "--window-size=1280,800", "--virtual-time-budget=2000", `--screenshot=${png}`, pathToFileURL(html).href], { windowsHide: true }).catch(() => {});
    if (!existsSync(png)) throw new Error(`Render failed: ${j.file}`);
  }));
  console.log(`rendered ${jobs.length} mockups`);
}
const img = (file) => `data:image/png;base64,${readFileSync(join(SHOTS, file + ".png")).toString("base64")}`;

// ---------- shipped history from roadmap.json ----------
const shipped = roadmap.releases.filter((r) => r.status === "built" || r.id === "3.1");
const ACC = ["#b794ff", "#4fd1c5", "#f6ad55", "#68d391", "#f687b3", "#63b3ed"];

const css = `@page{size:11in 8.5in;margin:0}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#f3f2f6;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:11in;height:8.5in;position:relative;overflow:hidden;page-break-after:always;background:radial-gradient(120% 90% at 0% 0%,#2b2436 0%,#1a1820 60%);padding:.45in .55in}
.mut{color:#a9a6b3}.k{font-size:10px;letter-spacing:2.5px;font-weight:700;color:#b794ff;text-transform:uppercase}
h1{font-size:40px;font-weight:650;line-height:1.08}h2{font-size:28px;font-weight:650}
.foot{position:absolute;left:.55in;right:.55in;bottom:.28in;display:flex;justify-content:space-between;font-size:9px;color:#6b6676}
/* cover */
.cover{display:flex;flex-direction:column;justify-content:center;padding:.7in}.cover .t{font-size:64px;font-weight:700;line-height:1;letter-spacing:-1px}
.cover .t span{background:linear-gradient(90deg,#d6c2ff,#9d6bff 50%,#4fd1c5);-webkit-background-clip:text;color:transparent}
.collage{position:absolute;right:-.6in;top:.5in;width:6.2in;height:7.5in}.collage img{position:absolute;width:4.1in;border-radius:10px;box-shadow:0 20px 50px rgba(0,0,0,.6);border:1px solid #3b3843}
/* timeline */
.tl{position:relative;margin-top:24px;display:grid;grid-template-columns:repeat(6,1fr);gap:12px 12px}
.tl .r{padding:10px 11px;border-radius:9px;background:rgba(42,40,48,.86);border:1px solid #3b3843;border-top:3px solid var(--c);min-height:1.15in}
.tl .r b{font-size:12px;display:block;margin:3px 0}.tl .r .v{font-size:18px;font-weight:700;color:var(--c)}.tl .r p{font-size:9px;line-height:1.4;color:#c9c5d3}
/* road */
.road{margin-top:20px;position:relative;height:5.6in}.road svg{position:absolute;inset:0}.stop{position:absolute;width:1.65in;font-size:10px}.stop .v{font-size:22px;font-weight:700}.stop b{font-size:13px;display:block}.stop p{color:#c9c5d3;line-height:1.35;margin-top:2px}
/* release page */
.rel .top{display:flex;align-items:baseline;gap:14px}.rel .vv{font-size:54px;font-weight:800;line-height:1;background:linear-gradient(90deg,#d6c2ff,#9d6bff);-webkit-background-clip:text;color:transparent}
.rel .tag{font-size:15px;color:#d6c2ff;margin-top:4px}.rel .shot{position:absolute;right:.55in;top:1.7in;width:6.3in;border-radius:10px;border:1px solid #3b3843;box-shadow:0 18px 40px rgba(0,0,0,.5)}
.rel .left{position:absolute;left:.55in;top:1.7in;width:3.25in;font-size:11px;line-height:1.5}.rel .left p{color:#dcd9e4;margin-bottom:12px}
.rel ul{list-style:none}.rel li{padding:5px 0 5px 16px;position:relative;color:#dcd9e4;border-top:1px solid rgba(255,255,255,.06)}.rel li:before{content:"";position:absolute;left:0;top:11px;width:7px;height:7px;border-radius:2px;background:#9d6bff;transform:rotate(45deg)}
.rel .lay{position:absolute;right:.55in;top:5.8in;width:6.3in;padding:12px 16px;border-radius:10px;background:rgba(157,107,255,.08);border:1px solid rgba(183,148,255,.25);font-size:11px;line-height:1.55}
.rel .done{position:absolute;right:.55in;bottom:.55in;width:6.3in;font-size:10.5px;color:#c9c5d3}.size{font-size:10px;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.08);color:#d6c2ff;margin-left:auto}
.bonus{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:20px}.bonus img{width:100%;border-radius:9px;border:1px solid #3b3843}.bonus b{font-size:15px;display:block;margin:8px 0 3px}.bonus p{font-size:10.5px;color:#c9c5d3;line-height:1.5}`;

const foot = (n) => `<div class="foot"><span>Omnex · The next chapter · ideas, not commitments</span><span>${n}</span></div>`;
let n = 1;
const pages = [];

// cover
pages.push(`<div class="pg cover"><div class="collage">
<img src="${img(jobs[9].file)}" style="left:1.6in;top:0;transform:rotate(4deg)"><img src="${img(jobs[0].file)}" style="left:.4in;top:2.3in;transform:rotate(-5deg)"><img src="${img(jobs[7].file)}" style="left:1.3in;top:4.7in;transform:rotate(3deg)"></div>
<div style="width:4.6in"><img src="${logo}" style="width:70px"><div class="k" style="margin-top:22px">Roadmap · November 2026</div><div class="t" style="margin-top:12px">Omnex:<br><span>the next chapter</span></div>
<p class="mut" style="font-size:15px;line-height:1.55;margin-top:20px">${shipped.length} releases shipped since the legacy rescue. Ten more planned, each with a new way to lay out the app, plus four bonus layout ideas. Every screen in this document is a mockup built for it.</p>
<div style="display:flex;gap:10px;margin-top:26px;font-size:12px"><span class="size" style="margin:0">5.7 → 7.0</span><span class="size" style="margin:0">14 layout concepts</span><span class="size" style="margin:0">Windows · Mac · Android</span></div></div></div>`);

// history
pages.push(`<div class="pg"><div class="k">Part 1</div><h1 style="margin-top:6px">How far Omnex has come</h1><p class="mut" style="margin-top:6px;font-size:13px">Every release that has shipped, from rescuing Claude Auto-Resume to AI teams, documents and images.</p>
<div class="tl">${shipped.map((r, i) => `<div class="r" style="--c:${ACC[i % ACC.length]}"><span class="v">${esc(r.id)}</span><b>${esc(r.name)}</b><p>${esc(r.goal)}</p></div>`).join("")}</div>${foot(++n)}</div>`);

// road ahead
const XS = [80, 300, 520, 740, 960, 960, 740, 520, 300, 80], YS = [140, 140, 140, 140, 140, 400, 400, 400, 400, 400];
const pos = XS.map((x, i) => [x / 1060 * 9.9 - .35, YS[i] / 100 + .3 - .9]);
const roadPath = "M30 140 H960 C1050 140 1050 400 960 400 H40";
const dots = XS.map((x, i) => `<circle cx="${x}" cy="${YS[i]}" r="13" fill="#1a1820" stroke="${ACC[i % ACC.length]}" stroke-width="5"/>`).join("");
pages.push(`<div class="pg"><div class="k">Part 2</div><h1 style="margin-top:6px">The road ahead</h1><p class="mut" style="margin-top:6px;font-size:13px">Ten releases, in order. Each one adds features and a new way to see them.</p>
<div class="road"><svg viewBox="0 0 1060 560" preserveAspectRatio="none"><path d="${roadPath}" stroke="#3a1f6e" stroke-width="30" fill="none" stroke-linecap="round"/><path d="${roadPath}" stroke="#b794ff" stroke-width="2" stroke-dasharray="10 12" fill="none"/>${dots}</svg>
${FUTURE.map((f, i) => `<div class="stop" style="left:${pos[i][0]}in;top:${pos[i][1] + .9}in"><span class="v" style="color:${ACC[i % ACC.length]}">${f.v}</span><b>${esc(f.name)}</b><p>${esc(f.tagline)}</p></div>`).join("")}</div>${foot(++n)}</div>`);

// release pages
FUTURE.forEach((f, i) => {
  pages.push(`<div class="pg rel"><div class="top"><span class="vv">${f.v}</span><div><div class="k">Release ${i + 1} of 10</div><h2>${esc(f.name)}</h2></div><span class="size">${f.size} release</span></div>
  <div class="tag">${esc(f.tagline)}</div><div class="left"><p>${esc(f.goal)}</p><div class="k" style="margin:14px 0 6px">What's in it</div><ul>${f.features.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
  <img class="shot" src="${img(jobs[i].file)}"><div class="lay"><span class="k">Layout idea</span><br>${esc(f.layout)}</div><div class="done"><b style="color:#f3f2f6">Done when:</b> ${esc(f.done)}</div>${foot(++n)}</div>`);
});

// bonus
for (let p = 0; p < 2; p++) {
  const two = BONUS.slice(p * 2, p * 2 + 2);
  pages.push(`<div class="pg"><div class="k">Part 3 · Bonus layouts ${p + 1} of 2</div><h1 style="margin-top:6px">${p ? "More ways to see Omnex" : "Four more ways to see Omnex"}</h1><p class="mut" style="margin-top:6px;font-size:13px">Layouts that could ship as options in any release, chosen in Settings like a theme.</p>
  <div class="bonus">${two.map((b, k) => `<div><img src="${img(jobs[10 + p * 2 + k].file)}"><b>${esc(b.name)}</b><p>${esc(b.text)}</p></div>`).join("")}</div>${foot(++n)}</div>`);
}

// closing
pages.push(`<div class="pg" style="display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center">${hex(90, "#b794ff", 2)}<h1 style="margin-top:20px">Pick what's next</h1>
<p class="mut" style="font-size:14px;line-height:1.6;max-width:6in;margin-top:12px">This document is a set of ideas. To make any release official, it is added to the plan in docs/roadmap.json, which updates the roadmap inside the app and the build roadmap PDF.</p>
<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-top:30px;width:8.6in">${FUTURE.map((f, i) => `<div style="padding:10px;border-radius:9px;background:rgba(42,40,48,.86);border:1px solid #3b3843;font-size:11px"><b style="color:${ACC[i % ACC.length]};font-size:16px">${f.v}</b><br>${esc(f.name)}</div>`).join("")}</div>${foot(++n)}</div>`);

const printHtml = process.env.PRINT_HTML || join(work, "print.html");
writeFileSync(printHtml, `<!doctype html><html><head><meta charset="utf-8"><title>Omnex: the next chapter</title><style>${css}</style></head><body>${pages.join("")}</body></html>`);
await run(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(work, "pdf")}`, "--virtual-time-budget=8000", `--print-to-pdf=${OUT}`, pathToFileURL(printHtml).href], { windowsHide: true });
console.log(`wrote ${OUT} (${pages.length} pages)`);
