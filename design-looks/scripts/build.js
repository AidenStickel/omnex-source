#!/usr/bin/env node
// Omnex design-looks pipeline. Deterministic and rerunnable; no AI or image APIs.
//   node build.js            -> mockups + screenshots + PDF
//   node build.js mockups    -> only write HTML mockups
//   node build.js shots      -> mockups + screenshots
//   node build.js pdf        -> only build the PDF from existing screenshots
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MOCK = path.join(ROOT, 'mockups');
const SHOTS = path.join(ROOT, 'shots');
const PDF_HTML = path.join(ROOT, 'Omnex_Design_Looks.print.html');
const PDF_OUT = path.resolve(ROOT, '..', 'docs', 'Omnex_Design_Looks.pdf');
const DATE = '2026-11-27';

const looks = [...require('./looks-a'), ...require('./looks-b'), ...require('./looks-c')]
  .map((l, i) => ({ ...l, num: String(i + 1).padStart(2, '0') }));
looks.forEach(l => { l.file = `look-${l.num}-${l.slug}`; });

function findEdge() {
  const c = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  const hit = c.find(p => fs.existsSync(p));
  if (!hit) throw new Error('Microsoft Edge not found');
  return hit;
}

function edge(args) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'omnex-edge-'));
  try {
    execFileSync(findEdge(), ['--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', `--user-data-dir=${profile}`, ...args], { stdio: 'pipe', timeout: 120000 });
  } finally {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) { /* Edge may hold locks briefly */ }
  }
}

const fileUrl = p => 'file:///' + p.replace(/\\/g, '/');

function writeMockups() {
  fs.mkdirSync(MOCK, { recursive: true });
  for (const l of looks) fs.writeFileSync(path.join(MOCK, l.file + '.html'), l.html(), 'utf8');
  console.log(`wrote ${looks.length} mockups`);
}

function renderShots() {
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const l of looks) {
    const out = path.join(SHOTS, l.file + '.png');
    if (fs.existsSync(out)) fs.unlinkSync(out);
    edge(['--window-size=1440,900', '--virtual-time-budget=10000', '--run-all-compositor-stages-before-draw',
      `--screenshot=${out}`, fileUrl(path.join(MOCK, l.file + '.html'))]);
    const kb = fs.existsSync(out) ? Math.round(fs.statSync(out).size / 1024) : 0;
    console.log(`${l.file}.png  ${kb} KB${kb < 20 ? '  <-- WARNING: small or missing' : ''}`);
  }
}

