// Omnex 5.10 "Coding cockpit" plan (owner request, 2026-12-04) -> docs/Omnex_Coding_Cockpit_Plan.pdf
// Scores coding in Omnex, the Claude app and the Codex app on ten areas, then lays out the 5.10 features,
// build order and acceptance check that take Omnex to 9.1. Content lives in content.mjs.
// Usage: PLAYWRIGHT_CORE=<path> [SHOTS=<dir for page PNGs>] node docs/coding-9/build.mjs   (uses Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { META, CATS, EVIDENCE, HOW, FEATURES, PHASES, CHECK, RISKS, DECISIONS, ZERO, ASSUME, REFS } from "./content.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const b64 = (p) => fs.readFileSync(p).toString("base64");
const LOGO = "data:image/png;base64," + b64(path.join(root, "mobile/assets/omnex-mark.png"));
const FONT = [400, 500, 600, 700]
  .map((w) => `@font-face{font-family:"PJS";font-weight:${w};src:url(data:font/woff2;base64,${b64(path.join(root, `node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-${w}-normal.woff2`))}) format("woff2")}`)
  .join("");

// ---- citations: [[key]] -> [n] in order of first use (IEEE) ----
const used = [];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const T = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[\[([a-z0-9]+)\]\]/g, (_, k) => {
      if (!REFS[k]) throw new Error("Unknown reference: " + k);
      let i = used.indexOf(k);
      if (i < 0) i = used.push(k) - 1;
      return `<span class="c">[${i + 1}]</span>`;
    });

// ---- scores ----
const avg = (key) => CATS.reduce((a, c) => a + c[key], 0) / CATS.length;
const fmt = (x) => x.toFixed(1);
const S = { claude: avg("claude"), codex: avg("codex"), now: avg("now"), next: avg("next") };
// Every area's lifts must add up to next - now, so the phase scores can't drift from the table.
for (const c of CATS) {
  const lift = FEATURES.reduce((a, f) => a + (f.lift[c.id] ?? 0), 0);
  if (lift !== c.next - c.now) throw new Error(`${c.id}: lifts add to ${lift}, expected ${c.next - c.now}`);
}
const climb = [{ label: "Omnex 5.9.0 today", score: S.now }];
let run = S.now;
for (const p of PHASES) {
  run += FEATURES.filter((f) => f.phase === p.id).reduce((a, f) => a + Object.values(f.lift).reduce((x, y) => x + y, 0), 0) / CATS.length;
  climb.push({ label: `Phase ${p.id} · ${p.name}`, score: run });
}
const catName = Object.fromEntries(CATS.map((c) => [c.id, c.name]));
const EX = [
  `Coding in Omnex scores ${fmt(S.now)} out of 10 today, against ${fmt(S.claude)} for the Claude app and ${fmt(S.codex)} for the Codex app.`,
  "Omnex runs the same coding agents, so the gap is in the app around them.",
  `The 5.10 update adds ${FEATURES.length} features in five phases and lifts Omnex to ${fmt(S.next)}.`,
  "The biggest gains are agent sessions inside Omnex, a worktree for each session, line-by-line review, and pull requests with auto-fix.",
  `The roadmap file now lists 5.10 as the next update, and six decisions wait for you.`,
].join(" ");

