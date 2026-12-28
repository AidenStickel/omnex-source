// Scenario runner over the Chrome DevTools Protocol, for the live check (port 9345) and Omnex Lab (port 9346).
// Deterministic: every step is a fixed CDP call and a fixed test, no AI. Uses Node's built-in fetch and WebSocket.
//
//   node cdp-check.mjs --port 9345 --scenario livecheck.json --out result.json [--seed settings.json] [--files dir]
//
// The scenario is { "name", "ignoreConsole": [regex...], "steps": [ { "type", ... } ] }. Step types (see STEP_TYPES):
//   waitPage      { timeoutSec, match }            a page target whose URL contains match, with #root drawn
//   settings      { values }                        settings_set for each key (plus --seed file values)
//   reload        { waitSec }                       reload the page and wait for #root again
//   eval          { name, expr, timeoutSec }        poll an expression in the page until it is truthy
//   invoke        { cmd, args, expect }             a Tauri command; expect "ok" | "object" | "array"
//   listeners     { event, min }                    window listeners for an event (getEventListeners)
//   navigate      { page, sub? }                    omnex:navigate, then the page must still be drawn with no new errors
//   voice         { text, expectNav?, timeoutSec }  omnex:voice-run as if said; voice_history_recent must show it
//   speakToFile   { text, out }                     render a line with the local voice to a file (never played)
//   screenshot    { name }                          PNG into --files
//   noConsoleErrors {}                             no console errors or exceptions since the last reload
// Any step may have "soft": true (a failure is recorded but does not fail the run) and "name".
// Writes { ok, scenario, startedAt, finishedAt, steps: [{ name, type, ok, soft, ms, detail }], consoleErrors } to --out
// and exits 0 when every hard step passed, 1 otherwise, 2 when it could not run at all.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STEP_TYPES = ["waitPage", "settings", "reload", "eval", "invoke", "listeners", "navigate", "voice", "speakToFile", "screenshot", "noConsoleErrors"];

/** Returns a list of problems with a scenario (empty = fine). */
export function validateScenario(s) {
  const errs = [];
  if (!s || typeof s !== "object") return ["scenario is not an object"];
  if (!Array.isArray(s.steps) || s.steps.length === 0) errs.push("steps must be a non-empty array");
  for (const [i, st] of (s.steps ?? []).entries()) {
    if (!STEP_TYPES.includes(st?.type)) errs.push(`step ${i}: unknown type ${st?.type}`);
    if (st?.type === "eval" && typeof st.expr !== "string") errs.push(`step ${i}: eval needs expr`);
    if (st?.type === "invoke" && typeof st.cmd !== "string") errs.push(`step ${i}: invoke needs cmd`);
    if (st?.type === "navigate" && typeof st.page !== "string") errs.push(`step ${i}: navigate needs page`);
    if (st?.type === "voice" && typeof st.text !== "string") errs.push(`step ${i}: voice needs text`);
    if (st?.type === "listeners" && typeof st.event !== "string") errs.push(`step ${i}: listeners needs event`);
  }
  for (const r of s.ignoreConsole ?? []) {
    try { new RegExp(r); } catch { errs.push(`bad ignoreConsole regex ${r}`); }
  }
  return errs;
}

/** Console lines that count as errors, minus the ignored ones. */
export function realErrors(list, ignore) {
  const res = (ignore ?? []).map((r) => new RegExp(r, "i"));
  return list.filter((e) => !res.some((r) => r.test(e)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) o[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "1";
  return o;
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = [];
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(typeof e.data === "string" ? e.data : Buffer.from(e.data).toString("utf8"));
      if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); }
      else if (m.method) for (const h of this.handlers) h(m);
    });
  }
  static async open(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
    return new Cdp(ws);
  }
  call(method, params = {}, timeoutMs = 60000) {
    return new Promise((res, rej) => {
      const i = ++this.id;
      const t = setTimeout(() => { this.pending.delete(i); rej(new Error(`${method} timed out`)); }, timeoutMs);
      this.pending.set(i, (m) => { clearTimeout(t); m.error ? rej(new Error(m.error.message)) : res(m.result); });
      this.ws.send(JSON.stringify({ id: i, method, params }));
    });
  }
  /** Evaluates an async body in the page and returns its value. */
  async run(body, timeoutMs = 60000, commandLine = false) {
    const r = await this.call("Runtime.evaluate", { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true, includeCommandLineAPI: commandLine, timeout: timeoutMs }, timeoutMs + 5000);
    if (r.exceptionDetails) throw new Error(String(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 600));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}

