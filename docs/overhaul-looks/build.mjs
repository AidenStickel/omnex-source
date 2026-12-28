// Builds docs/Omnex_Overhaul_10_Looks.pdf (round 1) or, with --r2, docs/Omnex_Overhaul_Finalists.pdf (round 2: 3 finalists x 3
// variations) from the clickable preview in docs/overhaul-looks/preview.
// Deterministic, no network, no AI. Headless Microsoft Edge (through playwright-core) draws the same HTML/CSS
// screens the preview shows, as vector pages (1500 x 1040 px, landscape), with in-document links between hubs.
//
//   PLAYWRIGHT_CORE=<path to playwright-core> node docs/overhaul-looks/build.mjs            -> writes the PDF
//   ... build.mjs --png DIR [--only 1,3-chat,5-light]                                        -> PNGs + layout checks
//   ... build.mjs --pages DIR [--first N --last M]                                            -> PNGs of PDF pages
//   add --r2 to any of these for round 2 (--only takes ids like CS-A or CS-A-chat; --adv checks Advanced mode)
// Temp files go to G:\OmnexWork\tmp (owner's rule). Read-only on every app source file.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const preview = path.join(here, "preview");
const R2 = process.argv.includes("--r2");
const out = path.resolve(here, "..", R2 ? "Omnex_Overhaul_Finalists.pdf" : "Omnex_Overhaul_10_Looks.pdf");
// Round 2 loads the round-1 base (shared atoms, Home bits, hub bodies used as helpers) plus its own files.
const R2_CSS = ["base.css", "looks-a.css", "r2-core.css", "r2-cs.css", "r2-la.css", "r2-or.css"];
const R2_JS = ["icons.js", "data.js", "parts.js", "hubs.js", "render.js", "looks-a.js", "r2-core.js", ...["cs", "la", "or"].flatMap((f) => ["a", "b", "c"].map((x) => `r2-${f}-${x}.js`))];
const PW = process.env.PLAYWRIGHT_CORE;
if (!PW) throw new Error("Set PLAYWRIGHT_CORE to the playwright-core folder");
const { chromium } = createRequire(import.meta.url)(PW);
const EDGE = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
const TMP = fs.existsSync("G:\\") ? "G:\\OmnexWork\\tmp\\overhaul-looks" : path.join(process.env.TEMP || ".", "overhaul-looks");
fs.mkdirSync(TMP, { recursive: true });
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };

