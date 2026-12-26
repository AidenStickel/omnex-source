// Builds docs/Omnex_200_New_Ideas.pdf from ideas.mjs. Deterministic, no network; headless Edge prints the PDF.
//   node docs/ideas-next-200/build.mjs
// Ideas only: the official plan stays in docs/roadmap.json.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { CATEGORIES, PICKS, TAGS, EFFORT } from "./ideas.mjs";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "Omnex_200_New_Ideas.pdf");
const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const logo = `data:image/png;base64,${readFileSync(join(here, "..", "..", "src", "assets", "omnex-logo.png")).toString("base64")}`;

// ---------- checks: 200 ideas, 20 per area, no repeats of earlier idea lists ----------
const all = CATEGORIES.flatMap((c, ci) => c.ideas.map(([n, d, t, e]) => ({ n, d, t, e, ci, cat: c.name })));
all.forEach((x, i) => (x.id = i + 1));
if (CATEGORIES.length !== 10 || CATEGORIES.some((c) => c.ideas.length !== 20)) throw new Error("Expected 10 areas of 20 ideas");
const key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
if (new Set(all.map((x) => key(x.n))).size !== 200) throw new Error("Duplicate idea names");
for (const x of all) { if (!TAGS[x.t] || !EFFORT[x.e]) throw new Error(`Bad tag/effort on ${x.n}`); if (/[A-Za-z]$/.test(x.d)) throw new Error(`Unfinished sentence: ${x.n}`); }
const old = new Set();
Object.values(JSON.parse(readFileSync(join(here, "..", "roadmap-2027", "ideas-200.json"), "utf8"))).flat().forEach((x) => old.add(key(x[0])));
const f100 = JSON.parse(readFileSync(join(here, "..", "features-100.json"), "utf8"));
(Array.isArray(f100) ? f100 : f100.features || Object.values(f100).flat()).forEach((x) => old.add(key(x.name || x.title || x[0])));
const repeats = all.filter((x) => old.has(key(x.n)));
if (repeats.length) throw new Error("Repeats earlier ideas: " + repeats.map((x) => x.n).join(", "));
const picks = PICKS.map((p) => all.find((x) => x.n === p) || (() => { throw new Error(`Pick not found: ${p}`); })());
if (picks.length !== 20) throw new Error("Expected 20 picks");

// ---------- styles ----------
const ACC = ["#6d3fd9", "#0f766e", "#b45309", "#1d4ed8", "#9d174d", "#4d7c0f", "#7c2d12", "#0e7490", "#334155", "#6b21a8"];
const TAGC = { Q: ["#e6f4f1", "#0f766e"], S: ["#efe9fd", "#5b2bc4"], P: ["#fdf1e2", "#9a4a06"], F: ["#e9edf3", "#334155"] };
const num = (i) => String(i).padStart(3, "0");
const chip = (t) => `<span class="chip" style="background:${TAGC[t][0]};color:${TAGC[t][1]}">${TAGS[t]}</span>`;
const dots = (e) => `<span class="eff" title="${EFFORT[e]}">${[1, 2, 3].map((k) => `<i class="${k <= ({ S: 1, M: 2, L: 3 })[e] ? "on" : ""}"></i>`).join("")}<em>${EFFORT[e]}</em></span>`;
const hexPath = "M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z";
const hexes = (() => { let s = ""; for (let r = 0; r < 9; r++) for (let c = 0; c < 7; c++) { const x = c * 54 + (r % 2) * 27, y = r * 47; s += `<path transform="translate(${x} ${y}) scale(1.6)" d="${hexPath}" fill="none" stroke="#6d3fd9" stroke-opacity="${(0.05 + ((r * 7 + c) % 5) * 0.035).toFixed(3)}" stroke-width="1"/>`; } return s; })();

