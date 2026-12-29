// Omnex "The complete AI dashboard" plan (owner request, 2026-12-04) -> docs/Omnex_Complete_AI_Dashboard.pdf
// Comfort (QOL) features ranked, Claude and ChatGPT coverage feature by feature, the official-window rules,
// a build order and IEEE references. Content lives in content.mjs; this file only lays it out.
// Usage: PLAYWRIGHT_CORE=<path> [SHOTS=<dir for page PNGs>] node docs/complete-dashboard/build.mjs   (uses Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { META, PROMISES, ROUTES, CHANGED, QOL, PARITY, AHEAD, WINDOW, WAVES, LATER, ROADMAP_NOTE, DECISIONS, ASSUME, REFS } from "./content.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const b64 = (p) => fs.readFileSync(p).toString("base64");
const LOGO = "data:image/png;base64," + b64(path.join(root, "mobile/assets/omnex-mark.png"));
const FONT = [400, 500, 600, 700]
  .map((w) => `@font-face{font-family:"PJS";font-weight:${w};src:url(data:font/woff2;base64,${b64(path.join(root, `node_modules/@fontsource/plus-jakarta-sans/files/plus-jakarta-sans-latin-${w}-normal.woff2`))}) format("woff2")}`)
  .join("");

// ---- citations: [[key]] -> [n], numbered in order of first use (IEEE) ----
const used = [];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const T = (s) =>
  esc(s).replace(/\[\[([a-z0-9]+)\]\]/g, (_, k) => {
    if (!REFS[k]) throw new Error("Unknown reference: " + k);
    let i = used.indexOf(k);
    if (i < 0) i = used.push(k) - 1;
    return `<span class="c">[${i + 1}]</span>`;
  });

// ---- numbers ----
const STATUS = { have: "In Omnex", part: "Partly", miss: "Missing", skip: "Left out on purpose" };
const ORDER = ["have", "part", "miss", "skip"];
const ROUTE = { native: "Build in Omnex", bridge: "Through Claude Code / Codex", window: "Official page in Omnex", later: "Later" };
const qol = QOL.flatMap((g) => g.items);
const rows = PARITY.flatMap((a) => a.rows);
const tally = (list) => Object.fromEntries(ORDER.map((s) => [s, list.filter((x) => x.status === s).length]));
const N = { qol: tally(qol), claude: tally(rows.filter((r) => r.claude)), gpt: tally(rows.filter((r) => r.gpt)) };
const sum = (t) => ORDER.reduce((a, s) => a + t[s], 0);
const total = { qol: sum(N.qol), claude: sum(N.claude), gpt: sum(N.gpt) };
const EX = [
  `Omnex 5.9.0 has ${N.qol.have} of ${total.qol} everyday comfort features in full.`,
  `${N.qol.part} are half done and ${N.qol.miss} are missing.`,
  `Of ${total.claude} things the Claude app does, Omnex has ${N.claude.have} in full and ${N.claude.part} in part.`,
  `Of ${total.gpt} things the ChatGPT app does, Omnex has ${N.gpt.have} in full and ${N.gpt.part} in part.`,
  "Three routes close the gaps: build it in Omnex, use your plans through Claude Code and Codex, or show the official page inside Omnex.",
  "One item, the AI using your computer, waits for your decision.",
  "I recommend three waves: comfort first, then tools and memory, then every device.",
].join(" ");

// ---- small pieces ----
const chip = (cls, text) => `<span class="b ${cls}">${esc(text)}</span>`;
const SYMBOL = { have: "✓", part: "◐", miss: "✕", skip: "–" };
const statusChip = (s) => chip(s, `${SYMBOL[s]} ${STATUS[s]}`);
const FILL = { have: "#0aac23", part: "#fbb315", miss: "#dc3c3d", skip: "#8a8a8a" };
const INK = { have: "#ffffff", part: "#0b0b0b", miss: "#ffffff", skip: "#0b0b0b" };
function bar(label, t) {
  const all = sum(t);
  const segs = ORDER.filter((s) => t[s] > 0)
    .map((s) => `<span style="flex:${t[s]} 1 0;background:${FILL[s]};color:${INK[s]}">${t[s] / all >= 0.05 ? t[s] : ""}</span>`)
    .join("");
  const words = { have: "in Omnex", part: "partly", miss: "missing", skip: "left out on purpose" };
  const caption = ORDER.filter((s) => t[s] > 0).map((s) => `${t[s]} ${words[s]}`).join(" · ");
  return `<div class="br"><div><b>${esc(label)}</b><div class="m sm">${all} checked</div></div><div><div class="seg" role="img" aria-label="${esc(label)}: ${esc(caption)}">${segs}</div><div class="m sm cap">${esc(caption)}</div></div></div>`;
}
const legend = `<div class="lg">${ORDER.map((s) => `<span><i style="background:${FILL[s]}"></i>${SYMBOL[s]} ${STATUS[s]}</span>`).join("")}</div>`;

