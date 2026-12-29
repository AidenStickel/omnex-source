// Renders every redesign concept screen to PNG (1440 x 900) with headless Edge over CDP, reports overflow and
// cut-off text, and prints docs/Omnex_Redesign_5_Concepts.pdf from pdf.html.
// Usage: node docs/redesign-concepts/render.mjs [--only c1,c2-chat] [--no-pdf] [--pdf-only]
// --mc renders the menu (M1-M5) and Companion page (P1-P5) concepts from mc.html in Linear Pro and Notion
// Workspace, and prints docs/Omnex_Redesign_Menus_and_Companion.pdf from pdf-mc.html.
// Uses G: for Edge's profile and temp files (owner's rule).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(here, "shots");
fs.mkdirSync(shots, { recursive: true });
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9571;
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const SCREENS = ["home", "chat", "code", "voice", "companion", "settings", "map"];
// The screen each concept re-themes, and its alternative themes (the first theme in each concept is the dark default).
const THEMED = { 1: ["chat", ["paper", "midnight"]], 2: ["code", ["snow", "ink"]], 3: ["home", ["ember", "arcade"]], 4: ["home", ["paper", "sepia"]], 5: ["home", ["daylight", "amber"]] };
const ALL = [];
for (let c = 1; c <= 5; c++) {
  for (const s of SCREENS) ALL.push({ name: `c${c}-${s}`, q: `c=${c}&s=${s}` });
  for (const t of THEMED[c][1]) ALL.push({ name: `c${c}-${THEMED[c][0]}-${t}`, q: `c=${c}&s=${THEMED[c][0]}&t=${t}` });
}
const MC = process.argv.includes("--mc");
if (MC) {
  ALL.length = 0;
  for (const s of ["m1", "m2", "m3", "m4", "m5", "p1", "p2", "p3", "p4", "p5"])
    for (const [k, th] of [["2", "linear"], ["4", "notion"]]) ALL.push({ name: `${s}-${th}`, q: `s=${s}&k=${k}`, page: "mc.html" });
}
const only = arg("--only") ? arg("--only").split(",") : null;
const LIST = process.argv.includes("--pdf-only") ? [] : ALL.filter((x) => !only || only.some((o) => x.name === o || x.name.startsWith(o + "-")));
const env = { ...process.env, TEMP: "G:\\OmnexWork\\tmp", TMP: "G:\\OmnexWork\\tmp" };
const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, "--user-data-dir=G:\\OmnexWork\\tmp\\edge-redesign", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files", "--window-size=1440,900", "about:blank"], { env, stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets = null;
for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch { await sleep(200); } }
const pageT = targets.find((t) => t.type === "page");
const ws = new WebSocket(pageT.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0; const pending = new Map(); const waiters = [];
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) waiters.filter((w) => w.ev === m.method).forEach((w) => w.fn(m)); });
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const once = (ev) => new Promise((r) => { const w = { ev, fn: (m) => { waiters.splice(waiters.indexOf(w), 1); r(m); } }; waiters.push(w); });
await call("Page.enable");
await call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const go = async (url) => { const l = once("Page.loadEventFired"); await call("Page.navigate", { url }); await l; await call("Runtime.evaluate", { expression: "document.fonts.ready.then(() => 1)", awaitPromise: true }); await sleep(200); };

// Finds text that leaves the window or its scroll box, ellipsis cuts, and clipped boxes.
const CHECK = `(() => {
  const out = [];
  const name = (el) => (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase());
  const txt = (el) => (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 45);
  for (const el of document.querySelectorAll(".win *")) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    const leaf = el.children.length === 0 && el.textContent.trim();
    if (leaf && (r.right > 1441 || r.bottom > 901 || r.left < -1)) out.push("outside window: " + name(el) + " '" + txt(el) + "'");
    if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim()) out.push("cut: '" + txt(el) + "'");
    if ((cs.overflow === "hidden" || cs.overflowY === "hidden") && el.scrollHeight > el.clientHeight + 3 && el.clientHeight > 24 && !el.matches(".mt,.dlb-line,.rng,.cp-stage,.px-stage,.px-char-a,.px-av,.win,.app")) out.push("clipped-y " + (el.scrollHeight - el.clientHeight) + "px: " + name(el));
    if ((cs.overflow === "hidden" || cs.overflowX === "hidden") && el.scrollWidth > el.clientWidth + 3 && cs.textOverflow !== "ellipsis" && el.clientWidth > 24 && !el.matches(".mt,.dlb-line,.rng,.cp-stage,.px-stage,.px-char-a,.px-av")) out.push("clipped-x " + (el.scrollWidth - el.clientWidth) + "px: " + name(el));
  }
  return [...new Set(out)].slice(0, 30);
})()`;

for (const s of LIST) {
  await go(pathToFileURL(path.join(here, s.page ?? "screen.html")).href + "?" + s.q);
  const chk = await call("Runtime.evaluate", { expression: CHECK, returnByValue: true });
  const issues = chk.result?.result?.value ?? [chk.result?.exceptionDetails?.exception?.description];
  const shot = await call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1440, height: 900, scale: 1 } });
  fs.writeFileSync(path.join(shots, `${s.name}.png`), Buffer.from(shot.result.data, "base64"));
  console.log(`${s.name}.png` + (issues.length ? "\n  " + issues.join("\n  ") : "  ok"));
}

if (!process.argv.includes("--no-pdf") && fs.existsSync(path.join(here, MC ? "pdf-mc.html" : "pdf.html"))) {
  await call("Emulation.clearDeviceMetricsOverride");
  await go(pathToFileURL(path.join(here, MC ? "pdf-mc.html" : "pdf.html")).href);
  await sleep(800);
  const pdf = await call("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
  const out = path.resolve(here, "..", MC ? "Omnex_Redesign_Menus_and_Companion.pdf" : "Omnex_Redesign_5_Concepts.pdf");
  fs.writeFileSync(out, Buffer.from(pdf.result.data, "base64"));
  console.log("PDF:", out);
}
ws.close();
edge.kill();
process.exit(0);