// WCAG 2.x relative luminance and contrast ratio.
function lum(h) {
  const n = h.replace('#', '').slice(0, 6);
  const [r, g, b] = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
function grade(r) { return r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large only' : 'Fails'; }

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function buildPdfHtml() {
  const shot = l => `shots/${l.file}.png`;
  const purpose = 'Present 15 distinct visual directions for the Omnex desktop app so the team can choose one or two to prototype.';
  const ex = 'Fifteen looks were rendered locally as HTML/CSS mockups of the same AI Chat screen, so only the design varies. ' +
    'Low-effort candidates that fit the current React and CSS-variable codebase are Nordic Paper, Material Tonal, Clinical Calm, and E-Ink High Contrast. ' +
    'Aurora Glass, Bento Board, and Neon HUD offer the strongest product identity at medium to high effort. ' +
    'Contrast ratios on each page are computed from the listed hex pairs per WCAG 2.2 [1].';

  const cover = `<section class="pg cover">
  <div class="hd"><div><div class="kick">Omnex \u00B7 Design exploration</div><h1>Omnex: 15 Design Directions</h1><div class="date">${DATE}</div></div><img class="lg" src="assets/omnex-logo.png"></div>
  <p class="pur"><b>Purpose:</b> ${esc(purpose)}</p>
  <p class="ex"><b>EX:</b> ${esc(ex)}</p>
  <div class="thumbs">${looks.map(l => `<figure><img src="${shot(l)}"><figcaption><b>${l.num}</b> ${esc(l.name)}</figcaption></figure>`).join('')}</div>
</section>`;

  const lookPages = looks.map(l => `<section class="pg look">
  <div class="lh"><span class="no">${l.num}<small>/15</small></span><div><h2>${esc(l.name)}</h2><p>${esc(l.concept)}</p></div><div class="tags"><span>${l.mode}</span><span>${esc(l.layoutShort)}</span><span>Density: ${l.density}</span><span>Effort: ${l.effort}</span></div></div>
  <div class="lb"><img class="shot" src="${shot(l)}">
  <div class="meta">
    <h4>Palette</h4><div class="sw">${l.palette.map(([n, h]) => `<div><i style="background:${h.split(' ')[0]}"></i><span>${esc(n)}</span><code>${esc(h)}</code></div>`).join('')}</div>
    <h4>Typography</h4><p>${esc(l.type)}</p>
    <h4>Layout pattern</h4><p>${esc(l.layout)}</p>
    <h4>Best for</h4><p>${esc(l.bestFor)}</p>
    <h4>Trade-offs</h4><p>${esc(l.tradeoffs)}</p>
    <h4>Accessibility</h4><p>${esc(l.a11y)}</p>
    <table class="cr">${l.contrast.map(([f, b, n]) => { const r = ratio(f, b); return `<tr><td><span class="pair" style="color:${f};background:${b}">Aa</span></td><td>${esc(n)}</td><td>${r.toFixed(1)}:1</td><td class="g${grade(r).startsWith('F') ? ' bad' : grade(r).includes('large') ? ' warn' : ''}">${grade(r)}</td></tr>`; }).join('')}</table>
  </div></div>
  <div class="ft">Omnex design directions \u00B7 ${DATE} \u00B7 Mockup: design-looks/mockups/${l.file}.html</div>
</section>`).join('\n');

  const table = `<section class="pg cmp"><h2>Comparison</h2>
  <p class="note">Effort estimates the work to ship the look in the current React + CSS-variables codebase: Low = token swap and minor CSS; Med = new layout components or effects; High = new window chrome, heavy blur/transform, or custom shapes. Ratings are judgments, not measurements.</p>
  <table><thead><tr><th>#</th><th>Look</th><th>Light/Dark</th><th>Layout</th><th>Density</th><th>Effort</th><th>Lowest listed pair (incl. pairs flagged to avoid)</th></tr></thead><tbody>
  ${looks.map(l => { const min = Math.min(...l.contrast.map(([f, b]) => ratio(f, b))); return `<tr><td>${l.num}</td><td><b>${esc(l.name)}</b></td><td>${l.mode}</td><td>${esc(l.layoutShort)}</td><td>${l.density}</td><td class="e ${l.effort}">${l.effort}</td><td>${min.toFixed(1)}:1</td></tr>`; }).join('')}
  </tbody></table>
  <h4>References</h4>
  <ol class="refs">
    <li>[1] W3C, \u201CWeb Content Accessibility Guidelines (WCAG) 2.2,\u201D W3C Recommendation, Oct. 2023. [Online]. Available: https://www.w3.org/TR/WCAG22/</li>
    <li>[2] Google, \u201CMaterial Design 3,\u201D m3.material.io. [Online]. Available: https://m3.material.io/</li>
    <li>[3] Apple, \u201CHuman Interface Guidelines: Designing for visionOS,\u201D developer.apple.com. [Online]. Available: https://developer.apple.com/design/human-interface-guidelines/designing-for-visionos</li>
    <li>[4] IEEE Standards Association, <i>IEEE SA \u2013 IEEE Style Manual</i>, IEEE, 2021.</li>
  </ol>
  <p class="note">Assumptions: palettes, effort ratings, and best-for notes are design judgments. Contrast ratios are computed from the hex pairs listed per look; glass and gradient looks use an approximated backdrop color. Fonts load from Google Fonts at render time with system fallbacks.</p>
</section>`;

  const css = `@page{size:13.333in 7.5in;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font:10pt/1.45 'Segoe UI',Arial,sans-serif;color:#1c1530;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:13.333in;height:7.5in;padding:.38in .45in;page-break-after:always;position:relative;overflow:hidden}
.pg:last-child{page-break-after:auto}
.cover .hd{display:flex;justify-content:space-between;align-items:flex-start}
.kick{font-size:9pt;letter-spacing:.14em;text-transform:uppercase;color:#7a2be0;font-weight:700}
h1{font-size:30pt;line-height:1.1;letter-spacing:-.01em}
.date{color:#6a6285;font-size:11pt}
.lg{width:.85in;height:.85in}
.pur,.ex{font-size:9.6pt;margin-top:5pt;max-width:12.2in}
.thumbs{display:grid;grid-template-columns:repeat(5,1fr);gap:.1in .14in;margin-top:.12in}
figure img{width:100%;aspect-ratio:1440/900;display:block;border:1px solid #dcd5ee;border-radius:3px}
figcaption{font-size:8pt;margin-top:2pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}figcaption b{color:#7a2be0}
.lh{display:flex;align-items:center;gap:.22in;border-bottom:2px solid #1c1530;padding-bottom:6pt}
.no{font-size:30pt;font-weight:800;color:#7a2be0;line-height:1}.no small{font-size:11pt;color:#9a93b5}
h2{font-size:18pt;line-height:1.15}.lh p{color:#4b4466;font-size:10pt}
.tags{margin-left:auto;display:flex;gap:5pt;flex-wrap:wrap;justify-content:flex-end;max-width:3.6in}.tags span{border:1px solid #dcd5ee;border-radius:10pt;padding:1pt 7pt;font-size:8pt;white-space:nowrap}
.lb{display:grid;grid-template-columns:8.25in 1fr;gap:.22in;margin-top:.14in}
.shot{width:8.25in;height:5.156in;border:1px solid #c9c1dd;border-radius:4px;display:block}
.meta h4{font-size:7.6pt;text-transform:uppercase;letter-spacing:.1em;color:#7a2be0;margin:5pt 0 1pt}
.meta h4:first-child{margin-top:0}
.meta p{font-size:8.3pt;line-height:1.35}
.sw div{display:grid;grid-template-columns:14pt 1fr auto;gap:5pt;align-items:center;font-size:8.2pt;margin:1.5pt 0}
.sw i{width:14pt;height:11pt;border-radius:2px;border:1px solid #0003}.sw code{font:7.8pt Consolas,monospace;color:#4b4466}
.cr{border-collapse:collapse;margin-top:3pt;width:100%;font-size:7.8pt}.cr td{padding:1.5pt 3pt;border-bottom:1px solid #eee}
.pair{display:inline-block;padding:0 5pt;border-radius:2px;font-weight:700;border:1px solid #0002}
.g{font-weight:700;color:#14705a}.g.warn{color:#a15c00}.g.bad{color:#b3261e}
.ft{position:absolute;left:.45in;right:.45in;bottom:.2in;font-size:7.5pt;color:#9a93b5;border-top:1px solid #eee;padding-top:3pt}
.cmp table{width:100%;border-collapse:collapse;margin-top:6pt;font-size:9pt}
.cmp th{background:#1c1530;color:#fff;text-align:left;padding:4pt 7pt;font-weight:600}
.cmp td{padding:3pt 7pt;border-bottom:1px solid #e6e1f2}.cmp tr:nth-child(even) td{background:#f8f6fc}
.e.Low{color:#14705a;font-weight:700}.e.Med{color:#a15c00;font-weight:700}.e.High{color:#b3261e;font-weight:700}
.note{font-size:8.4pt;color:#4b4466;margin-top:4pt}
.cmp h4{margin-top:8pt;font-size:9pt}
.refs{list-style:none;font-size:8pt;margin-top:2pt}`;

  fs.writeFileSync(PDF_HTML, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Omnex: 15 Design Directions</title><style>${css}</style></head><body>${cover}${lookPages}${table}</body></html>`, 'utf8');
}

function buildPdf() {
  buildPdfHtml();
  fs.mkdirSync(path.dirname(PDF_OUT), { recursive: true });
  if (fs.existsSync(PDF_OUT)) fs.unlinkSync(PDF_OUT);
  edge(['--no-pdf-header-footer', '--virtual-time-budget=5000', `--print-to-pdf=${PDF_OUT}`, fileUrl(PDF_HTML)]);
  const buf = fs.readFileSync(PDF_OUT);
  const pages = (buf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) || []).length;
  console.log(`PDF ${PDF_OUT}  ${Math.round(buf.length / 1024)} KB  pages=${pages}`);
}

const step = process.argv[2] || 'all';
if (step !== 'pdf') writeMockups();
if (step === 'shots' || step === 'all') renderShots();
if (step === 'pdf' || step === 'all') buildPdf();