async function findPage(port, match, timeoutSec) {
  const until = Date.now() + timeoutSec * 1000;
  let last = "";
  while (Date.now() < until) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && t.url.includes(match) && t.webSocketDebuggerUrl);
      if (page) return page;
      last = list.map((t) => t.url).join(", ");
    } catch (e) {
      last = String(e?.message ?? e);
    }
    await sleep(1000);
  }
  throw new Error(`no page matching "${match}" on port ${port} after ${timeoutSec}s (${last})`);
}

const DRAWN = `const r = document.querySelector("#root"); return !!(r && r.children.length && document.readyState === "complete");`;

async function waitDrawn(cdp, timeoutSec) {
  const until = Date.now() + timeoutSec * 1000;
  while (Date.now() < until) {
    try { if (await cdp.run(DRAWN, 5000)) return true; } catch { /* page reloading */ }
    await sleep(500);
  }
  throw new Error(`#root not drawn after ${timeoutSec}s`);
}

const INVOKE = (cmd, a) => `return await window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(a ?? {})});`;

export async function runScenario(o) {
  const scenario = JSON.parse(fs.readFileSync(o.scenario, "utf8"));
  const problems = validateScenario(scenario);
  if (problems.length) throw new Error(problems.join("; "));
  const port = Number(o.port ?? 9345);
  const files = o.files ? path.resolve(o.files) : null;
  const seed = o.seed && fs.existsSync(o.seed) ? JSON.parse(fs.readFileSync(o.seed, "utf8")) : {};
  const out = { ok: true, scenario: scenario.name ?? path.basename(o.scenario), port, startedAt: new Date().toISOString(), steps: [], consoleErrors: [] };
  let errors = [];
  let cdp = null;
  const attach = async (page) => {
    cdp?.close();
    cdp = await Cdp.open(page.webSocketDebuggerUrl);
    cdp.handlers.push((m) => {
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 400));
      if (m.method === "Runtime.exceptionThrown") errors.push(String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text ?? "exception").slice(0, 400));
      if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ""}`.slice(0, 400));
    });
    await cdp.call("Runtime.enable");
    await cdp.call("Log.enable");
    await cdp.call("Page.enable");
  };
  for (const [i, st] of scenario.steps.entries()) {
    const name = st.name ?? `${st.type}${st.page ? ":" + st.page : st.cmd ? ":" + st.cmd : st.text ? ":" + st.text : ""}`;
    const t0 = Date.now();
    let ok = true;
    let detail = "";
    try {
      if (st.type !== "waitPage" && !cdp) throw new Error("no page yet (a waitPage step must come first)");
      switch (st.type) {
        case "waitPage": {
          const page = await findPage(port, st.match ?? "tauri.localhost", st.timeoutSec ?? 90);
          await attach(page);
          await waitDrawn(cdp, st.timeoutSec ?? 90);
          detail = page.url;
          break;
        }
        case "settings": {
          const values = { ...seed, ...(st.values ?? {}) };
          let set = 0;
          const failed = [];
          for (const [k, v] of Object.entries(values)) {
            try { await cdp.run(INVOKE("settings_set", { key: k, value: String(v) }), 10000); set++; } catch (e) { failed.push(`${k}: ${String(e.message).slice(0, 80)}`); }
          }
          detail = `${set} set` + (failed.length ? `, ${failed.length} refused (${failed.slice(0, 5).join("; ")})` : "");
          break;
        }
        case "reload": {
          errors = [];
          await cdp.call("Page.reload", { ignoreCache: true });
          await sleep(1000);
          await waitDrawn(cdp, st.waitSec ?? 60);
          detail = "reloaded";
          break;
        }
        case "eval": {
          const until = Date.now() + (st.timeoutSec ?? 10) * 1000;
          let v;
          do {
            try { v = await cdp.run(`return (${st.expr});`, 10000, true); } catch (e) { v = undefined; detail = String(e.message); }
            if (v) break;
            await sleep(500);
          } while (Date.now() < until);
          if (!v) throw new Error(`not true: ${st.expr}${detail ? " (" + detail + ")" : ""}`);
          detail = JSON.stringify(v).slice(0, 200);
          break;
        }
        case "invoke": {
          const v = await cdp.run(INVOKE(st.cmd, st.args), (st.timeoutSec ?? 30) * 1000);
          if (st.expect === "object" && (v === null || typeof v !== "object" || Array.isArray(v))) throw new Error(`expected an object, got ${JSON.stringify(v).slice(0, 120)}`);
          if (st.expect === "array" && !Array.isArray(v)) throw new Error(`expected an array, got ${JSON.stringify(v).slice(0, 120)}`);
          detail = Array.isArray(v) ? `${v.length} items` : v && typeof v === "object" ? `${Object.keys(v).length} keys` : JSON.stringify(v ?? null).slice(0, 120);
          break;
        }
        case "listeners": {
          const n = await cdp.run(`const l = getEventListeners(window)[${JSON.stringify(st.event)}]; return l ? l.length : 0;`, 10000, true);
          if (n < (st.min ?? 1)) throw new Error(`${n} listeners for ${st.event}`);
          detail = `${n} listeners`;
          break;
        }
        case "navigate": {
          const before = errors.length;
          await cdp.run(`window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: ${JSON.stringify(st.page)} }));${st.sub ? ` setTimeout(() => window.dispatchEvent(new CustomEvent("omnex:camera-tab", { detail: ${JSON.stringify(st.sub)} })), 300);` : ""} return true;`);
          await sleep((st.waitSec ?? 2) * 1000);
          const drawn = await cdp.run(`const r = document.querySelector("#root"); return r ? (r.innerText || "").trim().length : 0;`);
          if (!drawn) throw new Error("the window is empty after opening the page");
          const fresh = realErrors(errors.slice(before), scenario.ignoreConsole);
          if (fresh.length) throw new Error(`errors while opening: ${fresh.slice(0, 3).join(" | ")}`);
          detail = `${drawn} characters drawn`;
          break;
        }
        case "voice": {
          const since = Date.now() - 2000;
          await cdp.run(`window.__autoNav = []; if (!window.__autoNavOn) { window.__autoNavOn = true; window.addEventListener("omnex:navigate", (e) => (window.__autoNav = window.__autoNav || []).push(String(e.detail))); } window.dispatchEvent(new CustomEvent("omnex:voice-run", { detail: { text: ${JSON.stringify(st.text)} } })); return true;`);
          const until = Date.now() + (st.timeoutSec ?? 10) * 1000;
          let hit = null;
          let nav = [];
          while (Date.now() < until) {
            await sleep(700);
            const hist = await cdp.run(INVOKE("voice_history_recent", { days: 1 }), 10000).catch(() => []);
            hit = (hist ?? []).filter((h) => h.at >= since && String(h.heard).toLowerCase().includes(st.text.toLowerCase())).pop() ?? null;
            nav = await cdp.run(`return window.__autoNav || [];`);
            if (hit && (!st.expectNav || nav.includes(st.expectNav))) break;
          }
          if (!hit) throw new Error("the command never reached the voice history");
          if (hit.ok === false) throw new Error(`Omnex did not understand it (plan ${JSON.stringify(hit.plan)})`);
          if (st.expectNav && !nav.includes(st.expectNav)) throw new Error(`expected to open ${st.expectNav}, opened ${JSON.stringify(nav)}`);
          detail = `plan ${JSON.stringify(hit.plan).slice(0, 160)}`;
          break;
        }
        case "speakToFile": {
          const text = st.text ?? "This is a test line from Omnex Lab.";
          const v = await cdp.run(`
            const inv = window.__TAURI_INTERNALS__.invoke;
            const all = await inv("settings_get_all").catch(() => ({}));
            const url = (all["device.voice.serverUrl"] || "http://127.0.0.1:8095").trim();
            const tries = [];
            try { return { via: "server", data: await inv("voice_speak_server", { url, voice: ${JSON.stringify(st.voice ?? "argus")}, text: ${JSON.stringify(text)}, speed: 1, tone: null, checked: null }) }; } catch (e) { tries.push("server: " + String(e).slice(0, 120)); }
            try { return { via: "kokoro", data: await inv("voice_tts_local", { text: ${JSON.stringify(text)}, sid: 0, speed: 1, ahead: null }) }; } catch (e) { tries.push("kokoro: " + String(e).slice(0, 120)); }
            return { via: null, tries };`, 120000);
          if (!v?.via) throw new Error(`no local voice answered (${(v?.tries ?? []).join("; ")})`);
          if (!files) throw new Error("--files is needed to save the audio");
          fs.mkdirSync(files, { recursive: true });
          const target = path.join(files, st.out ?? "argus-test.wav");
          const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(v.data));
          if (m) fs.writeFileSync(target, m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3])));
          else if (fs.existsSync(String(v.data))) fs.copyFileSync(String(v.data), target);
          else throw new Error(`unexpected audio reply ${String(v.data).slice(0, 80)}`);
          detail = `${v.via} voice, ${fs.statSync(target).size} bytes -> ${target}`;
          break;
        }
        case "screenshot": {
          if (!files) throw new Error("--files is needed for screenshots");
          fs.mkdirSync(files, { recursive: true });
          const s = await cdp.call("Page.captureScreenshot", { format: "png" });
          const target = path.join(files, `${st.name ?? "shot-" + i}.png`);
          fs.writeFileSync(target, Buffer.from(s.data, "base64"));
          detail = target;
          break;
        }
        case "noConsoleErrors": {
          const real = realErrors(errors, scenario.ignoreConsole);
          if (real.length) throw new Error(`${real.length} console errors: ${real.slice(0, 5).join(" | ")}`);
          detail = `${errors.length} ignored`;
          break;
        }
      }
    } catch (e) {
      ok = false;
      detail = String(e?.message ?? e).slice(0, 600);
    }
    out.steps.push({ name, type: st.type, ok, soft: !!st.soft, ms: Date.now() - t0, detail });
    if (!ok && !st.soft) {
      out.ok = false;
      if (st.type === "waitPage" || st.stopOnFail) break;
    }
  }
  out.consoleErrors = errors.slice(0, 50);
  out.finishedAt = new Date().toISOString();
  cdp?.close();
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = args(process.argv.slice(2));
  runScenario(o).then(
    (r) => {
      if (o.out) { fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true }); fs.writeFileSync(o.out, JSON.stringify(r, null, 1), "utf8"); }
      console.log(JSON.stringify({ ok: r.ok, failed: r.steps.filter((s) => !s.ok && !s.soft).map((s) => s.name) }));
      process.exit(r.ok ? 0 : 1);
    },
    (e) => {
      const r = { ok: false, error: String(e?.message ?? e), steps: [] };
      if (o.out) { fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true }); fs.writeFileSync(o.out, JSON.stringify(r, null, 1), "utf8"); }
      console.log(JSON.stringify(r));
      process.exit(2);
    },
  );
}