// ---- blocks (the paginator packs these into A4 pages) ----
const B = [];
const add = (html, o = {}) => B.push({ html, ...o });
const SECTIONS = [
  ["s-idea", "What complete means"],
  ["s-qol", "Comfort features"],
  ["s-parity", "Claude and ChatGPT, feature by feature"],
  ["s-window", "The official page inside Omnex"],
  ["s-order", "Build order and decisions"],
  ["s-refs", "Assumptions and references"],
];
const head = (id, kicker, title, lead) =>
  add(`<div class="k">${esc(kicker)}</div><h2>${esc(title)}</h2>${lead ? `<p class="lead">${T(lead)}</p>` : ""}`, { anchor: id, brk: true, keep: true });

// Cover
add(`<div class="brand"><img src="${LOGO}" alt=""><span class="k">${esc(META.kicker)}</span></div>
<h1>${esc(META.title)}</h1><p class="sub">${esc(META.sub)}</p><p class="m">${esc(META.baseline)}</p>`);
add(`<div class="px"><div><div class="k">Purpose</div><p>${esc(META.purpose)}</p></div><div><div class="k">EX</div><p>${esc(EX)}</p></div></div>`);
add(`<div class="tiles">
<div class="tile"><b>${N.qol.have}<small> of ${total.qol}</small></b><span>comfort features are in Omnex today</span></div>
<div class="tile"><b>${N.claude.have + N.claude.part}<small> of ${total.claude}</small></b><span>things the Claude app does are covered in full or in part</span></div>
<div class="tile"><b>${N.gpt.have + N.gpt.part}<small> of ${total.gpt}</small></b><span>things the ChatGPT app does are covered in full or in part</span></div></div>`);
add(`<div class="viz"><div class="vt">How complete Omnex 5.9.0 is</div>${legend}${bar("Comfort features", N.qol)}${bar("Claude app", N.claude)}${bar("ChatGPT app", N.gpt)}
<p class="m sm" style="margin:10px 0 0">Each bar counts the rows of one table in this plan. The tables give every row behind the numbers.</p></div>`);
add(`<div class="toc"><div class="k">Inside</div>${SECTIONS.map(([id, t], i) => `<div><span>${i + 1}. ${esc(t)}</span><i></i><span data-toc="${id}"></span></div>`).join("")}</div>`);

// 1. The idea
head("s-idea", "Part 1", "What complete means", "A complete AI dashboard keeps six promises. The tables in this plan check Omnex against them.");
add(`<div class="g3">${PROMISES.map(([t, d]) => `<div class="box"><h3>${esc(t)}</h3><p class="m">${esc(d)}</p></div>`).join("")}</div>`);
add(`<h3 class="st">Three routes to cover a feature</h3>`, { keep: true });
add(`<div class="g3">${ROUTES.map((r, i) => `<div class="box"><div class="num">${i + 1}</div><h3>${esc(r.name)}</h3><p class="m">${T(r.text)}</p><div class="chips">${chip("rt", ROUTE[r.id])}</div></div>`).join("")}</div>`);
add(`<h3 class="st">How to read the tables</h3>`, { keep: true });
add(`<div class="box legend">
<div><div class="lab">Status</div>${ORDER.map(statusChip).join(" ")}</div>
<div><div class="lab">Route</div>${Object.values(ROUTE).map((r) => chip("rt", r)).join(" ")}</div>
<div><div class="lab">Size</div>${chip("sz", "Size S")} ${chip("sz", "Size M")} ${chip("sz", "Size L")} <span class="m">small, medium, large (my estimates)</span></div>
<div><div class="lab">Marks</div><span class="m">A date in brackets is a 2026 entry in the Claude changelog ${T("[[clog]]")} or the ChatGPT release notes ${T("[[rn]]")}. A * marks something known from before June 2026 with no current official page found. The Omnex column was checked in the 5.9.0 code ${T("[[src]]")}.</span></div></div>`);
add(`<h3 class="st">What changed in the two apps during 2026</h3>`, { keep: true });
add(`<div class="g2"><div class="box"><div class="lab">Claude</div><ul>${CHANGED.claude.map((x) => `<li>${T(x)}</li>`).join("")}</ul></div>
<div class="box"><div class="lab">ChatGPT</div><ul>${CHANGED.gpt.map((x) => `<li>${T(x)}</li>`).join("")}</ul></div></div>
<p class="note">${esc(CHANGED.takeaway)}</p>`);

