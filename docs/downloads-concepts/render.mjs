// Renders the 10 Downloads concept screens to PNG (1440 x 900) with headless Edge over CDP, reports overflow and
// cut-off text, and prints docs/Omnex_Downloads_5_Concepts.pdf from pdf.html.
// Usage: node docs/downloads-concepts/render.mjs [--only d1a,d2b] [--no-pdf]
// Uses G: for Edge's profile and temp files (owner's rule).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9563;
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const ALL = ["d1a", "d1b", "d2a", "d2b", "d3a", "d3b", "d4a", "d4b", "d5a", "d5b"];
const ONLY = arg("--only") ? arg("--only").split(",") : ALL;
const env = { ...process.env, TEMP: "G:\\OmnexWork\\tmp", TMP: "G:\\OmnexWork\\tmp" };
const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, "--user-data-dir=G:\\OmnexWork\\tmp\\edge-dl", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { env, stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets = null;
for (let i = 0; i < 50 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(200); } }
const pageT = targets.find((t) => t.type === "page");
const ws = new WebSocket(pageT.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0; const pending = new Map(); const waiters = [];
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) waiters.filter((w) => w.ev === m.method).forEach((w) => w.fn(m)); });
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const once = (ev) => new Promise((r) => { const w = { ev, fn: (m) => { waiters.splice(waiters.indexOf(w), 1); r(m); } }; waiters.push(w); });
await call("Page.enable");
await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const go = async (url) => { const l = once("Page.loadEventFired"); await call("Page.navigate", { url }); await l; await call("Runtime.evaluate", { expression: "document.fonts.ready.then(() => 1)", awaitPromise: true }); await sleep(150); };

const CHECK = `(() => {
  const out = [];
  const area = document.querySelector(".x-page");
  const name = (el) => (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase());
  const pr = area.getBoundingClientRect();
  for (const el of area.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.right > pr.right + 1 || r.bottom > pr.bottom + 1) { const cs = getComputedStyle(el); if (cs.position !== "absolute" || true) out.push("outside page " + Math.round(r.right - pr.right) + "x" + Math.round(r.bottom - pr.bottom) + ": " + name(el) + " '" + (el.textContent || "").trim().slice(0, 40) + "'"); }
    const cs = getComputedStyle(el);
    if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim()) out.push("cut: '" + el.textContent.trim().slice(0, 50) + "'");
    if ((cs.overflow === "hidden" || cs.overflowY === "hidden") && el.scrollHeight > el.clientHeight + 2 && !el.classList.contains("x-meter") && el.clientHeight > 20) out.push("clipped-y " + (el.scrollHeight - el.clientHeight) + "px: " + name(el));
    if ((cs.overflow === "hidden" || cs.overflowX === "hidden") && el.scrollWidth > el.clientWidth + 2 && cs.textOverflow !== "ellipsis" && el.clientWidth > 20) out.push("clipped-x " + (el.scrollWidth - el.clientWidth) + "px: " + name(el));
  }
  return [...new Set(out)].slice(0, 25);
})()`;

// The bar, pill, tray, toast and menu sit outside .x-page: check them for cut text and for leaving the window.
const CHECK_BAR = `(() => {
  const out = [];
  for (const area of document.querySelectorAll(".dl-bar, .dl-float, .b3-tray, .dl-toast, .dl-menu")) {
    for (const el of [area, ...area.querySelectorAll("*")]) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (r.right > 1441 || r.bottom > 901 || r.left < -1) out.push("outside window: " + el.className + " '" + (el.textContent || "").trim().slice(0, 40) + "'");
      const cs = getComputedStyle(el);
      if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim()) out.push("bar cut: '" + el.textContent.trim().slice(0, 50) + "'");
      if (el !== area && el.children.length === 0 && el.textContent.trim()) { const p = area.getBoundingClientRect(); if (r.right > p.right + 1 || r.left < p.left - 1) out.push("leaves " + area.className.split(" ")[0] + ": '" + el.textContent.trim().slice(0, 40) + "'"); }
    }
  }
  return [...new Set(out)].slice(0, 25);
})()`;

for (const s of ONLY) {
  await go(pathToFileURL(path.join(here, "screen.html")).href + "?s=" + s);
  const chk = await call("Runtime.evaluate", { expression: CHECK, returnByValue: true });
  const chk2 = await call("Runtime.evaluate", { expression: CHECK_BAR, returnByValue: true });
  const issues = [...(chk.result?.result?.value ?? [chk.result?.exceptionDetails?.exception?.description]), ...(chk2.result?.result?.value ?? [chk2.result?.exceptionDetails?.exception?.description])];
  const shot = await call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } });
  fs.writeFileSync(path.join(here, `${s}.png`), Buffer.from(shot.result.data, "base64"));
  console.log(`${s}.png` + (issues.length ? "\n  " + issues.join("\n  ") : "  ok"));
}

if (!process.argv.includes("--no-pdf") && fs.existsSync(path.join(here, "pdf.html"))) {
  await call("Emulation.clearDeviceMetricsOverride");
  await go(pathToFileURL(path.join(here, "pdf.html")).href);
  await sleep(500);
  const pdf = await call("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
  const out = path.resolve(here, "..", "Omnex_Downloads_5_Concepts.pdf");
  fs.writeFileSync(out, Buffer.from(pdf.result.data, "base64"));
  console.log("PDF:", out);
}
ws.close();
edge.kill();
process.exit(0);