const css = `@page{size:8.5in 11in;margin:0}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#1c1a22;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:8.5in;height:11in;position:relative;overflow:hidden;page-break-after:always;background:#fbfaf8;padding:.6in .6in .7in}
h1,h2,.disp{font-family:"Segoe UI Variable Display","Segoe UI",sans-serif}
.k{font-size:8.5px;letter-spacing:2.4px;font-weight:700;text-transform:uppercase;color:#6d3fd9}
.mut{color:#6b6676}.foot{position:absolute;left:.6in;right:.6in;bottom:.3in;display:flex;justify-content:space-between;font-size:8px;color:#9a95a3;border-top:1px solid #e7e4ec;padding-top:6px}
.chip{font-size:7.5px;font-weight:700;letter-spacing:.3px;padding:2px 6px;border-radius:999px;white-space:nowrap}
.eff{display:inline-flex;align-items:center;gap:2px}.eff i{width:5px;height:5px;border-radius:50%;background:#dcd8e3}.eff i.on{background:#1c1a22}.eff em{font-style:normal;font-size:7.5px;color:#8a8594;margin-left:4px}
/* cover */
.cover{background:linear-gradient(160deg,#ffffff 0%,#f6f2fd 55%,#efe8fc 100%);padding:.8in}
.cover .hx{position:absolute;right:-.4in;top:-.2in;opacity:1}.cover h1{font-size:60px;line-height:1.02;font-weight:700;letter-spacing:-1.5px;margin-top:2.6in}
.cover h1 span{color:#6d3fd9}.cover .sub{font-size:15px;line-height:1.55;color:#4a4553;max-width:5.4in;margin-top:18px}
.stats{display:flex;gap:28px;margin-top:40px}.stats div{border-left:2px solid #6d3fd9;padding-left:12px}.stats b{display:block;font-size:26px;font-weight:700}.stats span{font-size:10px;color:#6b6676}
/* overview */
.ov{width:100%;border-collapse:collapse;margin-top:18px;font-size:10px}.ov th{text-align:left;font-size:8px;letter-spacing:1.5px;text-transform:uppercase;color:#8a8594;padding:6px 8px;border-bottom:1.5px solid #1c1a22}
.ov td{padding:9px 8px;border-bottom:1px solid #e7e4ec;vertical-align:top}.ov td.n{font-weight:700;font-size:14px;width:.45in}.ov b{font-size:11px}
.bar{display:flex;height:8px;width:1.6in;border-radius:4px;overflow:hidden;margin-top:3px}.legend{display:grid;grid-template-columns:1fr 1fr;gap:10px 26px;margin-top:16px;font-size:10px;line-height:1.5}
.legend div{display:flex;gap:10px;align-items:flex-start}
/* category */
.band{position:absolute;left:0;top:0;width:100%;height:1.4in;padding:.4in .6in 0;color:#fff}
.band .big{position:absolute;right:.6in;top:.24in;font-size:84px;font-weight:700;opacity:.22;line-height:1}
.band h2{font-size:28px;font-weight:700;margin-top:4px}.band p{font-size:11px;opacity:.9;margin-top:4px;max-width:5.6in}
.grid{position:absolute;left:.6in;right:.6in;top:1.62in;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:.8in;gap:.08in .22in}
.idea{border-top:1.5px solid #1c1a22;padding-top:6px}.idea .h{display:flex;align-items:center;gap:6px}.idea .no{font-size:8.5px;font-weight:700;color:var(--c);font-variant-numeric:tabular-nums}
.idea b{font-size:11px;flex:1}.idea p{font-size:8.6px;line-height:1.45;color:#3d3946;margin-top:3px}.idea .m{display:flex;gap:8px;align-items:center;margin-top:4px}
/* picks */
.pk{display:grid;grid-template-columns:1fr 1fr;gap:8px 18px;margin-top:14px}.pk .it{display:flex;gap:10px;padding:7px 10px;border-radius:8px;background:#fff;border:1px solid #e7e4ec}
.pk .r{font-size:22px;font-weight:700;color:#6d3fd9;width:.4in;line-height:1}.pk b{font-size:11px}.pk p{font-size:8.2px;line-height:1.4;color:#3d3946;margin-top:2px}.pk .c{font-size:7.5px;letter-spacing:1.2px;text-transform:uppercase;color:#8a8594;margin-top:3px}
/* index */
.ix{column-count:4;column-gap:.2in;margin-top:14px;font-size:7.8px;line-height:1.5}.ix h4{font-size:8px;letter-spacing:1.4px;text-transform:uppercase;margin:8px 0 2px;break-after:avoid}.ix div{display:flex;gap:6px}.ix span{color:#9a95a3;min-width:18px;font-variant-numeric:tabular-nums}`;

let pageNo = 0;
const foot = () => `<div class="foot"><span>Omnex · 200 new ideas · November 2026 · ideas, not commitments</span><span>${++pageNo}</span></div>`;
const pages = [];
const count = (list, t) => list.filter((x) => x.t === t).length;

// cover
pageNo++;
pages.push(`<div class="pg cover"><svg class="hx" width="420" height="440">${hexes}</svg><img src="${logo}" style="width:64px">
<div class="k" style="margin-top:14px">Feature ideas · November 2026</div>
<h1 class="disp">200 new ideas<br>for <span>Omnex</span></h1>
<p class="sub">New features, quality-of-life improvements and standout capabilities for an all-in-one AI dashboard: one place to run every model, account, workflow, document and device you use.</p>
<div class="stats"><div><b>200</b><span>new ideas</span></div><div><b>10</b><span>areas of the app</span></div><div><b>${count(all, "Q")}</b><span>quality of life</span></div><div><b>${count(all, "S")}</b><span>standout features</span></div><div><b>${count(all, "P")}</b><span>power-user tools</span></div></div>
<p class="mut" style="position:absolute;left:.8in;bottom:.6in;font-size:9px;max-width:5.6in;line-height:1.5">None of these repeat an idea from the earlier 200-idea and 100-feature lists or the 5.7 to 7.0 roadmap. Each one is written to work with what Omnex already does today.</p></div>`);