// 2. Comfort features
head("s-qol", "Part 2", "Comfort features", `These ${total.qol} features decide how an AI dashboard feels day to day. ${N.qol.have} are in Omnex. The ranking is my judgment.`);
const tops = qol.filter((x) => x.top).sort((a, b) => a.top - b.top);
add(`<div class="box"><div class="k">Build these first</div><ol class="first">${tops.map((x) => `<li><b>${esc(x.name)}</b> <span class="m">${esc(x.what)}</span></li>`).join("")}</ol></div>`);
const qolHead = `<div class="hd"><span>Feature</span><span>What it is</span><span>In Omnex today</span></div>`;
add(qolHead, { sec: "qol", isHead: true, keep: true });
for (const g of QOL) {
  add(`<div class="area">${esc(g.group)}</div>`, { sec: "qol", keep: true, tight: true });
  for (const x of g.items) {
    add(
      `<div class="row"><div><div class="n">${esc(x.name)}</div><div class="chips">${statusChip(x.status)}${x.size ? chip("sz", "Size " + x.size) : ""}${x.top ? chip("top", "Build first · " + x.top) : ""}</div></div>
<div><p>${esc(x.what)}</p>${x.ev ? `<p class="m sm">${T(x.ev)}</p>` : ""}</div>
<div><p>${T(x.today)}</p>${x.todo ? `<div class="lab t2">To finish</div><p>${T(x.todo)}</p>` : ""}</div></div>`,
      { sec: "qol", tight: true },
    );
  }
}

// 3. Parity
head("s-parity", "Part 3", "Claude and ChatGPT, feature by feature", `One row per thing people do in the two apps. ${total.claude} rows apply to Claude and ${total.gpt} to ChatGPT.`);
const parHead = `<div class="hd"><span>Feature</span><span>In the official apps</span><span>In Omnex today</span></div>`;
add(parHead, { sec: "par", isHead: true, keep: true });
for (const a of PARITY) {
  add(`<div class="area">${esc(a.area)}</div>`, { sec: "par", keep: true, tight: true });
  for (const r of a.rows) {
    const app = (who, t) => `<div class="app"><span class="who">${who}</span><span>${t ? T(t) : '<span class="m">Nothing found.</span>'}</span></div>`;
    add(
      `<div class="row"><div><div class="n">${esc(r.name)}</div><div class="chips">${statusChip(r.status)}${r.size ? chip("sz", "Size " + r.size) : ""}</div></div>
<div>${app("Claude", r.claude)}${app("ChatGPT", r.gpt)}</div>
<div><p>${T(r.today)}</p>${r.note ? `<p class="m sm">${T(r.note)}</p>` : ""}${r.todo ? `<div class="lab t2">To finish</div>${r.route ? `<div class="chips rts">${r.route.filter((k) => ROUTE[k]).map((k) => chip("rt", ROUTE[k])).join("")}</div>` : ""}<p>${T(r.todo)}</p>` : ""}</div></div>`,
      { sec: "par", tight: true },
    );
  }
}
add(`<div class="box ahead"><div class="k">Where Omnex is already ahead of both apps</div><ul class="cols2">${AHEAD.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p class="m sm">From the Omnex 5.9.0 code and changelog ${T("[[src]]")}.</p></div>`);

