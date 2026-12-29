// Builds docs/Omnex_Complete_How_To_Guide.pdf from parts/*.html (headless Edge via playwright-core), the same way
// docs/camera-guide/build.mjs does. The command reference (Section 10) is generated from the live phrase tables:
// extract-commands.mjs imports src/lib/voice/* and writes commands.json, then this script turns it into tables.
// CRT Bot stills come from docs/companion-commands-guide/img/; mockups from docs/redesign-concepts/shots/.
// Run: PLAYWRIGHT_CORE=<path to playwright-core> node docs/how-to-guide/build.mjs [--png <dir>]
// Two passes: the first PDF finds the page of each heading with an id, the second fills the contents and index.
// Temporary files go to G:\OmnexWork\tmp when that drive exists (never C:).
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath, pathToFileURL } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const OUT = path.join(root, "docs", "Omnex_Complete_How_To_Guide.pdf");
const pngDir = process.argv.includes("--png") ? process.argv[process.argv.indexOf("--png") + 1] : null;
const TMP = fs.existsSync("G:\\OmnexWork") ? "G:\\OmnexWork\\tmp" : here;
fs.mkdirSync(TMP, { recursive: true });
const TITLE = "Omnex Complete How-To Guide";

// ---------- the command reference, from the live code ----------
await import(pathToFileURL(path.join(here, "extract-commands.mjs")).href);
const { catalog, actions } = JSON.parse(fs.readFileSync(path.join(here, "commands.json"), "utf8"));

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// The matcher compares lowercase words without apostrophes; put the apostrophes back for reading.
const WORDS = { whats: "what's", lets: "let's", im: "I'm", i: "I", youre: "you're", dont: "don't", cant: "can't", heres: "here's", hows: "how's", didnt: "didn't", thats: "that's", its: "it's", todays: "today's", weeks: "week's", omnex: "Omnex", claude: "Claude", chatgpt: "ChatGPT", codex: "Codex", crt: "CRT", qr: "QR", ai: "AI", ais: "AIs", pc: "PC", womans: "woman's", mans: "man's", whos: "who's", wheres: "where's", isnt: "isn't" };
const pretty = (s) => s.replace(/\b[a-z]+\b/g, (w) => WORDS[w] ?? w);
const NAME_RE = /^(\[hey(?:\|ok\|okay)?\] )?\[(?:crt bot|vio|argus)[^\]]*\] /;
const pattern = (p) => {
  const named = NAME_RE.test(p);
  // A catch-all slot: the step checks the words itself (a camera correction, a game answer).
  if (/^\{\w+\}$/.test(p.replace(NAME_RE, ""))) return { named, html: "<i>any words its own rule accepts</i>" };
  const body = esc(pretty(p.replace(NAME_RE, ""))).replace(/\|/g, "/").replace(/\{(\w+)\}/g, "<i>&lsaquo;$1&rsaquo;</i>");
  return { named, html: body };
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const AREAS = [
  ["move", "Companion: move and place", "come corner perch follow stay wander hide show sleep wake bigger smaller switch dance wave spin stop sayhi"],
  ["fun", "Companion: fun and games", "joke fact feel trick highfive game"],
  ["attention", "Companion: attention, timers and quiet mode", "look watch mute hush talkagain louder softer remindat timer pomodoro watchfor"],
  ["modes", "Companion: modes, personality and names", "mode calmer playful talkless talkmore callme rename"],
  ["care", "Companion: pet care, chat and memory", "goodjob bad chat remember recall"],
  ["omnex", "Companion: Omnex, media, info, routines and capture", "brain train pc downloads pausedl musicdance rate songs calendar weather news lookup morning night back leaving notethis summarize copy_last_answer"],
  ["status", "Companion: AI status, jobs and accounts", "status jobs switchacct"],
  ["play", "Companion: rough handling and desktop play", "makeup toss roughcount cursorgame photo toy blocks radial toscreen comments peek climb"],
  ["lyrics", "Companion: lyrics and captions", "lyrics"],
  ["desk", "Companion: desktop life and screen help", "screenhelp screens climbon aware"],
  ["memory", "Companion: memory of you and lessons", "memusual memlearn memwipe lessonshow lessonteach lessonagain lessonquiz lessonlist lessonstop"],
  ["phone", "Companion: CRT Bot and the phone", "phone"],
  ["argus", "Companion: Argus talk (briefings, conversation, personality, monitors)", "atalkbrief atalkend atalkwhisper atalkowner atalkenroll atalkstyle atalkpro atalkmon atalkplace atalkhud"],
];
const areaOf = (e) => AREAS.find((a) => a[2].split(" ").includes(e.op ?? e.action))?.[0] ?? "omnex";

const badges = (e) => {
  const b = [];
  if (e.group === "Companion" && e.onOnly) b.push('<span class="on">companion on only</span>');
  if (e.group !== "Companion" && e.onOnly) b.push('<span class="take">companion answers while on</span>');
  if (e.group === "Camera") b.push('<span class="cam">camera</span>');
  if (/asks first/i.test(e.describe)) b.push('<span class="ask">asks first</span>');
  if (/\(AI\)/.test(e.describe)) b.push('<span class="tok">uses AI</span>');
  if (!e.action && /^Argus/.test(e.group)) b.push('<span class="nv">needs a device, a game or a waiting answer</span>');
  else if (!e.action) b.push('<span class="nv">only while a camera game waits</span>');
  if (/^Argus/.test(e.group) || /^atalk/.test(e.op ?? "")) b.push('<span class="nv">not verified live</span>');
  return b.join(" ");
};

let secNo = 2; // 10.1 is hand-written; generated sub-sections start at 10.2
const refTable = (id, title, list, intro = "") => {
  const rows = list
    .map((e) => {
      const pats = e.phrases.map(pattern);
      return `<tr><td>${pats.map((p) => `<span class="ph">${p.html}</span>`).join("")}</td><td>${esc(cap(e.describe))}</td><td class="ex">&ldquo;${esc(pretty(e.example))}&rdquo;</td><td>${badges(e)}</td></tr>`;
    })
    .join("\n");
  const named = list.some((e) => NAME_RE.test(e.phrases[0] ?? ""));
  const h = `<h3 id="${id}">10.${secNo++} ${esc(title)} (${list.length})</h3>`;
  const argus = list.every((e) => /^Argus/.test(e.group) || /^atalk/.test(e.op ?? ""));
  const who = argus ? "&ldquo;Argus, &hellip;&rdquo;, &ldquo;Hey Argus, &hellip;&rdquo;" : "&ldquo;CRT Bot, &hellip;&rdquo;, &ldquo;Hey Bot, &hellip;&rdquo;";
  const note = named ? `<p class="grp-intro">${intro}A name may come first in every phrase here (${who}).</p>` : intro ? `<p class="grp-intro">${intro}</p>` : "";
  return `${h}${note}<table class="ref"><colgroup><col class="r1"><col class="r2"><col class="r3"><col class="r4"></colgroup><thead><tr><th>Say (any of these)</th><th>What happens</th><th>Example</th><th>Notes</th></tr></thead><tbody>\n${rows}\n</tbody></table>`;
};

const companion = catalog.filter((e) => e.group === "Companion");
const camera = catalog.filter((e) => e.group === "Camera");
const others = catalog.filter((e) => e.group !== "Companion" && e.group !== "Camera");
const GROUP_ORDER = ["Omnex pages", "Chat", "Code", "Notes", "Library and installs", "Automation", "Usage questions", "Omnex window", "Voice", "Voice library", "Voice models", "Voice Studio", "Everyday", "Computer", "Argus Control", "Argus hands", "Argus"];
const groups = [...new Set([...GROUP_ORDER, ...others.map((e) => e.group)])].filter((g) => others.some((e) => e.group === g));

let ref = "";
ref += `<h3 id="ref-core">10.${secNo++} The core voice actions (${actions.length})</h3><p class="grp-intro">Every action voice control can run. The phrase groups after this table are extra wordings that lead to these actions. The home AI, custom commands and chains use the same list.</p>`;
const actGroups = [...new Set(actions.map((a) => a.group))];
// One small table per group, each under its own heading, so a group label never sits alone at a page end.
for (const g of actGroups) {
  const list = actions.filter((x) => x.group === g);
  ref += `<h4>${esc(g)} (${list.length})</h4><table class="ref act"><colgroup><col class="a1"><col class="a2"><col class="a3"></colgroup><thead><tr><th>What happens</th><th>Examples you can say</th><th>Notes</th></tr></thead><tbody>`;
  for (const a of list) {
    const n = [a.risk === "confirm" ? '<span class="ask">asks first</span>' : a.risk === "depends" ? '<span class="ask">asks when risky</span>' : "", a.pc ? '<span class="def">acts on the PC</span>' : "", a.group === "Camera" ? '<span class="cam">camera</span>' : ""].filter(Boolean).join(" ");
    ref += `<tr><td>${esc(a.describe)}</td><td class="ex">${a.examples.map((x) => `&ldquo;${esc(x)}&rdquo;`).join(" &middot; ")}</td><td>${n}</td></tr>`;
  }
  ref += `</tbody></table>`;
}
for (const [k, title] of AREAS) {
  const list = companion.filter((e) => areaOf(e) === k);
  if (list.length) ref += refTable(`ref-c-${k}`, title, list);
}
ref += refTable("ref-camera", "Camera and camera games", camera, "Camera phrases need the matching feature not set to Off (Camera &rarr; Settings). Game phrases need Camera games on. ");
for (const g of groups) ref += refTable(`ref-${g.toLowerCase().replace(/[^a-z]+/g, "-")}`, g, others.filter((e) => e.group === g));

const COUNTS = {
  N_CATALOG: catalog.length, N_ACTIONS: actions.length, N_TOTAL: catalog.length + actions.length, N_COMPANION: companion.length, N_CAMERA: camera.length,
  N_PHRASES: catalog.reduce((n, e) => n + e.phrases.length, 0), N_OTHER: others.length,
  // The hand-written tables after the generated ones carry on the numbering.
  R1: `10.${secNo}`, R2: `10.${secNo + 1}`, R3: `10.${secNo + 2}`, R4: `10.${secNo + 3}`,
};

// ---------- the document ----------
const css = fs.readFileSync(path.join(here, "style.css"), "utf8");
const parts = fs.readdirSync(path.join(here, "parts")).filter((f) => f.endsWith(".html")).sort();
let body = parts.map((f) => fs.readFileSync(path.join(here, "parts", f), "utf8")).join("\n");
body = body.replace("<!--COMMAND-REFERENCE-->", ref).replace(/\{\{([A-Z]\w*)\}\}/g, (_, k) => String(COUNTS[k] ?? "?"));
// Shorthand: {A:state} animation badge; {CRT:name} a CRT Bot still; {DEF:x} default badge; status labels.
body = body
  .replace(/\{A:([\w]+)\}/g, '<span class="an">$1</span>')
  .replace(/\{CRT:([\w-]+)\}/g, '<img class="crt" src="../companion-commands-guide/img/crt-$1.png" alt="CRT Bot $1">')
  .replace(/\{DEF:([^}]+)\}/g, '<span class="def">default: $1</span>')
  .replaceAll("{NV}", '<span class="nv">not verified live</span>')
  .replaceAll("{ON}", '<span class="on">companion on only</span>')
  .replaceAll("{CAM}", '<span class="cam">camera</span>')
  .replaceAll("{ASK}", '<span class="ask">asks first</span>')
  .replaceAll("{NET}", '<span class="net">needs internet</span>')
  .replaceAll("{SOON}", '<span class="soon">being built</span>')
  .replaceAll("{TOK}", '<span class="tok">uses AI</span>')
  .replaceAll("{INF}", '<span class="inf">inference</span>');