// ---- charts (hand-written SVG) ----
const NOWC = "#6b5ca8", NEXTC = "#b49cfb", REF = "#9a9a9a";
function dumbbell() {
  const W = 690, rowH = 27, top = 30, left = 176, right = 118, plotW = W - left - right;
  const x = (v) => left + (v / 10) * plotW;
  const H = top + CATS.length * rowH + 22;
  let g = "";
  for (let t = 0; t <= 10; t += 2) g += `<line x1="${x(t)}" y1="${top - 8}" x2="${x(t)}" y2="${H - 18}" stroke="#2a2a2a"/><text x="${x(t)}" y="${H - 4}" fill="#8f8f8f" font-size="10" text-anchor="middle">${t}</text>`;
  CATS.forEach((c, i) => {
    const y = top + i * rowH + 10;
    g += `<g><title>${esc(c.name)}: Omnex ${c.now} now, ${c.next} after 5.10, Claude app ${c.claude}</title>`;
    g += `<text x="0" y="${y + 4}" fill="#e6e6e6" font-size="11">${esc(c.name)}</text>`;
    g += `<line x1="${x(c.claude)}" y1="${y - 8}" x2="${x(c.claude)}" y2="${y + 8}" stroke="${REF}" stroke-width="2" stroke-linecap="round"/>`;
    if (c.next !== c.now) g += `<line x1="${x(c.now)}" y1="${y}" x2="${x(c.next)}" y2="${y}" stroke="${NEXTC}" stroke-opacity=".45" stroke-width="2"/>`;
    g += `<circle cx="${x(c.now)}" cy="${y}" r="5" fill="#181818" stroke="${NOWC}" stroke-width="2.5"/>`;
    g += `<circle cx="${x(c.next)}" cy="${y}" r="5" fill="${NEXTC}" stroke="#181818" stroke-width="2"/>`;
    g += `<text x="${W - right + 14}" y="${y + 4}" fill="#cfcfcf" font-size="10.5">${c.now === c.next ? c.now : `${c.now} → ${c.next}`}<tspan fill="#8f8f8f"> · Claude ${c.claude}</tspan></text></g>`;
  });
  const legend = `<div class="lg"><span><i class="ring" style="border-color:${NOWC}"></i>Omnex 5.9.0</span><span><i style="background:${NEXTC}"></i>Omnex after 5.10</span><span><i class="tick" style="background:${REF}"></i>Claude app</span></div>`;
  return `<div class="viz"><div class="vt">Score by area, out of 10</div>${legend}<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Omnex scores by area now and after 5.10, with the Claude app for reference. The table in Part 1 lists every number.">${g}</svg></div>`;
}
function climbChart() {
  const W = 690, rowH = 30, left = 176, right = 60, plotW = W - left - right;
  const x = (v) => left + (v / 10) * plotW;
  const H = climb.length * rowH + 26;
  let g = "";
  const mark = (v, label, dy) => `<line x1="${x(v)}" y1="4" x2="${x(v)}" y2="${H - 20}" stroke="${REF}" stroke-dasharray="3 3"/><text x="${x(v)}" y="${H - 6 + dy}" fill="#a6a6a6" font-size="9.5" text-anchor="middle">${label}</text>`;
  climb.forEach((c, i) => {
    const y = 8 + i * rowH;
    g += `<g><title>${esc(c.label)}: ${fmt(c.score)}</title><text x="0" y="${y + 13}" fill="#e6e6e6" font-size="11">${esc(c.label)}</text>`;
    g += `<path d="M${left},${y + 3} h${x(c.score) - left - 4} a4,4 0 0 1 4,4 v10 a4,4 0 0 1 -4,4 h-${x(c.score) - left - 4} z" fill="${i === 0 ? NOWC : NEXTC}"/>`;
    g += `<text x="${x(c.score) + 8}" y="${y + 14}" fill="#e6e6e6" font-size="11" font-weight="600">${fmt(c.score)}</text></g>`;
  });
  g += mark(S.claude, `Claude app ${fmt(S.claude)}`, 0);
  return `<div class="viz"><div class="vt">How the score climbs, phase by phase</div><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Omnex coding score after each phase: ${climb.map((c) => fmt(c.score)).join(", ")}. The Claude app scores ${fmt(S.claude)}.">${g}</svg></div>`;
}