// 4. The window
head("s-window", "Part 4", "The official page inside Omnex", "Some features only run on Anthropic's or OpenAI's servers. A window covers them without leaving Omnex.");
add(`<div class="g2"><div class="box"><div class="lab">What the window is</div><ul>${WINDOW.what.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
<div class="box"><div class="lab">What it covers</div><p><b>Claude:</b> ${esc(WINDOW.covers.claude)}</p><p><b>ChatGPT:</b> ${esc(WINDOW.covers.gpt)}</p></div></div>`);
add(`<h3 class="st">What the terms of use say</h3>`, { keep: true });
add(`<div class="box"><ul>${WINDOW.terms.map((x) => `<li>${T(x)}</li>`).join("")}</ul></div>`);
add(`<h3 class="st">Rules I recommend for Omnex</h3>`, { keep: true });
add(`<div class="box"><ol class="plain">${WINDOW.rules.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>`);
add(`<h3 class="st">Open points</h3>`, { keep: true });
add(`<div class="box"><ul>${WINDOW.open.map((x) => `<li>${T(x)}</li>`).join("")}</ul></div>`);

// 5. Build order
head("s-order", "Part 5", "Build order and decisions", "Three waves cover the rows marked Partly or Missing. Each wave is a whole update. A short list waits for later.");
for (const w of WAVES) add(`<div class="box wave"><div class="wh"><h3>${esc(w.name)}</h3><span class="m">${esc(w.sub)}</span></div><ul class="cols2">${w.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`);
add(`<div class="g2"><div class="box"><div class="lab">Later, or never</div><ul>${LATER.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
<div class="box"><div class="lab">How this fits the roadmap</div><p>${T(ROADMAP_NOTE)}</p></div></div>`);
add(`<h3 class="st">Decisions for you</h3>`, { keep: true });
add(`<div class="box"><ol class="dec">${DECISIONS.map(([t, q]) => `<li><b>${esc(t)}.</b> ${esc(q)}</li>`).join("")}</ol></div>`);

// 6. Assumptions and references
head("s-refs", "Part 6", "Assumptions and references", null);
add(`<div class="box"><div class="lab">Assumptions and inferences</div><ul>${ASSUME.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`);
add(`<h3 class="st">References</h3>`, { keep: true });
const refLine = (k, i) => {
  const r = REFS[k];
  return `<div class="ref"><span>[${i + 1}]</span><span>${esc(r.a)}, "${esc(r.t)}${/[?!]$/.test(r.t) ? "" : ","}" ${esc(r.s)}.${r.u ? ` [Online]. Available: ${esc(r.u)}. Accessed: Dec. 4, 2026.` : ""}</span></div>`;
};
// References are added after every citation above has been numbered.
const refBlocks = () => used.map((k, i) => ({ html: refLine(k, i), tight: true }));

