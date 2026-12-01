// Builds docs/Omnex_Carbon_Pro_Looks.pdf: five variations of the Carbon Pro theme (the owner's pick from the
// Graphite × Aurora looks), each on six real Omnex screens with sample data, plus the new line-icon set.
// Images: docs/carbon-pro-looks/img (captured from the running app with the look CSS injected).
// Run: node docs/carbon-pro-looks/build.mjs
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LOOKS } from "./looks.mjs";
import { ICONS } from "./icons.mjs";
import { INLINE } from "./inline.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "Omnex_Carbon_Pro_Looks.pdf");
const img = (n) => pathToFileURL(join(here, "img", n + ".jpg")).href;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const swatch = (l, k, label) => `<span class="sw"><i style="background:${l.vars[k]}"></i>${label}<small>${esc(l.vars[k])}</small></span>`;

const SHORT = { carbon: "The look you picked, refined", "carbon-grid": "Dashboard tiles joined into one grid", "carbon-sections": "Menu with Workspace / Work / Usage / Setup", "carbon-blue": "Corporate blue accent and data", "carbon-soft": "Warmer graphite, softer corners" };
const PRO = [
  ["Icons", "Every emoji and colored symbol replaced by one set of thin line icons (menu, tabs, buttons, chat actions). They take the text color, so nothing shouts."],
  ["Boxes", "Flat panels with 4px corners and a 1px hairline border. No glass, blur, glow or shadows. Card titles get a small uppercase label with a rule under it."],
  ["Dashboards", "Numbers in tabular figures, meters 4px thin and grey; amber and red only when something is close to or at a limit. The Grid variation joins tiles into one panel."],
  ["Color", "Charcoal neutrals do the work. One accent marks the page you're on and the main button; per-AI colors stay as small dots so you can still tell AIs apart."],
  ["Type", "Tighter, steadier headings (22px, semibold), 13px body, quieter secondary text. Square avatars and uppercase badges read like business software."],
  ["Menu", "A slim accent line on the active page, one icon color, no colored tiles. The Sections variation adds Workspace / Work / Usage / Setup headings."],
];

// Icons page: menu icons by label, then the inline glyph swaps (deduped by drawing).
const seen = new Set();
const inlineCells = Object.entries(INLINE).filter(([, svg]) => (seen.has(svg) ? false : seen.add(svg))).slice(0, 50).map(([ch, svg]) => `<div class="ic"><span>${svg}</span><small>${esc(ch)}</small></div>`).join("");
const menuCells = Object.entries(ICONS).filter(([k]) => !["Expand menu"].includes(k)).map(([k, svg]) => `<div class="ic"><span>${svg}</span><small>${esc(k.replace("Report a bug or send feedback", "Feedback").replace("Choose your quick tiles", "Quick tiles"))}</small></div>`).join("");

