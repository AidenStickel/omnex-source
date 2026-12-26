// Renders the Companion page concepts to PNG with headless Edge over CDP, reports overflow and cut-off text,
// and prints docs/Omnex_Companion_Concepts.pdf from pdf.html.
//   desk        the companion on the desktop with a floating lesson window (desktop.html, 1440 x 900)
//   p1a ... p5b the 5 Companion page looks, 2 screens each (screen.html, 1440 x 900)
//   ch1 ... ch10 the 10 characters in 4 states (charsheet.html, 1440 x 460); lineup = all 10 (1440 x 620)
// Usage: node docs/companion-concepts/render.mjs [--only p1a,ch3] [--no-pdf]
// Uses G: for Edge's profile and temp files (owner's rule). Same tooling as docs/voice-page-concepts/render.mjs.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9564;
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const SCREENS = ["p1a", "p1b", "p2a", "p2b", "p3a", "p3b", "p4a", "p4b", "p5a", "p5b"];
const CHARS = Array.from({ length: 10 }, (_, i) => `ch${i + 1}`);
const ALL = ["desk", ...SCREENS, ...CHARS, "lineup"];
const ONLY = arg("--only") ? arg("--only").split(",") : ALL;
const spec = (s) => {
  if (s === "desk") return { file: "desktop.html", q: "", w: 1440, h: 900, area: ".dk" };
  if (s === "lineup") return { file: "charsheet.html", q: "?c=all", w: 1440, h: 620, area: ".lineup" };
  if (s.startsWith("ch")) return { file: "charsheet.html", q: "?c=" + s.slice(2), w: 1440, h: 460, area: ".sheet" };
  return { file: "screen.html", q: "?s=" + s, w: 1440, h: 900, area: ".x-page" };
};
fs.mkdirSync("G:\\OmnexWork\\tmp", { recursive: true });
const env = { ...process.env, TEMP: "G:\\OmnexWork\\tmp", TMP: "G:\\OmnexWork\\tmp" };
const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, "--user-data-dir=G:\\OmnexWork\\tmp\\edge-companion", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files", "--window-size=1440,900", "about:blank"], { env, stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets = null;
for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(250); } }
const pageT = targets.find((t) => t.type === "page");
const ws = new WebSocket(pageT.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0; const pending = new Map(); const waiters = []; const logs = [];
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) { if (m.method === "Runtime.consoleAPICalled" && m.params.type !== "log") logs.push(m.params.args.map((a) => a.value ?? a.description).join(" ")); if (m.method === "Runtime.exceptionThrown") logs.push("EXCEPTION " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)); waiters.filter((w) => w.ev === m.method).forEach((w) => w.fn(m)); } });
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const once = (ev) => new Promise((r) => { const w = { ev, fn: (m) => { waiters.splice(waiters.indexOf(w), 1); r(m); } }; waiters.push(w); });
await call("Page.enable");
await call("Runtime.enable");
const go = async (url) => { const l = once("Page.loadEventFired"); await call("Page.navigate", { url }); await l; await call("Runtime.evaluate", { expression: "document.fonts.ready.then(() => 1)", awaitPromise: true }); await sleep(150); };

const CHECK = (area) => `(() => {
  const out = [];
  const root = document.querySelector(${JSON.stringify(area)});
  if (!root) return ["no area ${area}"];
  const name = (el) => (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase());
  const pr = root.getBoundingClientRect();
  for (const el of root.querySelectorAll("*")) {
    if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
    if (el.closest(".ok-out")) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.right > pr.right + 1 || r.bottom > pr.bottom + 1) out.push("outside " + Math.round(r.right - pr.right) + "x" + Math.round(r.bottom - pr.bottom) + ": " + name(el) + " '" + (el.textContent || "").trim().slice(0, 40) + "'");
    const cs = getComputedStyle(el);
    if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim()) out.push("cut: '" + el.textContent.trim().slice(0, 50) + "'");
    if ((cs.overflow === "hidden" || cs.overflowY === "hidden") && el.scrollHeight > el.clientHeight + 2 && !el.classList.contains("x-meter") && el.clientHeight > 20) out.push("clipped-y " + (el.scrollHeight - el.clientHeight) + "px: " + name(el));
    if ((cs.overflow === "hidden" || cs.overflowX === "hidden") && el.scrollWidth > el.clientWidth + 2 && cs.textOverflow !== "ellipsis" && el.clientWidth > 20) out.push("clipped-x " + (el.scrollWidth - el.clientWidth) + "px: " + name(el));
  }
  return [...new Set(out)].slice(0, 25);
})()`;

for (const s of ONLY) {
  const sp = spec(s);
  logs.length = 0;
  await call("Emulation.setDeviceMetricsOverride", { width: sp.w, height: sp.h, deviceScaleFactor: 1, mobile: false });
  await go(pathToFileURL(path.join(here, sp.file)).href + sp.q);
  const chk = await call("Runtime.evaluate", { expression: CHECK(sp.area), returnByValue: true });
  const issues = [...(chk.result?.result?.value ?? [chk.result?.exceptionDetails?.exception?.description]), ...logs];
  const shot = await call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: sp.w, height: sp.h, scale: 1 } });
  fs.writeFileSync(path.join(here, `${s}.png`), Buffer.from(shot.result.data, "base64"));
  console.log(`${s}.png` + (issues.length ? "\n  " + issues.join("\n  ") : "  ok"));
}

if (!process.argv.includes("--no-pdf") && fs.existsSync(path.join(here, "pdf.html"))) {
  await call("Emulation.clearDeviceMetricsOverride");
  await go(pathToFileURL(path.join(here, "pdf.html")).href);
  await sleep(600);
  const pdf = await call("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
  const out = path.resolve(here, "..", "Omnex_Companion_Concepts.pdf");
  fs.writeFileSync(out, Buffer.from(pdf.result.data, "base64"));
  console.log("PDF:", out);
}
ws.close();
edge.kill();
process.exit(0);