// ---- blocks, packed into A4 pages by the paginator below ----
const B = [];
const add = (html, o = {}) => B.push({ html, ...o });
const SECTIONS = [
  ["s-score", "How coding is scored"],
  ["s-feat", "The 5.10 update"],
  ["s-order", "Build order"],
  ["s-check", "The 9/10 check"],
  ["s-dec", "Risks and decisions"],
  ["s-refs", "Assumptions and references"],
];
const head = (id, kicker, title, lead) =>
  add(`<div class="k">${esc(kicker)}</div><h2>${esc(title)}</h2>${lead ? `<p class="lead">${T(lead)}</p>` : ""}`, { anchor: id, brk: true, keep: true });

// Cover
add(`<div class="brand"><img src="${LOGO}" alt=""><span class="k">${esc(META.kicker)}</span></div><h1>${esc(META.title)}</h1><p class="sub">${esc(META.sub)}</p><p class="m">${esc(META.baseline)}</p>`);
add(`<div class="px"><div><div class="k">Purpose</div><p>${esc(META.purpose)}</p></div><div><div class="k">EX</div><p>${esc(EX)}</p></div></div>`);
add(`<div class="tiles">
<div class="tile"><b>${fmt(S.now)}<small> → ${fmt(S.next)}</small></b><span>Omnex coding score, today and after 5.10</span></div>
<div class="tile"><b>${fmt(S.claude)}<small> / ${fmt(S.codex)}</small></b><span>the Claude app and the Codex app on the same scale</span></div>
<div class="tile"><b>${FEATURES.length}<small> features</small></b><span>in five phases, N143 to N153 on the roadmap</span></div></div>`);
add(dumbbell());
add(`<div class="toc"><div class="k">Inside</div>${SECTIONS.map(([id, t], i) => `<div><span>${i + 1}. ${esc(t)}</span><i></i><span data-toc="${id}"></span></div>`).join("")}</div>`);

// 1. Scoring
head("s-score", "Part 1", "How coding is scored", "Ten areas, each scored 0 to 10 and weighted equally. A 9 means an area matches the best coding app.");
add(`<div class="hd s5"><span>Area</span><span>What a 9 looks like</span><span class="r">Claude</span><span class="r">Codex</span><span class="r">Omnex</span></div>`, { keep: true });
for (const c of CATS) {
  add(`<div class="row s5"><div class="n">${esc(c.name)}</div><div><p>${esc(c.nine)}</p><p class="m sm">Omnex today: ${T(c.why)}</p></div><div class="r v">${c.claude}</div><div class="r v">${c.codex}</div><div class="r v"><b class="${c.now < 7 ? "lo" : ""}">${c.now}</b><span class="m"> → ${c.next}</span></div></div>`, { tight: true });
}
add(`<div class="row s5 tot"><div class="n">Score</div><div class="m">Average of the ten areas</div><div class="r v">${fmt(S.claude)}</div><div class="r v">${fmt(S.codex)}</div><div class="r v"><b>${fmt(S.now)}</b><span class="m"> → ${fmt(S.next)}</span></div></div>`, { tight: true });
add(`<div class="g2" style="margin-top:12px"><div class="box"><div class="lab">Claude app (Code tab)</div><p>${T(EVIDENCE.claude)}</p></div><div class="box"><div class="lab">Codex app</div><p>${T(EVIDENCE.codex)}</p></div></div><p class="note">${esc(EVIDENCE.note)}</p>`);

// 2. Features
head("s-feat", "Part 2", "The 5.10 update", `${FEATURES.length} features. Each one names the area it lifts and the test that proves it works.`);
add(`<h3 class="st">How it works</h3>`, { keep: true });
add(`<div class="g3">${HOW.map(([t, d]) => `<div class="box"><h3>${esc(t)}</h3><p class="m">${T(d)}</p></div>`).join("")}</div>`);
for (const f of FEATURES) {
  const lifts = Object.entries(f.lift).map(([k, v]) => `<span class="b up">${esc(catName[k])} +${v}</span>`).join("") || `<span class="b sz">Keeps Omnex ahead on limits</span>`;
  add(`<div class="feat"><div class="fh"><span class="id">${f.id}</span><h3>${esc(f.name)}</h3><span class="b ph">Phase ${f.phase}</span><span class="b sz">Size ${f.size}</span>${lifts}</div>
<div class="fg"><div><div class="lab">What you get</div><p>${T(f.get)}</p></div><div><div class="lab">How</div><p>${T(f.how)}</p><div class="lab t2">Done when</div><p>${T(f.done)}</p></div></div></div>`);
}