const lookPages = (l, i) => `<section class="look">
  <div class="lh"><span class="num">${i + 1}</span><div><h2>${esc(l.name)}</h2><p>${esc(l.pitch)}</p></div></div>
  <div class="sws">${swatch(l, "--lk-bg-color", "Background")}${swatch(l, "--lk-surface", "Panels")}${swatch(l, "--lk-line", "Lines")}${swatch(l, "--lk-accent", "Accent")}${swatch(l, "--lk-meter", "Data")}<span class="sw"><i style="border-radius:${l.vars["--lk-r"]}"></i>Corners<small>${esc(l.vars["--lk-r"])}</small></span></div>
  <figure class="big"><img src="${img(l.id + "-overview")}"><figcaption>Overview dashboard</figcaption></figure>
  <div class="two"><figure><img src="${img(l.id + "-chat")}"><figcaption>AI Chat</figcaption></figure><figure><img src="${img(l.id + "-usage")}"><figcaption>Usage &amp; Stats</figcaption></figure></div>
</section>
<section class="look">
  <div class="lh"><span class="num">${i + 1}</span><div><h2>${esc(l.name)} <span class="cont">continued</span></h2></div></div>
  <figure class="big"><img src="${img(l.id + "-inbox")}"><figcaption>Inbox</figcaption></figure>
  <div class="two"><figure><img src="${img(l.id + "-voice")}"><figcaption>Voice Studio</figcaption></figure><figure><img src="${img(l.id + "-settings")}"><figcaption>Settings</figcaption></figure></div>
</section>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex · Carbon Pro looks</title><style>
@page { size: 11in 8.5in; margin: .35in .45in .45in; @bottom-right { content: counter(page) " / " counter(pages); font: 8px "Segoe UI", sans-serif; color: #888; } }
@page :first { @bottom-right { content: none; } }
* { box-sizing: border-box; } body { margin: 0; font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; color: #18181b; font-size: 10pt; }
.cover { height: 7.6in; border-radius: 6px; padding: 44px; display: flex; flex-direction: column; justify-content: space-between; color: #ededed; background: #111; border: 1px solid #262626; }
.cover h1 { font-size: 32pt; margin: 8px 0 0; letter-spacing: -.02em; font-weight: 650; } .cover p { color: #a3a3a3; font-size: 12pt; max-width: 7.6in; }
.kick { letter-spacing: .3em; font-size: 9pt; color: #b49cfb; font-weight: 700; }
.pro { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1px; background: #262626; border: 1px solid #262626; border-radius: 4px; overflow: hidden; }
.pro div { background: #181818; padding: 12px 14px; } .pro b { display: block; font-size: 8.5pt; letter-spacing: .1em; text-transform: uppercase; color: #d4d4d8; margin-bottom: 4px; } .pro span { color: #9f9f9f; font-size: 9pt; line-height: 1.4; }
.names { display: flex; gap: 8px; } .names span { flex: 1; border: 1px solid #2a2a2a; border-radius: 4px; padding: 9px 11px; font-size: 8.8pt; color: #9f9f9f; } .names b { display: block; font-size: 10.5pt; color: #fff; margin-bottom: 2px; }
.look, .icons { page-break-before: always; height: 7.65in; display: flex; flex-direction: column; gap: 6px; }
.lh { display: flex; gap: 12px; align-items: flex-start; } .lh h2 { margin: 0; font-size: 16pt; font-weight: 650; } .lh p { margin: 2px 0 0; color: #52525b; font-size: 9.8pt; max-width: 9.2in; }
.cont { font-size: 10pt; color: #888; font-weight: 400; }
.num { width: 30px; height: 30px; border-radius: 4px; background: #18181b; color: #fff; display: grid; place-items: center; font-weight: 700; flex: none; }
.sws { display: flex; gap: 14px; flex-wrap: wrap; } .sw { display: flex; align-items: center; gap: 6px; font-size: 8.4pt; color: #444; }
.sw i { width: 15px; height: 15px; border: 1px solid #ccc; border-radius: 3px; display: inline-block; background: #f3f3f6; } .sw small { color: #888; font-size: 7.6pt; }
figure { margin: 0; position: relative; } figcaption { position: absolute; left: 8px; bottom: 8px; background: rgba(0,0,0,.72); color: #eee; font-size: 7.6pt; padding: 2px 7px; border-radius: 3px; letter-spacing: .04em; }
img { width: 100%; border-radius: 4px; border: 1px solid #d4d4d8; display: block; }
.big img { height: 3.85in; object-fit: cover; object-position: top left; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; } .two img { height: 2.75in; object-fit: cover; object-position: top left; }
.icons .board { background: #111; border-radius: 6px; padding: 18px 20px; color: #d4d4d8; flex: 1; }
.icons h3 { margin: 4px 0 10px; font-size: 8.5pt; letter-spacing: .12em; text-transform: uppercase; color: #a3a3a3; font-weight: 600; }
.grid { display: grid; grid-template-columns: repeat(10, 1fr); gap: 1px; background: #262626; border: 1px solid #262626; border-radius: 4px; overflow: hidden; margin-bottom: 14px; }
.ic { background: #181818; padding: 10px 4px 7px; display: flex; flex-direction: column; align-items: center; gap: 6px; }
.ic span svg { width: 20px; height: 20px; display: block; } .ic small { font-size: 6.8pt; color: #8f8f8f; text-align: center; line-height: 1.2; }
.note { color: #52525b; font-size: 9.4pt; margin: 0; }
</style></head><body>
<div class="cover"><div><div class="kick">OMNEX · CARBON PRO</div><h1>Carbon Pro: five professional looks</h1>
<p>The theme you picked, pushed further: line icons everywhere instead of emoji, flat boxes, quieter dashboards. Carbon Pro replaces Aurora Glass and becomes the default for new users. Every image is a real Omnex screen (sample data); pick one variation, or mix parts, and it gets built.</p></div>
<div class="pro">${PRO.map(([t, d]) => `<div><b>${t}</b><span>${esc(d)}</span></div>`).join("")}</div>
<div class="names">${LOOKS.map((l, i) => `<span><b>${i + 1}. ${esc(l.name.replace("Carbon Pro · ", ""))}</b>${esc(SHORT[l.id])}</span>`).join("")}</div></div>
<section class="icons"><div class="lh"><span class="num">✓</span><div><h2>The new icon set</h2><p>One family of thin line icons (24-px grid, 1.75 stroke) for the whole app. Menu icons on top; below, the emoji and symbols Omnex uses today in buttons, tabs and chat, each with its replacement. Shared by all five variations.</p></div></div>
<div class="board"><h3>Menu and app chrome</h3><div class="grid">${menuCells}</div><h3>Replaces emoji in buttons, tabs and chat (old glyph under each)</h3><div class="grid">${inlineCells}</div></div></section>
${LOOKS.map(lookPages).join("")}
</body></html>`;
const file = join(here, "looks.html");
writeFileSync(file, html, "utf8");
const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
await promisify(execFile)(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(mkdtempSync(join(tmpdir(), "omnex-cp-")), "p")}`, "--virtual-time-budget=10000", `--print-to-pdf=${OUT}`, pathToFileURL(file).href], { windowsHide: true });
console.log("wrote", OUT);