const CSS = `${FONT}
@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#111}
body{font-family:"PJS","Segoe UI",sans-serif;color:#ededed;font-size:10.6px;line-height:1.46;-webkit-print-color-adjust:exact;print-color-adjust:exact}
p{margin:0 0 4px}ul,ol{margin:2px 0 0 15px;padding:0}li{margin:2.5px 0}b{font-weight:600}
.pg{width:210mm;height:297mm;padding:44px 46px 0;position:relative;overflow:hidden;page-break-after:always;background:#111}
.pg:last-child{page-break-after:auto}
.pg-foot{position:absolute;left:46px;right:46px;bottom:20px;display:flex;justify-content:space-between;color:#7d7d7d;font-size:9px;border-top:1px solid #222;padding-top:7px}
#src{width:calc(210mm - 92px);position:absolute;left:0;top:0;visibility:hidden}
.blk{display:flow-root;margin:0 0 11px}.blk.tight{margin:0}
h1{font-size:38px;line-height:1.06;margin:16px 0 10px;letter-spacing:-.02em;font-weight:700}
h2{font-size:21px;margin:2px 0 5px;letter-spacing:-.01em;font-weight:700}
h3{font-size:12.2px;margin:0 0 3px;font-weight:600}h3.st{margin:6px 0 -3px;font-size:13px}
.k{font-size:9.4px;letter-spacing:.13em;text-transform:uppercase;color:#b49cfb;font-weight:600}
.m{color:#a6a6a6}.sm{font-size:9.6px}.c{color:#b49cfb;white-space:nowrap}
.sub{font-size:15px;color:#d6d6d6;max-width:560px;margin:0 0 8px;line-height:1.4}.lead{font-size:12px;color:#cfcfcf;max-width:620px;margin:0}
.brand{display:flex;align-items:center;gap:12px}.brand img{width:46px;height:46px;border-radius:11px}
.box{border:1px solid #2a2a2a;border-radius:8px;background:#181818;padding:11px 14px}
.px{display:grid;grid-template-columns:1fr 2.1fr;gap:12px}.px>div{border:1px solid #2a2a2a;border-left:3px solid #b49cfb;border-radius:8px;background:#181818;padding:11px 14px}.px p{font-size:11.6px;margin:4px 0 0;color:#e2e2e2}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.tile{border:1px solid #2a2a2a;border-radius:8px;background:#181818;padding:12px 14px}
.tile b{display:block;font-size:34px;font-weight:700;line-height:1.1}.tile small{font-size:14px;color:#a6a6a6;font-weight:500}.tile span{color:#b9b9b9;font-size:10.4px}
.viz{border:1px solid #2a2a2a;border-radius:8px;background:#181818;padding:13px 16px}.vt{font-weight:600;font-size:12.2px;margin-bottom:7px}
.lg{display:flex;gap:18px;font-size:10px;color:#cfcfcf;margin-bottom:4px}.lg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.br{display:grid;grid-template-columns:128px 1fr;gap:14px;align-items:start;margin-top:11px}.seg{display:flex;gap:2px;height:28px}
.seg span{border-radius:4px;display:flex;align-items:center;padding-left:8px;font-size:12px;font-weight:700;min-width:0;overflow:hidden}.cap{margin-top:3px}
.toc>div{display:flex;align-items:baseline;gap:8px;padding:3.5px 0;font-size:11.2px}.toc i{flex:1;border-bottom:1px dotted #3a3a3a}.toc .k{margin-bottom:3px}
.g3{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.g2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.num{font-size:18px;font-weight:700;color:#b49cfb;line-height:1;margin-bottom:5px}
.legend{display:grid;grid-template-columns:1fr 1fr;gap:9px 18px}.legend .b{margin:0 2px 3px 0}
.note{margin:9px 0 0;padding:8px 12px;border-left:3px solid #b49cfb;background:#181818;border-radius:0 6px 6px 0;font-size:11.2px}
.lab{font-size:8.6px;letter-spacing:.1em;text-transform:uppercase;color:#8f8f8f;font-weight:600;margin-bottom:3px}.lab.t2{margin-top:5px;color:#b49cfb}
.b{display:inline-block;border-radius:4px;padding:1px 6px;font-size:9px;font-weight:600;white-space:nowrap;line-height:1.5}
.have{background:#16361f;color:#8ee3a2}.part{background:#3a321c;color:#e9cf8e}.miss{background:#3a1f22;color:#f3a7ad}.skip{background:#2c2c2c;color:#c2c2c2}
.sz{border:1px solid #363636;color:#a6a6a6}.top{background:#2b2440;color:#cbb8ff}.rt{border:1px solid #4a3d73;color:#cbb8ff}
.chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.chips.rts{margin:0 0 4px}
.hd,.row{display:grid;grid-template-columns:148px 1fr 1.16fr;gap:15px}
.hd{color:#8f8f8f;font-size:8.8px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;padding:2px 0 5px;border-bottom:1px solid #333}
.row{border-bottom:1px solid #232323;padding:9px 0 6px}.row .n{font-weight:600;font-size:11.2px;line-height:1.3}
.area{font-size:11.6px;font-weight:700;color:#b49cfb;padding:13px 0 5px;border-bottom:1px solid #333}
.app{display:grid;grid-template-columns:50px 1fr;gap:6px;margin-bottom:5px}.who{font-size:9px;font-weight:600;color:#bdbdbd;padding-top:1px}
ol.first{columns:2;column-gap:26px;margin:6px 0 0 17px}ol.first li{break-inside:avoid;margin:0 0 6px}
ul.cols2{columns:2;column-gap:26px}ul.cols2 li{break-inside:avoid}
.ahead{margin-top:14px}.wave .wh{display:flex;align-items:baseline;gap:10px;margin-bottom:3px}.wave h3{margin:0;color:#cbb8ff}
ol.plain,ol.dec{margin-left:17px}ol.dec li{margin:5px 0}
.ref{display:grid;grid-template-columns:26px 1fr;gap:4px;font-size:9.2px;color:#bdbdbd;padding:2.2px 0;overflow-wrap:anywhere}.ref span:first-child{color:#b49cfb}`;