// 3. Order
head("s-order", "Part 3", "Build order", "Five phases. Each one builds on the one before it.");
add(`<div class="phases">${PHASES.map((p) => `<div class="box"><div class="num">${p.id}</div><h3>${esc(p.name)}</h3><p class="m">${esc(p.text)}</p><ul>${FEATURES.filter((f) => f.phase === p.id).map((f) => `<li>${esc(f.name)}</li>`).join("")}</ul></div>`).join("")}</div>`);
add(climbChart());
add(`<div class="box"><div class="lab">Costs no AI tokens</div><ul>${ZERO.map((z) => `<li>${T(z)}</li>`).join("")}</ul></div>`);

// 4. Check
head("s-check", "Part 4", "The 9/10 check", "Run these eight tasks on a sample project before release. All eight must pass, then the ten areas are scored again. The target is 9.0 or more, with no area below 8.");
add(`<div class="box"><ol class="chk">${CHECK.map((c) => `<li>${esc(c)}</li>`).join("")}</ol></div>`);

// 5. Risks and decisions
head("s-dec", "Part 5", "Risks and decisions", null);
add(`<div class="box"><div class="lab">Risks and how the plan handles them</div>${RISKS.map(([t, d]) => `<p><b>${esc(t)}.</b> ${T(d)}</p>`).join("")}</div>`);
add(`<h3 class="st">Decisions for you</h3>`, { keep: true });
add(`<div class="box"><ol class="dec">${DECISIONS.map(([t, q]) => `<li><b>${esc(t)}.</b> ${esc(q)}</li>`).join("")}</ol></div>`);

// 6. Assumptions and references
head("s-refs", "Part 6", "Assumptions and references", null);
add(`<div class="box"><div class="lab">Assumptions and inferences</div><ul>${ASSUME.map((a) => `<li>${T(a)}</li>`).join("")}</ul></div>`);
add(`<h3 class="st">References</h3>`, { keep: true });
const refBlocks = () =>
  used.map((k, i) => {
    const r = REFS[k];
    return { html: `<div class="ref"><span>[${i + 1}]</span><span>${esc(r.a)}, "${esc(r.t)}${/[?!]$/.test(r.t) ? "" : ","}" ${esc(r.s)}.${r.u ? ` [Online]. Available: ${esc(r.u)}. Accessed: Dec. 4, 2026.` : ""}</span></div>`, tight: true };
  });