const browser = await chromium.launch({ executablePath: EDGE, args: ["--allow-file-access-from-files", "--disable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const HUBS = ["home", "chat", "argus", "camera", "code", "library", "ai", "system", "settings"];

// Text that leaves the screen, ellipsis cuts and clipped boxes (same idea as docs/redesign-concepts/render.mjs).
const CHECK = `(() => {
  const out = [];
  const name = (el) => (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase());
  const txt = (el) => (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 40);
  const root = document.querySelector(".scr").getBoundingClientRect();
  for (const el of document.querySelectorAll(".scr *")) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    const leaf = el.children.length === 0 && el.textContent.trim();
    if (leaf && (r.right > root.right + 1 || r.bottom > root.bottom + 1 || r.left < root.left - 1)) out.push("outside: " + name(el) + " '" + txt(el) + "'");
    if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && !el.matches(".cv-t,.srch span")) out.push("cut: '" + txt(el) + "'");
    if (/(hidden|clip)/.test(cs.overflowY + cs.overflow) && el.scrollHeight > el.clientHeight + 3 && el.clientHeight > 24 && !el.matches(".scr,.stg-desk,.cam-view,.thread,.meter,.hero,.ix-th,.lc-prev")) out.push("clipped-y " + (el.scrollHeight - el.clientHeight) + "px: " + name(el));
    if (/(hidden|clip)/.test(cs.overflowX + cs.overflow) && el.scrollWidth > el.clientWidth + 3 && cs.textOverflow !== "ellipsis" && el.clientWidth > 24 && !el.matches(".scr,.stg-desk,.cam-view,.meter,.hero")) out.push("clipped-x " + (el.scrollWidth - el.clientWidth) + "px: " + name(el));
  }
  for (const el of document.querySelectorAll(".pn, .pg-b > *, .pn-b, .ck, .ck > *, .soft, .r2 .pg-b, .h1-col, .ag-r, .cam-r, .cam-l, .sys-l, .sys-r, .ai-l, .ai-r, .h3-l, .h3-r, .h6-side, .h7-side, .h8-r, .bt, .tr, .set-body, .ap-th")) {
    if (el.scrollHeight > el.clientHeight + 2) out.push("overflow " + (el.scrollHeight - el.clientHeight) + "px: " + name(el) + " '" + txt(el) + "'");
  }
  const th = document.querySelector(".thread"); if (th && th.scrollHeight > th.clientHeight + 3) out.push("thread hides " + (th.scrollHeight - th.clientHeight) + "px");
  return [...new Set(out)].slice(0, 25);
})()`;

const url = (q) => pathToFileURL(path.join(preview, "look.html")).href + "?" + new URLSearchParams({ ...q, bare: "1" });
const vurl = (q) => pathToFileURL(path.join(preview, "finalist.html")).href + "?" + new URLSearchParams({ ...q, bare: "1" });

if (R2 && arg("--png")) {
  const dir = arg("--png");
  fs.mkdirSync(dir, { recursive: true });
  const only = arg("--only") ? arg("--only").split(",") : null;
  await page.goto(vurl({}));
  const vars = await page.evaluate(() => window.OX.V.map((v) => ({ id: v.id, light: v.light, lightQ: v.lightQ || {} })));
  let bad = 0;
  for (const V of vars) {
    for (const h of [...HUBS, "light"]) {
      const nm = `${V.id}-${h}`;
      if (only && !only.some((o) => nm === o || V.id === o)) continue;
      const light = h === "light";
      const adv = process.argv.includes("--adv") ? { m: "adv" } : {};
      await page.goto(vurl(light ? { v: V.id, h: V.light, t: "light", ...V.lightQ, ...adv } : { v: V.id, h, ...adv }));
      await page.evaluate(() => document.fonts.ready);
      const issues = await page.evaluate(CHECK).catch((e) => ["error: " + e.message]);
      await page.screenshot({ path: path.join(dir, nm + ".png") });
      if (issues.length) bad++;
      console.log(nm + (issues.length ? "\n  " + issues.join("\n  ") : "  ok"));
    }
  }
  console.log(bad ? `${bad} screens with issues` : "all screens ok");
} else if (arg("--png")) {
  const dir = arg("--png");
  fs.mkdirSync(dir, { recursive: true });
  const only = arg("--only") ? arg("--only").split(",") : null;
  let bad = 0;
  for (let l = 1; l <= 10; l++) {
    for (const h of [...HUBS, "light"]) {
      const nm = `${l}-${h}`;
      if (only && !only.some((o) => nm === o || String(l) === o)) continue;
      const light = h === "light";
      await page.goto(url({ l, h: light ? "__light" : h, ...(light ? { t: "light" } : {}) }));
      if (light) { const lk = await page.evaluate(() => { const k = window.OX.LOOKS[Number(new URLSearchParams(location.search).get("l")) - 1]; return k && { h: k.light, q: k.lightQ || {} }; }); if (!lk) continue; await page.goto(url({ l, h: lk.h, t: "light", ...lk.q })); }
      await page.evaluate(() => document.fonts.ready);
      const issues = await page.evaluate(CHECK).catch((e) => ["error: " + e.message]);
      await page.screenshot({ path: path.join(dir, nm + ".png") });
      if (issues.length) bad++;
      console.log(nm + (issues.length ? "\n  " + issues.join("\n  ") : "  ok"));
    }
  }
  console.log(bad ? `${bad} screens with issues` : "all screens ok");
} else {
  // A small copy of the logo for the PDF (the 1254 px original is drawn at 16-40 px).
  await page.goto(pathToFileURL(path.join(preview, "look.html")).href + "?bare=1");
  const logo = await page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement("canvas"); c.width = c.height = 160; c.getContext("2d").drawImage(img, 0, 0, 160, 160);
    return c.toDataURL("image/png");
  }, pathToFileURL(path.resolve(here, "..", "..", "src", "assets", "omnex-logo.png")).href);
  const f = (n) => pathToFileURL(path.join(preview, n)).href;
  const css = (R2 ? R2_CSS : ["base.css", "looks-a.css", "looks-b.css"]).map((n) => `<link rel="stylesheet" href="${f(n)}">`).join("");
  const js = (R2 ? R2_JS : ["icons.js", "data.js", "parts.js", "hubs.js", "render.js", "looks-a.js", "looks-b.js"]).map((n) => `<script src="${f(n)}"></script>`).join("");
  const own = (n) => pathToFileURL(path.join(here, n)).href;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${R2 ? "Omnex Overhaul: The 3 Finalists, 3 Versions Each" : "Omnex Overhaul: 10 Whole-App Looks"}</title>${css}
    <link rel="stylesheet" href="${own("pdf.css")}">${R2 ? `<link rel="stylesheet" href="${own("pdf-r2.css")}">` : ""}</head><body>
    <script>window.OX_PDF = true; window.OX_ASSET_BASE = ${JSON.stringify(f("") )}; window.OX_LOGO = ${JSON.stringify(logo)};</script>${js}
    <script src="${own(R2 ? "pdf-doc-r2.js" : "pdf-doc.js")}"></script></body></html>`;
  const tmpHtml = path.join(TMP, R2 ? "pdf-r2.html" : "pdf.html");
  fs.writeFileSync(tmpHtml, html);
  await page.goto(pathToFileURL(tmpHtml).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const n = await page.evaluate(() => document.querySelectorAll(".pp").length);
  if (arg("--pages")) {
    const dir = arg("--pages");
    fs.mkdirSync(dir, { recursive: true });
    await page.setViewportSize({ width: 1500, height: 1040 });
    const first = Number(arg("--first") || 1), last = Number(arg("--last") || n);
    for (let i = first; i <= Math.min(last, n); i++) {
      const box = await page.evaluate((k) => { const r = document.querySelectorAll(".pp")[k - 1].getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY }; }, i);
      await page.screenshot({ path: path.join(dir, `p${String(i).padStart(3, "0")}.png`), clip: { x: box.x, y: box.y, width: 1500, height: 1040 }, fullPage: true });
    }
    console.log(`page PNGs ${first}-${Math.min(last, n)} -> ${dir}`);
  } else {
    await page.pdf({ path: out, width: "1500px", height: "1040px", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
    console.log(`PDF: ${out} (${n} pages, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
  }
}
await browser.close();