const blocksHtml = (list) =>
  list
    .map((b) => `<div class="blk${b.tight ? " tight" : ""}"${b.keep ? ' data-keep="1"' : ""}${b.brk ? ' data-brk="1"' : ""}${b.sec ? ` data-sec="${b.sec}"` : ""}${b.isHead ? ' data-head="1"' : ""}${b.anchor ? ` data-anchor="${b.anchor}"` : ""}>${b.html}</div>`)
    .join("");
const body = blocksHtml(B) + blocksHtml(refBlocks());
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Omnex: The complete AI dashboard</title><style>${CSS}</style></head><body>
<div id="src">${body}</div><template id="h-qol">${qolHead}</template><template id="h-par">${parHead}</template></body></html>`;

const browser = await chromium.launch({ channel: "msedge" });
const p = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 1.5 });
await p.setContent(html, { waitUntil: "load" });
await p.evaluate(() => document.fonts.ready);
// Pack the blocks into A4 pages: keep headings with what follows and repeat table headers on new pages.
const pages = await p.evaluate(() => {
  const src = document.getElementById("src");
  const blocks = [...src.children];
  const probe = document.createElement("div");
  probe.className = "pg";
  document.body.appendChild(probe);
  const H = probe.clientHeight - parseFloat(getComputedStyle(probe).paddingTop) - 52; // room for the footer
  probe.remove();
  const size = (el) => el.getBoundingClientRect().height + parseFloat(getComputedStyle(el).marginBottom);
  const h = blocks.map(size);
  const headH = {};
  for (const id of ["qol", "par"]) {
    const d = document.createElement("div");
    d.className = "blk tight";
    d.innerHTML = document.getElementById("h-" + id).innerHTML;
    src.appendChild(d);
    headH[id] = size(d);
    d.remove();
  }
  const out = [[]];
  let y = 0;
  const fresh = () => { out.push([]); y = 0; };
  blocks.forEach((b, i) => {
    let need = h[i];
    for (let j = i; j < blocks.length - 1 && blocks[j].dataset.keep; j++) need += h[j + 1];
    if (out.at(-1).length && (b.dataset.brk || y + need > H)) fresh();
    if (!out.at(-1).length && b.dataset.sec && !b.dataset.head) { out.at(-1).push({ head: b.dataset.sec }); y += headH[b.dataset.sec]; }
    if (h[i] > H) throw new Error("A block is taller than a page: " + b.textContent.slice(0, 60));
    out.at(-1).push({ i });
    y += h[i];
  });
  const anchors = {};
  const title = document.title.replace(": ", " · ");
  out.forEach((items, n) => {
    const pg = document.createElement("div");
    pg.className = "pg";
    for (const it of items) {
      if (it.head) { const d = document.createElement("div"); d.className = "blk tight"; d.innerHTML = document.getElementById("h-" + it.head).innerHTML; pg.appendChild(d); continue; }
      const el = blocks[it.i];
      if (el.dataset.anchor) anchors[el.dataset.anchor] = n + 1;
      pg.appendChild(el);
    }
    const f = document.createElement("div");
    f.className = "pg-foot";
    f.innerHTML = `<span>${title}</span><span>Page ${n + 1} of ${out.length}</span>`;
    pg.appendChild(f);
    document.body.appendChild(pg);
  });
  src.remove();
  document.querySelectorAll("[data-toc]").forEach((s) => (s.textContent = "page " + anchors[s.dataset.toc]));
  return out.length;
});
const out = path.join(root, "docs/Omnex_Complete_AI_Dashboard.pdf");
await p.pdf({ path: out, format: "A4", printBackground: true, preferCSSPageSize: true });
if (process.env.SHOTS) {
  fs.mkdirSync(process.env.SHOTS, { recursive: true });
  const els = await p.$$(".pg");
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(process.env.SHOTS, `page-${String(i + 1).padStart(2, "0")}.png`) });
}
await browser.close();
console.log(`Wrote ${out}: ${pages} pages, ${total.qol} comfort features (${JSON.stringify(N.qol)}), Claude ${JSON.stringify(N.claude)}, ChatGPT ${JSON.stringify(N.gpt)}, ${used.length} references`);