const page = (toc) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${css}</style></head><body>
${body.replace(/<span class="pg" data-pg="([\w-]+)">[^<]*<\/span>/g, (_, id) => `<span class="pg" data-pg="${id}">${toc[id] ?? "&nbsp;&nbsp;"}</span>`)}
</body></html>`;

const footer = `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7.5px;color:#7a8090;padding:0 0.55in;display:flex;justify-content:space-between"><span>${TITLE} &middot; December 2026</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;

const browser = await chromium.launch({ channel: "msedge" });
const print = async (html, file) => {
  const htmlFile = path.join(here, "index.html");
  fs.writeFileSync(htmlFile, html);
  const p = await browser.newPage();
  await p.goto(pathToFileURL(htmlFile).href, { waitUntil: "load" });
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: file, format: "Letter", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: footer, margin: { top: "0.5in", bottom: "0.6in", left: "0.55in", right: "0.55in" } });
  await p.close();
};

const pdfjs = await import(pathToFileURL(path.join(root, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).href);
const pagesText = async (file) => {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((t) => t.str).join(" ").replace(/\s+/g, " "));
  }
  return { doc, out };
};

// Pass 1: find each heading with an id, in document order, after the contents pages (marked TOCEND).
const first = path.join(TMP, "omnex-howto-guide-pass1.pdf");
await print(page({}), first);
const clean = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
const heads = [...body.matchAll(/<h([234])[^>]*\bid="([\w-]+)"[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => ({ id: m[2], text: clean(m[3]) }));
const { out: t1 } = await pagesText(first);
const norm = (s) => s.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
const nt = t1.map(norm);
let at = Math.max(0, nt.findIndex((t) => t.includes("tocend")) + 1);
const toc = {};
const missing = [];
for (const h of heads) {
  const key = norm(h.text).slice(0, 48);
  const idx = nt.findIndex((t, i) => i >= at && t.includes(key));
  if (idx >= 0) {
    toc[h.id] = String(idx + 1);
    at = idx;
  } else {
    toc[h.id] = "?";
    missing.push(h.text);
  }
}
// Pass 2.
await print(page(toc), OUT);
const { doc, out: t2 } = await pagesText(OUT);
console.log(`PDF: ${OUT}\nPages: ${doc.numPages}`);
console.log("Commands:", JSON.stringify(COUNTS));
console.log("Headings:", heads.length, "| not found:", missing.length ? missing.join(" | ") : "none");
const refs = [...body.matchAll(/data-pg="([\w-]+)"/g)].map((m) => m[1]).filter((id) => !toc[id]);
if (refs.length) console.log("Contents/index ids with no heading:", [...new Set(refs)].join(", "));
const blank = t2.map((t, i) => (t.replace(new RegExp(`${TITLE} · December 2026 Page \\d+ of \\d+`), "").trim().length < 40 ? i + 1 : 0)).filter(Boolean);
if (blank.length) console.log("Nearly blank pages:", blank.join(", "));
// Privacy check: no e-mail addresses. The chat routing words (@claude, @chatgpt, @home, @code, @agent, @local, @gpt) are commands.
const mail = t2.flatMap((t, i) => (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t) ? [i + 1] : []));
if (mail.length) console.log("Possible e-mail addresses on pages:", mail.join(", "));
const ats = t2.flatMap((t, i) => [...t.matchAll(/@(\w+)/g)].map((m) => m[1]).filter((w) => !/^(claude|chatgpt|home|code|agent|local|gpt|openai|mentions?)$/i.test(w)).map((w) => `${i + 1}:@${w}`));
if (ats.length) console.log("Other @ words:", ats.join(", "));

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1.25 });
    const { canvas, context } = doc.canvasFactory.create(Math.ceil(vp.width), Math.ceil(vp.height));
    await pg.render({ canvasContext: context, viewport: vp, canvas }).promise;
    fs.writeFileSync(path.join(pngDir, `p${String(i).padStart(3, "0")}.png`), canvas.toBuffer("image/png"));
  }
  console.log("PNG pages in", pngDir);
}
await browser.close();
fs.rmSync(first, { force: true });