const CSS = `${FONT}
@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#111}
body{font-family:"PJS","Segoe UI",sans-serif;color:#ededed;font-size:10.6px;line-height:1.46;-webkit-print-color-adjust:exact;print-color-adjust:exact}
p{margin:0 0 4px}ul,ol{margin:2px 0 0 15px;padding:0}li{margin:2.5px 0}b{font-weight:600}code{font-family:Consolas,monospace;font-size:9.6px;background:#232323;border-radius:3px;padding:0 3px;color:#e2d8ff;white-space:nowrap}
.pg{width:210mm;height:297mm;padding:44px 46px 0;position:relative;overflow:hidden;page-break-after:always;background:#111}.pg:last-child{page-break-after:auto}
.pg-foot{position:absolute;left:46px;right:46px;bottom:20px;display:flex;justify-content:space-between;color:#7d7d7d;font-size:9px;border-top:1px solid #222;padding-top:7px}
#src{width:calc(210mm - 92px);position:absolute;left:0;top:0;visibility:hidden}
.blk{display:flow-root;margin:0 0 11px}.blk.tight{margin:0}
h1{font-size:40px;line-height:1.06;margin:16px 0 10px;letter-spacing:-.02em;font-weight:700}h2{font-size:21px;margin:2px 0 5px;font-weight:700;letter-spacing:-.01em}
h3{font-size:12.2px;margin:0 0 3px;font-weight:600}h3.st{margin:6px 0 -3px;font-size:13px}
.k{font-size:9.4px;letter-spacing:.13em;text-transform:uppercase;color:#b49cfb;font-weight:600}.m{color:#a6a6a6}.sm{font-size:9.6px}.c{color:#b49cfb;white-space:nowrap}
.sub{font-size:15px;color:#d6d6d6;max-width:580px;margin:0 0 8px;line-height:1.4}.lead{font-size:12px;color:#cfcfcf;max-width:640px;margin:0}
.brand{display:flex;align-items:center;gap:12px}.brand img{width:46px;height:46px;border-radius:11px}
.box{border:1px solid #2a2a2a;border-radius:8px;background:#181818;padding:11px 14px}
.px{display:grid;grid-template-columns:1fr 2.1fr;gap:12px}.px>div{border:1px solid #2a2a2a;border-left:3px solid #b49cfb;border-radius:8px;background:#181818;padding:11px 14px}.px p{font-size:11.6px;margin:4px 0 0;color:#e2e2e2}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.tile{border:1px solid #2a2a2a;border-radius:8px;background:#181818;padding:12px 14px}
.tile b{display:block;font-size:34px;font-weight:700;line-height:1.1}.tile small{font-size:16px;color:#a6a6a6;font-weight:500}.tile span{color:#b9b9b9;font-size:10.4px}
.viz{border:1px solid #2a2a2a;border-radius:8px;background:#181818;padding:13px 16px}.vt{font-weight:600;font-size:12.2px;margin-bottom:6px}
.lg{display:flex;gap:18px;font-size:10px;color:#cfcfcf;margin-bottom:6px}.lg i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:-1px}.lg i.ring{border:2.5px solid;background:transparent}.lg i.tick{width:3px;height:12px;border-radius:2px;vertical-align:-2px}
.toc{display:grid;grid-template-columns:1fr 1fr;column-gap:28px}.toc>.k{grid-column:1/-1;margin-bottom:2px}.toc>div{display:flex;align-items:baseline;gap:8px;padding:3px 0;font-size:11px}.toc i{flex:1;border-bottom:1px dotted #3a3a3a}
.g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}.g3{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.note{margin:9px 0 0;padding:8px 12px;border-left:3px solid #b49cfb;background:#181818;border-radius:0 6px 6px 0;font-size:11px}
.lab{font-size:8.6px;letter-spacing:.1em;text-transform:uppercase;color:#8f8f8f;font-weight:600;margin-bottom:3px}.lab.t2{margin-top:6px;color:#b49cfb}
.hd,.row{display:grid;gap:14px}.s5{grid-template-columns:140px 1fr 46px 46px 66px}
.hd{color:#8f8f8f;font-size:8.8px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;padding:2px 0 5px;border-bottom:1px solid #333}
.row{border-bottom:1px solid #232323;padding:8px 0 5px}.row .n{font-weight:600;font-size:11.2px;line-height:1.3}.r{text-align:right}.v{font-size:13px;font-weight:600}
.lo{color:#f3a7ad}.tot{border-top:1px solid #444;border-bottom:none}.tot .v{font-size:14px}
.b{display:inline-block;border-radius:4px;padding:1px 6px;font-size:9px;font-weight:600;white-space:nowrap;line-height:1.5}
.ph{background:#2b2440;color:#cbb8ff}.sz{border:1px solid #363636;color:#a6a6a6}.up{background:#16361f;color:#8ee3a2}
.feat{border:1px solid #2a2a2a;border-radius:8px;background:#181818;padding:11px 14px}
.fh{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:6px}.fh h3{margin:0 6px 0 0;font-size:13px}.id{font-size:9.5px;color:#8f8f8f;font-weight:600}
.fg{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.num{font-size:18px;font-weight:700;color:#b49cfb;line-height:1;margin-bottom:5px}
.phases{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.phases .box{padding:10px 11px}.phases ul{margin-left:13px}
ol.chk li,ol.dec li{margin:6px 0}ol.chk,ol.dec{margin-left:17px}
.ref{display:grid;grid-template-columns:26px 1fr;gap:4px;font-size:9.4px;color:#bdbdbd;padding:2.4px 0;overflow-wrap:anywhere}.ref span:first-child{color:#b49cfb}`;

