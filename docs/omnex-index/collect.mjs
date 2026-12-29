// The complete Omnex + Argus index: reads the code and returns every list the index prints (zero AI tokens).
// Deterministic: every list is sorted, so two runs on the same code give the same output.
// Used by generate.mjs (writes data/*.json) and by tests/ui/omnexIndex.test.mjs (the glossary check).
// TypeScript modules are imported with Node's built-in type stripping (Node 23+), so the lists come from the
// real code, not from regular expressions; settings.tsx (JSX) and the Rust sources are read as text.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const exists = (f) => fs.existsSync(path.join(ROOT, f));
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
export const slug = (s) => String(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "x";
const byStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sortBy = (list, ...keys) => list.sort((a, b) => { for (const k of keys) { const c = byStr(String(a[k] ?? ""), String(b[k] ?? "")); if (c) return c; } return 0; });

/** Only files in the repo (git's index): untracked local folders such as a cloned server under selfhost/ must not
 *  change the lists, so the check gives the same answer in every checkout. Null without git: everything counts. */
let tracked;
function isTracked(relPath) {
  if (tracked === undefined) {
    try { tracked = new Set(execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }).split("\0").filter(Boolean)); } catch { tracked = null; }
  }
  return !tracked || tracked.has(relPath.split(path.sep).join("/"));
}

