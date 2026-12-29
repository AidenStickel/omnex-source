// Builds docs/Omnex_Skills_with_Local_AI.pdf from parts/*.html (headless Edge via playwright-core), the same way
// docs/camera-guide/build.mjs does, with the numbered IEEE references of docs/local-ai-guide (refs.mjs).
// Run: PLAYWRIGHT_CORE=<path to playwright-core> node docs/skills-local-ai-guide/build.mjs [--png <dir>]
// Citations: [@key] or [@a,b]. Badges: {I} inference, {U} unverified, {P} proposal, {C} checked on the PC, {E} estimate.
// Two passes: the first PDF finds the page of each <h2 id>, the second fills the table of contents.
// Temporary files go to G:\OmnexWork\tmp when that drive exists (never C:).
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath, pathToFileURL } from "url";
import { REFS } from "./refs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const OUT = path.join(root, "docs", "Omnex_Skills_with_Local_AI.pdf");
const pngDir = process.argv.includes("--png") ? process.argv[process.argv.indexOf("--png") + 1] : null;
const TMP = fs.existsSync("G:\\OmnexWork") ? "G:\\OmnexWork\\tmp" : here;
fs.mkdirSync(TMP, { recursive: true });
const TITLE = "Omnex: Agent Skills with Local AI";

// ---------- the document ----------
const css = fs.readFileSync(path.join(here, "style.css"), "utf8");
const parts = fs.readdirSync(path.join(here, "parts")).filter((f) => f.endsWith(".html")).sort();
let body = parts.map((f) => fs.readFileSync(path.join(here, "parts", f), "utf8")).join("\n");
body = body
  .replaceAll("{I}", '<span class="inf">inference</span>')
  .replaceAll("{U}", '<span class="unv">unverified</span>')
  .replaceAll("{P}", '<span class="prop">proposal</span>')
  .replaceAll("{C}", '<span class="chk">checked</span>')
  .replaceAll("{E}", '<span class="est">estimate</span>');

const order = [];
// IEEE: runs of three or more consecutive numbers collapse to [a]–[b].
const cite = (nums) => {
  const out = [];
  for (let i = 0; i < nums.length; ) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    if (j - i >= 2) { out.push(`[${nums[i]}]&ndash;[${nums[j]}]`); i = j + 1; } else { out.push(`[${nums[i]}]`); i++; }
  }
  return out.join(", ");
};
body = body.replace(/\[@([\w,\- ]+)\]/g, (_, keys) =>
  cite(keys.split(",").map((k) => k.trim()).map((k) => {
    if (!REFS[k]) throw new Error("Unknown reference: " + k);
    if (!order.includes(k)) order.push(k);
    return order.indexOf(k) + 1;
  }).sort((a, b) => a - b)));
if (!order.includes("ieee")) order.push("ieee");
const unused = Object.keys(REFS).filter((k) => !order.includes(k));
if (unused.length) console.log("Unused references:", unused.join(", "));
const refsHtml = `<section class="flow"><h2 id="refs">References</h2><div class="refs">${order
  .map((k, i) => `<p>[${i + 1}] ${REFS[k].replace(/(https?:\/\/\S+?)(\.?)(?=\s|$)/g, '<span class="url">$1</span>$2')}</p>`)
  .join("\n")}</div></section>`;

const page = (toc) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${css}</style></head><body>
${body.replace(/<span class="pg" data-pg="([\w-]+)">[^<]*<\/span>/g, (_, id) => `<span class="pg" data-pg="${id}">${toc[id] ?? "&nbsp;&nbsp;"}</span>`)}
${refsHtml}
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

// Pass 1.
const first = path.join(TMP, "omnex-skills-local-ai-pass1.pdf");
await print(page({}), first);
const heads = [...body.matchAll(/<h2 id="([\w-]+)">([\s\S]*?)<\/h2>/g)].map((m) => ({ id: m[1], text: m[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim() }));
heads.push({ id: "refs", text: "References" });
const { out: t1 } = await pagesText(first);
const toc = {};
const norm = (s) => s.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
for (const h of heads) {
  const key = norm(h.text).slice(0, 40);
  // References sit at the end, and the word appears earlier too, so search from the back for them.
  const idx = h.id === "refs" ? t1.findLastIndex((t) => norm(t).includes("references1")) : t1.findIndex((t, i) => i > 0 && norm(t).includes(key));
  toc[h.id] = idx >= 0 ? String(idx + 1) : "?";
}
// Pass 2.
await print(page(toc), OUT);
const { doc, out: t2 } = await pagesText(OUT);
console.log(`PDF: ${OUT}\nPages: ${doc.numPages}\nReferences: ${order.length}`);
console.log("TOC:", heads.map((h) => `${h.text.slice(0, 50)} -> ${toc[h.id]}`).join("\n     "));
const blank = t2.map((t, i) => (t.replace(/Omnex: Agent Skills with Local AI · December 2026 Page \d+ of \d+/, "").trim().length < 40 ? i + 1 : 0)).filter(Boolean);
if (blank.length) console.log("Nearly blank pages:", blank.join(", "));
// Privacy check: no e-mail addresses in the text (npm scopes such as @opencode/cli are fine).
const mail = t2.flatMap((t, i) => (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t) ? [i + 1] : []));
if (mail.length) console.log("E-mail-like text on pages:", mail.join(", "));

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1.25 });
    const { canvas, context } = doc.canvasFactory.create(Math.ceil(vp.width), Math.ceil(vp.height));
    await pg.render({ canvasContext: context, viewport: vp, canvas }).promise;
    fs.writeFileSync(path.join(pngDir, `p${String(i).padStart(2, "0")}.png`), canvas.toBuffer("image/png"));
  }
  console.log("PNG pages in", pngDir);
}
await browser.close();
fs.rmSync(first, { force: true });