const blocksHtml = (list) =>
  list.map((b) => `<div class="blk${b.tight ? " tight" : ""}"${b.keep ? ' data-keep="1"' : ""}${b.brk ? ' data-brk="1"' : ""}${b.anchor ? ` data-anchor="${b.anchor}"` : ""}>${b.html}</div>`).join("");
const body = blocksHtml(B) + blocksHtml(refBlocks());
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Omnex: Coding cockpit plan</title><style>${CSS}</style></head><body><div id="src">${body}</div></body></html>`;

const browser = await chromium.launch({ channel: "msedge" });
const p = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 1.5 });
await p.setContent(html, { waitUntil: "load" });
await p.evaluate(() => document.fonts.ready);
const pages = await p.evaluate(() => {
  const src = document.getElementById("src");
  const blocks = [...src.children];
  const probe = document.createElement("div");
  probe.className = "pg";
  document.body.appendChild(probe);
  const H = probe.clientHeight - parseFloat(getComputedStyle(probe).paddingTop) - 52;
  probe.remove();
  const h = blocks.map((el) => el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom));
  const out = [[]];
  let y = 0;
  blocks.forEach((b, i) => {
    let need = h[i];
    for (let j = i; j < blocks.length - 1 && blocks[j].dataset.keep; j++) need += h[j + 1];
    if (out.at(-1).length && (b.dataset.brk || y + need > H)) { out.push([]); y = 0; }
    if (h[i] > H) throw new Error("A block is taller than a page: " + b.textContent.slice(0, 60));
    out.at(-1).push(i);
    y += h[i];
  });
  const anchors = {};
  out.forEach((items, n) => {
    const pg = document.createElement("div");
    pg.className = "pg";
    for (const i of items) { if (blocks[i].dataset.anchor) anchors[blocks[i].dataset.anchor] = n + 1; pg.appendChild(blocks[i]); }
    const f = document.createElement("div");
    f.className = "pg-foot";
    f.innerHTML = `<span>Omnex · Coding cockpit plan (5.10)</span><span>Page ${n + 1} of ${out.length}</span>`;
    pg.appendChild(f);
    document.body.appendChild(pg);
  });
  src.remove();
  document.querySelectorAll("[data-toc]").forEach((s) => (s.textContent = "page " + anchors[s.dataset.toc]));
  return out.length;
});
const out = path.join(root, "docs/Omnex_Coding_Cockpit_Plan.pdf");
await p.pdf({ path: out, format: "A4", printBackground: true, preferCSSPageSize: true });
if (process.env.SHOTS) {
  fs.mkdirSync(process.env.SHOTS, { recursive: true });
  for (const f of fs.readdirSync(process.env.SHOTS)) fs.unlinkSync(path.join(process.env.SHOTS, f));
  const els = await p.$$(".pg");
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(process.env.SHOTS, `page-${String(i + 1).padStart(2, "0")}.png`) });
}
await browser.close();
console.log(`Wrote ${out}: ${pages} pages; scores now ${fmt(S.now)}, next ${fmt(S.next)}, Claude ${fmt(S.claude)}, Codex ${fmt(S.codex)}; climb ${climb.map((c) => fmt(c.score)).join(" > ")}; ${used.length} references`);
