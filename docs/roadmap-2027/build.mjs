// Builds docs/Omnex_Roadmap_200_Ideas_and_10_Looks.pdf:
// 200 new ideas, a release roadmap, 10 looks (Windows, Mac, phone) and Omnex Mobile 2.0 screens.
// Deterministic, no network, no AI. Headless Edge renders the mockups and prints the PDF.
//   node docs/roadmap-2027/build.mjs          (render + PDF)
//   node docs/roadmap-2027/build.mjs pdf      (PDF from existing renders)
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { LOOKS, MOBILE_SCREENS, mobileScreen, phone, renderDesktop } from "./looks.mjs";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "Omnex_Roadmap_200_Ideas_and_10_Looks.pdf");
const MOCK = join(here, "mockups"), SHOTS = join(here, "shots");
const ideas = JSON.parse(readFileSync(join(here, "ideas-200.json"), "utf8"));
const logo = `data:image/png;base64,${readFileSync(join(here, "..", "..", "src", "assets", "omnex-logo.png")).toString("base64")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");

// ---------- checks ----------
const all = Object.entries(ideas).flatMap(([cat, list]) => list.map(([n, d]) => ({ cat, n, d })));
if (all.length !== 200) throw new Error(`Expected 200 ideas, found ${all.length}`);
if (new Set(all.map((x) => x.n.toLowerCase())).size !== 200) throw new Error("Duplicate idea names");
if (LOOKS.length !== 10) throw new Error("Expected 10 looks");
all.forEach((x, i) => (x.id = i + 1));
const byCat = (c) => all.filter((x) => x.cat === c).map((x) => x.id);

// ---------- roadmap (bigger bundles; owner priorities: Mobile 2.0, voice/images, writing/research) ----------
const RELEASES = [
  { v: "5.4", name: "Omnex Mobile 2.0 + Solid Ground", goal: "The phone becomes a full Omnex: chat with every model through your PC, every statistic, control your PC. Plus the safety work that protects your data.",
    cats: ["Omnex Mobile 2.0"], extra: ["Selective Sync", "Sync History", "Server Health Widget", "Incognito Chats"], official: "Off-site backups, beta channel, signing-key password and the sync conflict viewer from the 5.3 Solid Ground plan.",
    fixes: ["Server backups live on the same drive as the server.", "The update signing key has no password.", "Phone prompts can't target an existing chat yet."] },
  { v: "5.6", name: "Voice and Vision", goal: "Talk to Omnex and show it things: dictation, voice chat, local transcription, screenshots and local image generation.",
    cats: ["Voice and audio", "Images and vision"], fixes: ["PDF attachments are not supported in chat yet."] },
  { v: "5.8", name: "Write and Research", goal: "Long documents, deep research with sources, and the chat tools that make both easier.",
    cats: ["Writing and documents", "Research", "Chat power tools"], fixes: ["Token counts before sending are estimates; use provider tokenizers."] },
  { v: "6.0", name: "Orchestration and Agents", goal: "The official 5.5 Orchestration release (AI Team Builder, Visual Workflow Builder, Parallel Task Processing), extended with agents you can trust for long jobs.",
    cats: ["Agents", "Automation and integrations"], fixes: ["Multi-AI answers appear only when each step finishes; stream them.", "Stop only applies between Multi-AI steps."] },
  { v: "6.2", name: "Desktop Assistant and Interface", goal: "The official 5.8 Desktop assistant (command palette, floating assistant, screen and clipboard helpers, voice, widgets) plus a more flexible interface.",
    cats: ["Interface", "Personal productivity"], fixes: ["Aurora's glass is heavy on weak GPUs; turn on Reduce transparency automatically."] },
  { v: "6.4", name: "Data and Code", goal: "Answer questions about your files and data, and keep your repositories healthy.",
    cats: ["Data and spreadsheets", "Coding extras"], fixes: ["Chat context uses keyword search; use embeddings in chat too."] },
  { v: "6.6", name: "Local AI 3 and Money", goal: "Get more from your own hardware and spend less on the cloud.",
    cats: ["Local AI 3", "Cost and plans"], fixes: ["GPU numbers show allocation only; add utilization and temperature.", "Built-in prices go stale; refresh automatically."] },
  { v: "6.8", name: "Ecosystem and Platforms", goal: "The official 6.0 Ecosystem (extensions, MCP, workflow marketplace) and better ways to install and launch Omnex on Windows and Mac.",
    cats: ["Platforms", "Sync and devices"], fixes: ["Installer isn't code-signed, so SmartScreen warns."] },
  { v: "7.0", name: "Learn, Reflect and Play", goal: "Omnex as a tutor and a mirror: learning tools, insights about how you use AI, privacy controls and a little fun.",
    cats: ["Learning", "Insights", "Privacy and safety", "Fun and creative"], fixes: ["Chats are encrypted at rest but not end-to-end."] },
];
const assigned = new Map();
for (const r of RELEASES) {
  r.ids = [...new Set([...r.cats.flatMap(byCat), ...(r.extra || []).map((n) => all.find((x) => x.n === n)?.id)])].filter(Boolean);
  for (const id of r.ids) { if (assigned.has(id)) r.ids = r.ids.filter((x) => x !== id); else assigned.set(id, r.v); }
}
// Ideas pulled forward into 5.4 leave their category's release.
for (const r of RELEASES) r.ids = r.ids.filter((id) => assigned.get(id) === r.v);
if (assigned.size !== 200) throw new Error(`Roadmap covers ${assigned.size} of 200 ideas`);

// ---------- renders ----------
const work = mkdtempSync(join(tmpdir(), "omnex-2027-"));
mkdirSync(MOCK, { recursive: true }); mkdirSync(SHOTS, { recursive: true });
const jobs = [];
for (const [i, k] of LOOKS.entries()) {
  const n = String(i + 1).padStart(2, "0");
  jobs.push({ file: `${n}-${k.slug}-windows`, html: renderDesktop(k, "windows"), w: 1440, h: 900, scale: 1 });
  jobs.push({ file: `${n}-${k.slug}-mac`, html: renderDesktop(k, "mac"), w: 1440, h: 900, scale: 1 });
  jobs.push({ file: `${n}-${k.slug}-phone`, html: phone(k), w: 824, h: 1784, scale: 1 });
}
// Phones: 412x892 CSS at 2x via html{zoom:2}; headless Edge has a minimum window width, so no scale flag.
for (const s of MOBILE_SCREENS) jobs.push({ file: s.slug, html: mobileScreen(s), w: 824, h: 1784, scale: 1 });

if (process.argv[2] !== "pdf") {
  const queue = [...jobs];
  await Promise.all([0, 1, 2, 3].map(async (w) => {
    while (queue.length) {
      const j = queue.shift();
      const html = join(MOCK, `${j.file}.html`), png = join(SHOTS, `${j.file}.png`);
      writeFileSync(html, j.html, "utf8");
      if (existsSync(png)) rmSync(png);
      await run(edge, ["--headless", "--disable-gpu", "--hide-scrollbars", `--force-device-scale-factor=${j.scale}`, `--user-data-dir=${join(work, "p" + w)}`,
        `--window-size=${j.w},${j.h}`, "--virtual-time-budget=3000", `--screenshot=${png}`, pathToFileURL(html).href], { windowsHide: true }).catch(() => {});
      if (!existsSync(png) || statSync(png).size < 8000) throw new Error(`Render failed: ${j.file}`);
    }
  }));
  console.log(`rendered ${jobs.length} images`);
}
const img = (f) => pathToFileURL(join(SHOTS, `${f}.png`)).href;

// ---------- document ----------
const ideaPages = Object.entries(ideas).map(([cat, list]) => `<section class="cat"><h3>${esc(cat)} <span>${list.length} ideas</span></h3><div class="fgrid">${list.map(([n, d]) => { const x = all.find((y) => y.n === n); return `<div class="f"><b><i>${x.id}</i>${esc(n)}</b><p>${esc(d)}</p><small>→ ${assigned.get(x.id)}</small></div>`; }).join("")}</div></section>`).join("");

const relPages = RELEASES.map((r) => `<section class="upd"><div class="uhead"><span class="ver">${r.v}</span><div><h3>${esc(r.name)}</h3><p>${esc(r.goal)}</p></div><span class="ucount">${r.ids.length} ideas</span></div>
  ${r.official ? `<p class="small"><b>Also includes:</b> ${esc(r.official)}</p>` : ""}
  <div class="relcols"><div><h4>New features</h4><div class="ids">${r.ids.map((id) => `<span><i>#${id}</i> ${esc(all[id - 1].n)}</span>`).join("")}</div></div><div><h4>Fixes</h4><ul>${r.fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div></div></section>`).join("");

const W = [["nav", "Navigation"], ["composer", "Composer"], ["model", "Model picker"], ["online", "Online/Offline switch"], ["sync", "Sync status"], ["settings", "Settings"]];
const lookPages = LOOKS.map((k, i) => {
  const n = String(i + 1).padStart(2, "0");
  return `<section class="page look"><div class="dhead"><div class="big">${i + 1}</div><div><div class="label">LOOK ${i + 1} OF 10 · ${esc(k.style.toUpperCase())}</div><h2>${esc(k.name)}</h2></div></div>
  <div class="plab">Windows</div><img class="shot" src="${img(`${n}-${k.slug}-windows`)}">
  <p class="concept">${esc(k.desc)}</p>
  <h4>Where the buttons are</h4><ul class="where">${W.map(([key, t]) => `<li><b>${t}:</b> ${esc(k.where[key])}</li>`).join("")}</ul></section>
  <section class="page look"><div class="two-shots"><div><div class="plab">Mac</div><img class="shot" src="${img(`${n}-${k.slug}-mac`)}"></div><div class="phonecol"><div class="plab">Phone (Omnex Mobile 2.0)</div><img class="phoneshot" src="${img(`${n}-${k.slug}-phone`)}"></div></div>
  <div class="platnotes"><div><h4>Windows</h4><p>${esc(k.platforms.windows)}</p></div><div><h4>Mac</h4><p>${esc(k.platforms.mac)}</p></div><div><h4>Phone</h4><p>${esc(k.platforms.phone)}</p></div></div>
  <p><b>Best for:</b> ${esc(k.best)}.</p></section>`;
}).join("");

const mobilePages = `<section class="page"><h2 class="sech">Omnex Mobile 2.0</h2><p class="lead">The phone app grows from a prompt queue into a full Omnex: chat with every model your PC can reach, every statistic, tasks and approvals, and control of your PC. Shown in Omnex Dark; the phone follows whatever theme you pick on your computer.</p>
  <div class="mgrid">${MOBILE_SCREENS.slice(0, 3).map((s) => `<figure><img src="${img(s.slug)}"><figcaption><b>${esc(s.title)}</b>${esc(s.about)}</figcaption></figure>`).join("")}</div></section>
  <section class="page"><div class="mgrid">${MOBILE_SCREENS.slice(3).map((s) => `<figure><img src="${img(s.slug)}"><figcaption><b>${esc(s.title)}</b>${esc(s.about)}</figcaption></figure>`).join("")}</div>
  <h3 class="sub">How the phone reaches your PC</h3><p>Your local models and cloud sign-ins live on your PC, so the phone talks to models <i>through</i> it. You chose both connection modes:</p>
  <table class="modes"><tr><th></th><th>Live link</th><th>Through your server</th></tr>
  <tr><td>How</td><td>Omnex on your PC opens a small, signed-in connection on Tailscale and your home Wi-Fi.</td><td>Messages go through your sync server; the PC picks them up and writes answers back.</td></tr>
  <tr><td>Replies</td><td>Stream word by word, like on the PC.</td><td>Arrive a few seconds later, all at once.</td></tr>
  <tr><td>Needs</td><td>Omnex running on the PC; Tailscale on or same Wi-Fi.</td><td>Only what sync already needs.</td></tr>
  <tr><td>Best for</td><td>Chatting.</td><td>Queuing work and when the live link can't connect (automatic fallback).</td></tr></table>
  <p class="small">Notifications: push through your own server (ntfy in Docker on your PC) and in-app alerts. Android only.</p></section>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex roadmap: 200 ideas and 10 looks</title><style>
@page{size:Letter;margin:12mm}*{box-sizing:border-box}body{font-family:"Segoe UI",sans-serif;color:#1c2230;font-size:10.5pt;line-height:1.45;margin:0}
h1,h2,h3,h4{margin:0;line-height:1.2}.page{break-after:page}
.cover{height:250mm;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;background:radial-gradient(800px 500px at 85% 15%,#3d1f75,transparent),#0e0c16;color:#fff;padding:22mm;border-radius:5mm}
.cover img{width:46mm;margin-bottom:8mm}.cover .k{letter-spacing:6px;opacity:.7}.cover h1{font-size:40pt;font-weight:800;margin:5mm 0}.cover p{font-size:14pt;opacity:.85;max-width:150mm}
.stats{display:flex;gap:6mm;margin-top:12mm}.stats div{border:1px solid #ffffff40;border-radius:4mm;padding:4mm 6mm}.stats b{display:block;font-size:24pt}
.sech{font-size:22pt;color:#3d1f75;margin-bottom:3mm}.lead{color:#555;margin:0 0 5mm}.sub{margin:6mm 0 2mm;color:#3d1f75}
.note{background:#f4f0fb;border-left:4px solid #8b5cf6;padding:3mm 5mm;margin:3mm 0;font-size:10pt}
.cat{margin-bottom:4mm}.cat h3{font-size:13pt;color:#5b2a86;border-bottom:2px solid #e8dff5;padding-bottom:1.5mm;margin:4mm 0 2.5mm}.cat h3 span{float:right;color:#999;font-size:9.5pt}
.fgrid{display:grid;grid-template-columns:1fr 1fr;gap:2.2mm 6mm}.f{break-inside:avoid}.f b i{font-style:normal;display:inline-block;min-width:8mm;color:#8b5cf6;font-size:9pt}.f p{margin:.4mm 0 0 8mm;color:#4a5160;font-size:9.4pt}.f small{margin-left:8mm;color:#8b5cf6;font-size:8.5pt}
.upd{break-inside:avoid;border:1px solid #e8dff5;border-radius:4mm;padding:4.5mm;margin-bottom:4.5mm}.uhead{display:flex;gap:5mm;align-items:center;margin-bottom:2mm}.ver{background:#3d1f75;color:#fff;font-weight:800;font-size:15pt;border-radius:3mm;padding:2mm 4mm}.uhead h3{font-size:14pt}.uhead p{margin:.5mm 0 0;color:#555}.ucount{margin-left:auto;color:#8b5cf6;font-weight:700;white-space:nowrap}
.relcols{display:grid;grid-template-columns:2fr 1fr;gap:5mm}.relcols h4{font-size:10pt;color:#5b2a86;margin:2mm 0 1.5mm}.ids{display:flex;flex-wrap:wrap;gap:1.2mm}.ids span{background:#f4f0fb;border-radius:2mm;padding:.6mm 2mm;font-size:8.6pt}.ids i{font-style:normal;color:#8b5cf6}
ul{margin:0;padding-left:5mm}li{margin-bottom:1mm}.small{font-size:9.5pt}
.dhead{display:flex;gap:4mm;align-items:center;margin-bottom:3mm}.big{font-size:30pt;font-weight:800;color:#8b5cf6;width:14mm}.label{font-size:8.5pt;letter-spacing:1.5px;color:#888}.dhead h2{font-size:22pt}
.plab{font-size:8.5pt;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#8b5cf6;margin:2mm 0 1mm}
.shot{width:100%;border-radius:2mm;border:1px solid #ddd;box-shadow:0 1.5mm 4mm #0002}.concept{font-size:11pt;margin:4mm 0 2mm}.where{columns:2;column-gap:8mm;font-size:9.8pt}.look h4{color:#5b2a86;margin-top:3mm}
.two-shots{display:grid;grid-template-columns:1fr 52mm;gap:5mm;align-items:start}.phoneshot{width:100%;border-radius:5mm;border:1.5mm solid #111;box-shadow:0 1.5mm 4mm #0003}
.platnotes{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm;margin:4mm 0}.platnotes p{margin:1mm 0;font-size:9.8pt}
.mgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm}.mgrid img{width:100%;border-radius:5mm;border:1.5mm solid #111}.mgrid figure{margin:0}.mgrid figcaption{font-size:9pt;color:#444;margin-top:2mm}.mgrid figcaption b{display:block;color:#3d1f75;font-size:10.5pt}
.modes{width:100%;border-collapse:collapse;font-size:9.5pt;margin:2mm 0}.modes td,.modes th{border:1px solid #e8dff5;padding:2mm;vertical-align:top;text-align:left}.modes th{background:#f4f0fb}
</style></head><body>
<section class="page"><div class="cover"><img src="${logo}"><div class="k">OMNEX · ROADMAP 2027</div><h1>200 ideas, 10 new looks</h1><p>A new roadmap from 5.4 to 7.0, ten design looks shown on Windows, Mac and the phone, and the plan for Omnex Mobile 2.0.</p>
<div class="stats"><div><b>200</b>new ideas</div><div><b>10</b>looks × 3 platforms</div><div><b>${RELEASES.length}</b>releases</div><div><b>6</b>phone screens</div></div><p style="font-size:10pt;margin-top:14mm;opacity:.6">Prepared November 29, 2026 · current release 5.2.0</p></div></section>
<section class="page"><h2 class="sech">How to read this</h2>
<div class="note"><b>Ideas are new.</b> None of the 200 repeat the 150 in the Vision Roadmap PDF or anything already on the roadmap. Each idea shows the release it is suggested for (→ 5.6 and so on).</div>
<div class="note"><b>The roadmap follows your answers.</b> Bigger bundles, Mobile 2.0 first, then your top priorities (voice and images, writing and research). Official releases 5.5, 5.8 and 6.0 are folded into 6.0, 6.2 and 6.8. Nothing changes in the app's Roadmap page until you pick what to build.</div>
<div class="note"><b>The looks follow the 50 Layout Designs.</b> Every image is the real Omnex screen with your hex logo, the same pages and the same chat; only where things sit and how they look changes. Each look shows Windows, Mac and the new phone home screen, plus "Where the buttons are". The logo stays purple in every look; accents vary. You said these are ideas for now, so none are being built.</div>
<ol style="font-size:12pt;line-height:2;margin-top:6mm"><li>Omnex Mobile 2.0 (6 screens)</li><li>New roadmap (${RELEASES.length} releases)</li><li>200 new ideas (20 areas)</li><li>10 looks: Windows, Mac and phone</li></ol></section>
${mobilePages}
<section class="page"><h2 class="sech">New roadmap</h2><p class="lead">Suggested order after 5.2. Numbers refer to the ideas list.</p>${relPages}</section>
<section class="page"><h2 class="sech">200 new ideas</h2>${ideaPages}</section>
${lookPages}
</body></html>`;
const printHtml = join(here, "print.html");
writeFileSync(printHtml, html, "utf8");
await run(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(work, "pdf")}`, "--virtual-time-budget=8000", `--print-to-pdf=${OUT}`, pathToFileURL(printHtml).href], { windowsHide: true });
try { rmSync(work, { recursive: true, force: true }); } catch { /* Edge may hold locks */ }
console.log(`wrote ${OUT} (${Math.round(statSync(OUT).size / 1024)} KB)`);