// overview
const seg = (list) => ["Q", "S", "P", "F"].map((t) => { const n = count(list, t); return n ? `<i style="width:${n * 5}%;background:${TAGC[t][1]}"></i>` : ""; }).join("");
pages.push(`<div class="pg"><div class="k">Overview</div><h1 style="font-size:30px;margin-top:4px">Ten areas, twenty ideas each</h1>
<p class="mut" style="font-size:11px;margin-top:6px;line-height:1.55;max-width:6.6in">Every idea is labelled with what kind of improvement it is and roughly how much work it would take, so the list can be turned into releases quickly.</p>
<div class="legend"><div>${chip("Q")}<span>Removes friction from something you already do every day.</span></div><div>${chip("S")}<span>A capability that sets Omnex apart from single-provider apps.</span></div>
<div>${chip("P")}<span>Depth for heavy users: more control, more visibility, more automation.</span></div><div>${chip("F")}<span>Groundwork that opens Omnex to new platforms.</span></div>
<div>${dots("S")}<span>A few days of work.</span></div><div>${dots("M")}<span>Fits inside one release.</span></div><div>${dots("L")}<span>Spans several releases.</span></div></div>
<table class="ov"><tr><th>#</th><th>Area</th><th>What it covers</th><th>Mix</th></tr>
${CATEGORIES.map((c, i) => { const list = all.filter((x) => x.ci === i); return `<tr><td class="n" style="color:${ACC[i]}">${String(i + 1).padStart(2, "0")}</td><td style="width:1.6in"><b>${esc(c.name)}</b><div class="mut" style="font-size:8.5px">Ideas ${num(list[0].id)}–${num(list[19].id)}</div></td><td style="color:#3d3946;line-height:1.45">${esc(c.intro)}</td><td style="width:1.75in"><div class="bar">${seg(list)}</div><div class="mut" style="font-size:8px;margin-top:3px">${count(list, "Q")} QoL · ${count(list, "S")} standout · ${count(list, "P")} power${count(list, "F") ? ` · ${count(list, "F")} foundation` : ""}</div></td></tr>`; }).join("")}</table>${foot()}</div>`);

// picks
pages.push(`<div class="pg"><div class="k">Where to start</div><h1 style="font-size:30px;margin-top:4px">Twenty to build first</h1>
<p class="mut" style="font-size:11px;margin-top:6px;line-height:1.55;max-width:6.6in">The ideas with the best balance of everyday value, effort and how much they set Omnex apart. Together they would make a strong 5.7 to 6.0 run.</p>
<div class="pk">${picks.map((x, i) => `<div class="it"><span class="r">${i + 1}</span><div><b>${esc(x.n)}</b><div class="c">${esc(x.cat)} · idea ${num(x.id)}</div><p>${esc(x.d)}</p></div></div>`).join("")}</div>${foot()}</div>`);

// areas
CATEGORIES.forEach((c, i) => {
  const list = all.filter((x) => x.ci === i);
  pages.push(`<div class="pg"><div class="band" style="background:linear-gradient(120deg,${ACC[i]},${ACC[i]}dd)"><span class="big">${String(i + 1).padStart(2, "0")}</span><div class="k" style="color:#fff;opacity:.85">Area ${i + 1} of 10 · ideas ${num(list[0].id)}–${num(list[19].id)}</div><h2>${esc(c.name)}</h2><p>${esc(c.intro)}</p></div>
  <div class="grid" style="--c:${ACC[i]}">${list.map((x) => `<div class="idea"><div class="h"><span class="no">${num(x.id)}</span><b>${esc(x.n)}</b></div><p>${esc(x.d)}</p><div class="m">${chip(x.t)}${dots(x.e)}</div></div>`).join("")}</div>${foot()}</div>`);
});

// index
pages.push(`<div class="pg"><div class="k">Index</div><h1 style="font-size:30px;margin-top:4px">All 200 at a glance</h1>
<div class="ix">${CATEGORIES.map((c, i) => `<h4 style="color:${ACC[i]}">${String(i + 1).padStart(2, "0")} · ${esc(c.name)}</h4>${all.filter((x) => x.ci === i).map((x) => `<div><span>${num(x.id)}</span>${esc(x.n)}</div>`).join("")}`).join("")}</div>${foot()}</div>`);

const work = mkdtempSync(join(tmpdir(), "omnex-ideas-200-"));
const printHtml = process.env.PRINT_HTML || join(work, "print.html");
writeFileSync(printHtml, `<!doctype html><html><head><meta charset="utf-8"><title>200 new ideas for Omnex</title><style>${css}</style></head><body>${pages.join("")}</body></html>`);
await run(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(work, "pdf")}`, "--virtual-time-budget=6000", `--print-to-pdf=${OUT}`, pathToFileURL(printHtml).href], { windowsHide: true });
console.log(`wrote ${OUT} (${pages.length} pages, ${all.length} ideas)`);