function walk(dir, test, out = []) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  for (const e of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => byStr(a.name, b.name))) {
    const p = path.join(abs, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "target") walk(rel(p), test, out); }
    else if (test(e.name) && isTracked(rel(p))) out.push(rel(p));
  }
  return out;
}
/** Rust source without its test module (a `#[cfg(test)]` block at the end of most files). */
function rustNoTests(src) {
  const i = src.search(/#\[cfg\(test\)\]\s*(pub(\(crate\))?\s+)?mod\s/);
  return i >= 0 ? src.slice(0, i) : src;
}
const isTestFile = (f) => /(^|\/)tests?(_[a-z0-9]+)?(\.rs|\/)|_tests?\.rs$|\.test\.[mc]?[jt]s$/.test(f);

/** Doc comment (/// or /** *\/ or //) right above line index i. */
function docAbove(lines, i) {
  const out = [];
  for (let j = i - 1; j >= 0 && j >= i - 12; j--) {
    const t = lines[j].trim();
    if (/^#\[/.test(t)) continue;
    if (/^\/\/\/?!?/.test(t)) { out.unshift(t.replace(/^\/\/[\/!]?\s?/, "")); continue; }
    if (/^\*\/$/.test(t) || /^\/\*\*/.test(t) || /^\*/.test(t)) { out.unshift(t.replace(/^\/\*\*\s?|\*\/$|^\*\s?/g, "")); if (/^\/\*\*/.test(t)) break; continue; }
    break;
  }
  return out.join(" ").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------- voice phrases and actions
async function voice() {
  const files = walk("src/lib", (n) => n.endsWith(".ts")).filter((f) => /CatalogEntry\[\]|ActionDef\[\]/.test(read(f)));
  const mods = [];
  const errors = [];
  for (const f of files) {
    try { mods.push([f, await imp(f)]); } catch (e) { errors.push(`${f}: ${String(e.message).split("\n")[0]}`); }
  }
  // The install functions put each part's phrases and actions into the shared lists.
  for (const [, m] of mods) for (const [k, v] of Object.entries(m)) if (typeof v === "function" && /^install[A-Z]/.test(k) && v.length === 0) { try { v(); } catch { /* browser-only parts */ } }
  const { CATALOG } = await imp("src/lib/voice/catalog.ts");
  const { ACTIONS } = await imp("src/lib/voice/commands.ts");
  const home = new Map();
  for (const [f, m] of mods) for (const [k, v] of Object.entries(m)) if (Array.isArray(v) && v.length && v.every((e) => e && Array.isArray(e.phrases) && typeof e.describe === "string")) for (const e of v) if (!home.has(e) || home.get(e).endsWith("CATALOG")) home.set(e, `${f}#${k}`);
  const all = new Set([...CATALOG, ...home.keys()]);
  const seen = new Map();
  const phrases = [];
  for (const e of all) {
    let id = `voice:${slug(e.group)}:${slug(e.describe)}`;
    const n = (seen.get(id) || 0) + 1;
    seen.set(id, n);
    if (n > 1) id += `-${n}`;
    phrases.push({ id, group: e.group, describe: e.describe, example: e.example, phrases: [...e.phrases], source: (home.get(e) || "src/lib/voice/catalog.ts#CATALOG").split("#")[0] });
  }
  const actionsHome = new Map();
  for (const [f, m] of mods) for (const [k, v] of Object.entries(m)) if (Array.isArray(v) && v.length && v.every((a) => a && typeof a.id === "string" && Array.isArray(a.params))) for (const a of v) actionsHome.set(a.id, f);
  const actions = ACTIONS.map((a) => ({ id: `action:${a.id}`, action: a.id, group: a.group || "Other", describe: a.describe, risk: a.risk, pc: !!a.pc, params: (a.params || []).map((p) => `${p.name}${p.required ? "" : "?"}: ${p.type}${p.values ? ` (${p.values.join("|")})` : ""}`), examples: [...(a.examples || [])], source: actionsHome.get(a.id) || "src/lib/voice/commands.ts" }));
  return { phrases: sortBy(phrases, "group", "describe", "id"), actions: sortBy(actions, "group", "action"), errors };
}

// ---------------------------------------------------------------- settings
/** Fields of `interface Name { ... }` in a source file: type text and doc comment. */
function iface(src, name) {
  const m = src.match(new RegExp(`interface ${name}\\b[^{]*\\{`));
  if (!m) return {};
  let i = m.index + m[0].length, depth = 1, body = "";
  for (; i < src.length && depth; i++) { const c = src[i]; if (c === "{") depth++; if (c === "}") depth--; if (depth) body += c; }
  const out = {};
  const lines = body.split("\n");
  lines.forEach((l, j) => {
    const f = l.match(/^\s{2}(\w+)\??:\s*(.+?);?\s*(\/\/\s*(.*))?$/);
    if (f && !l.trim().startsWith("*") && !l.trim().startsWith("/")) out[f[1]] = { type: f[2].replace(/;$/, "").trim(), doc: (docAbove(lines, j) || f[4] || "").trim() };
  });
  return out;
}
const kindOf = (v) => (Array.isArray(v) ? "list" : v === null ? "null" : typeof v === "object" ? "object" : typeof v);
const show = (v) => (typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v));

const SETTING_SOURCES = [
  { area: "Companion", file: "src/lib/companion/settings.ts", defaults: "COMPANION_DEFAULTS", iface: "CompanionSettings", key: (m, k) => m.companionKey(k) },
  { area: "Companion chat", file: "src/lib/companion/chat/settings.ts", defaults: "CHAT_DEFAULTS", iface: "ChatSettings", key: (m, k) => m.chatKey(k) },
  { area: "Argus Talk", file: "src/lib/argus/talk/settings.ts", defaults: "TALK_DEFAULTS", iface: "TalkSettings", key: (m, k) => m.talkKey(k) },
  { area: "Argus Control", file: "src/lib/argus/control/settings.ts", defaults: "CONTROL_DEFAULTS", iface: "ControlSettings", key: (m, k) => `${m.CONTROL_KEY}.${k}`, note: "one JSON value" },
  { area: "Argus Guardian", file: "src/lib/argus/guardian/settings.ts", defaults: "GUARDIAN_DEFAULTS", iface: "GuardianCfg", key: (m, k) => m.guardianKey(k) },
  { area: "Argus Hands", file: "src/lib/argus/hands/settings.ts", defaults: "HANDS_DEFAULTS", iface: "HandsSettings", key: (m, k) => m.HANDS_KEYS[k] },
  { area: "Argus Mind", file: "src/lib/argus/mind/settings.ts", defaults: "MIND_DEFAULTS", iface: "MindSettings", key: (m, k) => m.MIND_KEYS[k] },
  { area: "Camera", file: "src/lib/camera/settings.ts", defaults: "DEFAULT_CAMERA", iface: "CameraSettings", key: (m, k) => m.cameraKey(k) },
  { area: "Camera extras", file: "src/lib/camera/plus.ts", defaults: "DEFAULT_PLUS", iface: "CameraPlus", key: (_m, k) => `camera.${k}` },
  { area: "Camera tracking", file: "src/lib/camera/track/trackSettings.ts", defaults: "DEFAULT_TRACK_SETTINGS", iface: "TrackSettings", key: (m, k) => m.trackKey(k) },
];

async function settings() {
  const out = [];
  const errors = [];
  // The app settings (settings.tsx is JSX, so its DEFAULTS and KEYS objects are read as text).
  const st = read("src/lib/settings.tsx");
  const block = (name) => { const m = st.match(new RegExp(`const ${name}[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};`)); return m ? m[1] : ""; };
  const kv = (b) => Object.fromEntries([...b.matchAll(/^\s+(\w+):\s*(.+?),\s*$/gm)].map((m) => [m[1], m[2]]));
  const defs = kv(block("DEFAULTS"));
  const keys = kv(block("KEYS"));
  const fields = iface(st, "Settings");
  for (const [f, raw] of Object.entries(defs)) {
    const key = (keys[f] || `"${f}"`).replace(/^"|"$/g, "");
    out.push({ id: `setting:${key}`, key, field: f, area: "App", type: fields[f]?.type || "", default: raw, doc: fields[f]?.doc || "", source: "src/lib/settings.tsx", device: key.startsWith("device.") });
  }
  for (const s of SETTING_SOURCES) {
    if (!exists(s.file)) { errors.push(`${s.file}: missing`); continue; }
    let m;
    try { m = await imp(s.file); } catch (e) { errors.push(`${s.file}: ${String(e.message).split("\n")[0]}`); continue; }
    const d = m[s.defaults];
    if (!d) { errors.push(`${s.file}: no ${s.defaults}`); continue; }
    const doc = iface(read(s.file), s.iface);
    for (const [k, v] of Object.entries(d)) {
      const flat = kindOf(v) === "object" ? Object.entries(v).map(([k2, v2]) => [`${k}.${k2}`, v2, k]) : [[k, v, k]];
      for (const [fk, fv, top] of flat) {
        let key;
        try { key = s.key(m, fk) || `${s.area}.${fk}`; } catch { key = `${s.area}.${fk}`; }
        out.push({ id: `setting:${key}`, key, field: fk, area: s.area, type: doc[top]?.type || kindOf(fv), default: show(fv), doc: doc[top]?.doc || "", source: s.file, device: key.startsWith("device."), note: s.note || "" });
      }
    }
  }
  // Tune everything: every tunable of the companion and its systems.
  try {
    const t = await imp("src/lib/companion/tune.ts");
    for (const d of t.TUNABLES) {
      const key = t.tuneStoreKey(d.key);
      const range = d.type === "slider" ? ` ${d.min}–${d.max}${d.unit ? " " + d.unit : ""}` : d.type === "choice" ? ` (${d.choices.join("|")})` : "";
      out.push({ id: `setting:${key}`, key, field: d.key, area: `Tune: ${d.group}`, type: `${d.type}${range}`, default: show(d.default), doc: `${d.label}. ${d.help}`, source: "src/lib/companion/tune.ts", device: false });
    }
  } catch (e) { errors.push(`src/lib/companion/tune.ts: ${String(e.message).split("\n")[0]}`); }
  // Every other stored key: string constants named *_KEY in the app, and *_SETTING / *_KEY constants in Rust.
  const have = new Set(out.map((s) => s.key));
  for (const f of walk("src", (n) => /\.tsx?$/.test(n))) {
    const lines = read(f).split("\n");
    lines.forEach((l, i) => {
      const m = l.match(/^(?:export )?const ([A-Z0-9_]*_KEY|[A-Z0-9_]*_SETTING)\s*(?::\s*string)?\s*=\s*"([a-zA-Z0-9_.:\-]+)"/);
      if (m && !have.has(m[2]) && !/^omnex:\/\//.test(m[2])) { have.add(m[2]); out.push({ id: `setting:${m[2]}`, key: m[2], field: m[1], area: "Other stored keys", type: "", default: "", doc: docAbove(lines, i) || (l.split("//")[1] || "").trim(), source: f, device: m[2].startsWith("device.") }); }
    });
  }
  for (const f of walk("src-tauri/src", (n) => n.endsWith(".rs")).filter((f) => !isTestFile(f))) {
    const lines = rustNoTests(read(f)).split("\n");
    lines.forEach((l, i) => {
      const m = l.match(/const ([A-Z0-9_]*(?:SETTING|_KEY)[A-Z0-9_]*):\s*&str\s*=\s*"([a-z][a-zA-Z0-9_.\-]+\.[a-zA-Z0-9_.\-]+)"/);
      if (m && !have.has(m[2])) { have.add(m[2]); out.push({ id: `setting:${m[2]}`, key: m[2], field: m[1], area: "Backend stored keys", type: "", default: "", doc: docAbove(lines, i), source: f, device: m[2].startsWith("device.") }); }
    });
  }
  return { settings: sortBy(out, "area", "key"), errors };
}

// ---------------------------------------------------------------- gestures
async function gestures() {
  const errors = [];
  try {
    const gl = await imp("src/lib/camera/gestureList.ts");
    const gc = await imp("src/lib/camera/gestureCfg.ts");
    const list = gl.catalog([]).map((g) => ({ id: `gesture:${g.id}`, gesture: g.id, label: g.label, kind: g.kind, kindLabel: gl.KIND_LABEL[g.kind] || g.kind, does: safe(() => gl.defaultText(g.id)), sensable: !!g.sensable }));
    const acts = gc.ACTIONS.map((a) => ({ id: `gesture-action:${a}`, action: a, label: gc.ACTION_LABEL[a] || a }));
    const ctx = gc.CTXS.map((c) => ({ id: `gesture-context:${c}`, context: c, words: gl.CTX_WORDS[c] || c }));
    return { gestures: sortBy(list, "kind", "gesture"), gestureActions: sortBy(acts, "action"), gestureContexts: sortBy(ctx, "context"), errors };
  } catch (e) {
    errors.push(`gestures: ${String(e.message).split("\n")[0]}`);
    return { gestures: [], gestureActions: [], gestureContexts: [], errors };
  }
}
function safe(fn) { try { return fn() ?? ""; } catch { return ""; } }

// ---------------------------------------------------------------- Tauri commands
function tauri() {
  const handlers = exists("src-tauri/src/handlers.rs") ? read("src-tauri/src/handlers.rs") : "";
  const reg = new Set([...handlers.replace(/\/\/[^\n]*/g, "").matchAll(/([a-z_][a-z0-9_]*(?:::[a-z_][a-z0-9_]*)+)/g)].map((m) => m[1]));
  // Some modules are registered through a short alias (`argus_guardian::guardian_close` for argus::guardian), so a
  // command also counts as registered when its name is the last part of a handler path under another prefix.
  const lastNames = new Set([...reg].map((r) => r.split("::").pop()));
  const out = [];
  for (const f of walk("src-tauri/src", (n) => n.endsWith(".rs"))) {
    const src = read(f);
    if (!src.includes("tauri::command")) continue;
    const lines = src.split("\n");
    const mod = f.replace(/^src-tauri\/src\//, "").replace(/\.rs$/, "").replace(/\/mod$/, "").replace(/\//g, "::");
    lines.forEach((l, i) => {
      if (!/#\[tauri::command/.test(l)) return;
      for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
        const m = lines[j].match(/fn\s+([a-z_][a-z0-9_]*)/);
        if (m) {
          const full = `${mod}::${m[1]}`;
          out.push({ id: `tauri:${full}`, name: m[1], module: mod, file: f, registered: reg.has(full) || lastNames.has(m[1]), doc: docAbove(lines, i), async: /async fn/.test(lines[j]) });
          break;
        }
      }
    });
  }
  return { tauri: sortBy(out, "module", "name") };
}

// ---------------------------------------------------------------- events
function events() {
  const found = new Map();
  const add = (name, f, doc) => {
    const e = found.get(name) || { name, files: new Set(), doc: "" };
    e.files.add(f);
    if (!e.doc && doc) e.doc = doc;
    found.set(name, e);
  };
  const files = [...walk("src", (n) => /\.tsx?$/.test(n)), ...walk("src-tauri/src", (n) => n.endsWith(".rs")).filter((f) => !isTestFile(f))];
  for (const f of files) {
    const src = f.endsWith(".rs") ? rustNoTests(read(f)) : read(f);
    const lines = src.split("\n");
    lines.forEach((l, i) => {
      for (const m of l.matchAll(/["'`](omnex:\/\/[a-z0-9][a-z0-9_.\-]*|omnex:[a-z0-9][a-z0-9_.\-]*)["'`]/g)) {
        const constDoc = /const [A-Z0-9_]+/.test(l) ? docAbove(lines, i) || (l.split("//")[1] || "").trim() : "";
        add(m[1], f, constDoc);
      }
      if (f.endsWith(".rs")) for (const m of l.matchAll(/\.emit(?:_to)?\((?:[^,()"]+,\s*)?"([a-z]+:[a-z0-9_\-]+)"/g)) if (!m[1].startsWith("omnex")) add(m[1], f, "");
    });
  }
  return { events: sortBy([...found.values()].map((e) => ({ id: `event:${e.name}`, name: e.name, kind: e.name.startsWith("omnex://") ? "Tauri event (between windows and the backend)" : e.name.startsWith("omnex:") ? "Window event (inside one window)" : "Other Tauri event (backend to window)", files: [...e.files].sort(), doc: e.doc })), "kind", "name") };
}

// ---------------------------------------------------------------- ports
// Ports Omnex documents but that have no address literal in the code (docs, scripts or plans).
const PLANNED_PORTS = [
  { port: 1440, source: "docs (second dev copy, planned)" },
  { port: 8096, source: "G:/OmnexWork/voicelab/VOICE-API.md (development copy of the voice API)" },
];
function ports() {
  const found = new Map();
  const add = (port, f, line) => {
    if (port < 1024 || port > 65535) return;
    const p = found.get(port) || { port, files: new Set(), sample: "" };
    p.files.add(f);
    if (!p.sample) p.sample = line.trim().slice(0, 140);
    found.set(port, p);
  };
  const files = [
    ...walk("src", (n) => /\.tsx?$/.test(n)).filter((f) => !isTestFile(f)),
    ...walk("src-tauri/src", (n) => /\.(rs|json)$/.test(n)).filter((f) => !isTestFile(f)),
    ...walk("selfhost", (n) => /\.(ps1|sh|md|yml|yaml)$/.test(n) && n !== "CONNECT.txt"),
    ...walk("mobile/lib", (n) => n.endsWith(".dart")),
    ...(exists("vite.config.ts") ? ["vite.config.ts"] : []),
  ];
  for (const f of files) {
    const src = f.endsWith(".rs") ? rustNoTests(read(f)) : read(f);
    for (const l of src.split("\n")) {
      if (/assert|Some\("http|\("\s+[-➜*]|Serving at|Running on|Foreign Address/.test(l)) continue;
      for (const m of l.matchAll(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})\b/g)) add(Number(m[1]), f, l);
      for (const m of l.matchAll(/\b(?:const|let|pub const|pub\(crate\) const)\s+[A-Z0-9_]*PORT[A-Z0-9_]*\s*(?::\s*u16)?\s*=\s*(\d{2,5})\b/g)) add(Number(m[1]), f, l);
      for (const m of l.matchAll(/--(?:https|port)=(\d{2,5})\b/g)) add(Number(m[1]), f, l);
      for (const m of l.matchAll(/\bport(?:\s*:\s*number)?\s*=\s*(\d{4,5})\b/g)) add(Number(m[1]), f, l);
      for (const m of l.matchAll(/\bport:\s*(\d{4,5})\b/g)) add(Number(m[1]), f, l);
    }
  }
  for (const p of PLANNED_PORTS) if (!found.has(p.port)) found.set(p.port, { port: p.port, files: new Set([p.source]), sample: "" });
  return { ports: [...found.values()].sort((a, b) => a.port - b.port).map((p) => ({ id: `port:${p.port}`, port: p.port, files: [...p.files].sort(), sample: p.sample })) };
}

// ---------------------------------------------------------------- data files and folders
function files() {
  const found = new Map();
  for (const f of walk("src-tauri/src", (n) => n.endsWith(".rs")).filter((f) => !isTestFile(f))) {
    const lines = rustNoTests(read(f)).split("\n");
    lines.forEach((l, i) => {
      if (!/data_dir\(|app_data_dir\(|app_local_data_dir\(|app_log_dir\(/.test(l)) return;
      const win = lines.slice(i, i + 4).join(" ");
      const m = win.match(/data_dir\([^)]*\)[^;]*?\.join\("([^"]+)"\)/) || win.match(/\.join\("([^"]+)"\)/);
      if (m && !/^[A-Z]/.test(m[1]) && !/[\\/]/.test(m[1])) {
        const e = found.get(m[1]) || { name: m[1], files: new Set(), doc: "" };
        e.files.add(f);
        if (!e.doc) e.doc = docAbove(lines, lines.slice(0, i + 1).findLastIndex((x) => /^\s*(pub(\(crate\))? )?(async )?fn /.test(x)) + 0) || "";
        found.set(m[1], e);
      }
    });
  }
  // The main database (storage.rs) and the voice3 store kinds.
  const always = [["omnex.db", "src-tauri/src/storage.rs"]];
  for (const [n, f] of always) if (!found.has(n)) found.set(n, { name: n, files: new Set([f]), doc: "" });
  const kinds = [];
  if (exists("src-tauri/src/voice3/mod.rs")) {
    const m = read("src-tauri/src/voice3/mod.rs").match(/pub const KINDS: &\[&str\] = &\[([^\]]+)\]/);
    if (m) for (const k of m[1].matchAll(/"([^"]+)"/g)) kinds.push({ id: `file:voice3/${k[1]}`, name: `voice3/${k[1]}`, files: ["src-tauri/src/voice3/mod.rs"], doc: "voice3 store kind" });
  }
  const list = [...found.values()].map((e) => ({ id: `file:${e.name}`, name: e.name, files: [...e.files].sort(), doc: e.doc }));
  return { files: sortBy([...list, ...kinds], "name") };
}

/** Browser storage keys the UI keeps (localStorage), prefix omnex. or omnex-. */
function storageKeys() {
  const found = new Map();
  for (const f of walk("src", (n) => /\.tsx?$/.test(n))) for (const m of read(f).matchAll(/["'`](omnex[.\-][a-z0-9][a-zA-Z0-9_.\-]*)["'`]/g)) {
    if (/\.(json|csv)$/.test(m[1])) continue;
    const e = found.get(m[1]) || new Set();
    e.add(f);
    found.set(m[1], e);
  }
  return { storage: [...found.entries()].map(([k, fs2]) => ({ id: `storage:${k}`, key: k, files: [...fs2].sort() })).sort((a, b) => byStr(a.key, b.key)) };
}

// ---------------------------------------------------------------- pages, models, roadmap, releases
async function pages() {
  const errors = [];
  try {
    const { HUBS, NEWS_HUB } = await imp("src/lib/hubs.ts");
    const out = [];
    const seen = new Set();
    for (const h of [...HUBS, ...(NEWS_HUB ? [NEWS_HUB] : [])]) {
      const tabs = h.tabs && h.tabs.length ? h.tabs : [{ id: h.id, label: h.label }];
      for (const t of tabs) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        out.push({ id: `page:${t.id}`, page: t.id, label: t.label, hub: h.label, advanced: !!(h.advanced || t.advanced) });
      }
    }
    let places = [];
    try {
      const { PLACES } = await imp("src/lib/places.ts");
      places = (PLACES || []).map((p) => ({ id: p.id, label: p.label, pages: (p.tabs || []).map((t) => t.id) }));
    } catch { /* optional */ }
    return { pages: sortBy(out, "hub", "page"), places, errors };
  } catch (e) {
    errors.push(`pages: ${String(e.message).split("\n")[0]}`);
    return { pages: [], places: [], errors };
  }
}

async function models() {
  try {
    const { OLLAMA_CATALOG } = await imp("src/lib/modelCatalog.ts");
    return { models: sortBy(OLLAMA_CATALOG.map((m) => ({ id: `model:${m.name}`, name: m.name, family: m.family || "", about: m.description || "", labels: [...(m.labels || [])], tags: (m.tags || []).map((t) => (t.gb == null ? t.tag : `${t.tag} (${t.gb} GB)`)) })), "name") };
  } catch { return { models: [] }; }
}

function roadmap() {
  const r = JSON.parse(read("docs/roadmap.json"));
  const releases = r.releases.map((x) => ({ id: `release:${x.id}`, release: x.id, name: x.name, status: x.status || "planned", goal: x.goal || "", features: (x.features || []).map(String) }));
  const where = new Map();
  for (const x of r.releases) for (const f of x.features || []) where.set(String(f), x.id);
  const feats = Object.entries(r.features).map(([k, v]) => ({ id: `feature:${k}`, feature: k, name: Array.isArray(v) ? v[0] : v.name || String(v), about: Array.isArray(v) ? v[1] || "" : v.about || "", release: where.get(k) || "" }));
  const num = (s) => (/^N?\d+$/.test(s) ? (s.startsWith("N") ? 100000 : 0) + Number(s.replace("N", "")) : 1e9);
  feats.sort((a, b) => num(a.feature) - num(b.feature) || byStr(a.feature, b.feature));
  return { roadmapReleases: releases, roadmapFeatures: feats };
}

function changelog() {
  const out = [];
  if (exists("CHANGELOG.md")) {
    const src = read("CHANGELOG.md");
    const parts = src.split(/\n(?=## )/);
    for (const p of parts) {
      const m = p.match(/^## (\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\):\s*(.+)/);
      if (!m) continue;
      const bullets = [...p.matchAll(/^[-*] (.+)$/gm)].map((b) => b[1].replace(/\*\*/g, "").trim());
      out.push({ id: `version:${m[1]}`, version: m[1], date: m[2], name: m[3].trim(), count: bullets.length, first: bullets.slice(0, 3) });
    }
  }
  let tags = [];
  try {
    tags = execFileSync("git", ["tag", "--list", "v*", "--format=%(refname:short) %(creatordate:short)"], { cwd: ROOT, encoding: "utf8" }).trim().split("\n").filter(Boolean).map((l) => { const [t, d] = l.split(" "); return { tag: t, date: d }; });
  } catch { /* no git */ }
  const tagOf = new Map(tags.map((t) => [t.tag.replace(/^v/, ""), t.date]));
  for (const v of out) v.tagDate = tagOf.get(v.version) || "";
  const ver = (s) => s.split(".").map((n) => n.padStart(4, "0")).join(".");
  out.sort((a, b) => byStr(ver(b.version), ver(a.version)));
  return { versions: out, tags: tags.sort((a, b) => byStr(ver(b.tag.replace(/^v/, "")), ver(a.tag.replace(/^v/, "")))) };
}

/** The cloned voice's id carries a person's name: the index shows a placeholder instead. */
function scrub(v) {
  if (typeof v === "string") return v.replace(/\bclone([:-])omnex-[a-z]+/g, "clone$1<owner-voice>");
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)]));
  return v;
}

/** Everything, in one object. `errors` lists sources that failed to load (the test fails on any). */
export async function collect() {
  const v = await voice();
  const s = await settings();
  const g = await gestures();
  const p = await pages();
  const data = {
    phrases: v.phrases, actions: v.actions,
    settings: s.settings,
    gestures: g.gestures, gestureActions: g.gestureActions, gestureContexts: g.gestureContexts,
    ...tauri(), ...events(), ...ports(), ...files(), ...storageKeys(),
    pages: p.pages, places: p.places,
    ...(await models()), ...roadmap(), ...changelog(),
  };
  data.errors = [...v.errors, ...s.errors, ...g.errors, ...p.errors].sort();
  return scrub(data);
}

/** The items the glossary must explain, as { id, alt } (alt: extra ids a "covers" pattern may match, such as the
 *  settings area or the action group). The check in tests/ui/omnexIndex.test.mjs uses this list. */
export function mustExplain(data) {
  const one = (x, alt = []) => ({ id: x.id, alt });
  return [
    ...data.phrases.map((x) => one(x)),
    ...data.actions.map((x) => one(x, [`action-group:${slug(x.group)}:${x.action}`])),
    ...data.settings.map((x) => one(x, [`setting-area:${slug(x.area)}:${x.key}`])),
    ...data.gestures.map((x) => one(x)), ...data.gestureActions.map((x) => one(x)), ...data.tauri.map((x) => one(x)),
    ...data.events.map((x) => one(x)), ...data.ports.map((x) => one(x)), ...data.files.map((x) => one(x)), ...data.pages.map((x) => one(x)),
  ];
}

/** Does a glossary "covers" pattern match an item id? A trailing * matches any rest. */
export function covers(pattern, id) {
  return pattern.endsWith("*") ? id.startsWith(pattern.slice(0, -1)) : pattern === id;
}
/** A pattern must name a kind and at least two more characters before the *, so "setting:*" is refused. */
export function patternOk(pattern) {
  const m = pattern.match(/^([a-z-]+):(.*)$/);
  if (!m) return false;
  return !pattern.endsWith("*") || m[2].slice(0, -1).replace(/[^a-z0-9]/gi, "").length >= 2;
}
