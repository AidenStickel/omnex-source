// The understanding test set's scorer (spec docs/superpowers/specs/2026-12-27-understanding.md). Deterministic and
// zero tokens by default: every phrase in tests/fixtures/understanding.json goes through the REAL path (resolve.ts,
// the conversation router classify.ts, and the order in intent/order.ts), first with the rules only, then with the
// "understand any wording" model step replaying the answers recorded on the owner's PC
// (tests/fixtures/understanding-recorded.json). Writes docs/understanding-score.json.
//
//   node scripts/understanding-score.mjs            rules only + recorded model answers (no model calls)
//   node scripts/understanding-score.mjs --live     also calls the local Ollama (127.0.0.1:11434) and records it
//        --smart (escalate to the smart model)  --tools (function calling)  --no-rewrite  --quick M  --hard M
//        (any of these flags: measured only, nothing recorded)
//   node scripts/understanding-score.mjs --area lights --show   only one area, print every phrase
//
// TypeScript modules are imported with Node's built-in type stripping (Node 23+), like docs/omnex-index/collect.mjs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
const { parseDuration } = await imp("src/lib/voice/everyday.ts");
/** Commands that only work something out: an exact answer does the same job. */
const WORKS_OUT = new Set(["calc", "convert", "tell_date", "tell_time"]);
export const FIXTURE = path.join(ROOT, "tests/fixtures/understanding.json");
export const RECORDED = path.join(ROOT, "tests/fixtures/understanding-recorded.json");
export const OUT = path.join(ROOT, "docs/understanding-score.json");
export const OLLAMA = "http://127.0.0.1:11434";

let envP = null;
/** Every command list loaded and the owner's PC state set: Argus is the companion, Control, Hands, Mind and the
 *  camera are on, and two protocols exist (gaming, movie night). Loaded once. */
export function loadEnv() {
  return (envP ??= (async () => {
    const R = await imp("src/lib/voice/v3/resolve.ts");
    const C = await imp("src/lib/voice/commands.ts");
    const K = await imp("src/lib/voice/catalog.ts");
    const { live } = await imp("src/lib/companion/live.ts");
    const { talkLive } = await imp("src/lib/argus/talk/talkCommands.ts");
    const { mindFlags } = await imp("src/lib/argus/mind/settings.ts");
    const { controlLive } = await imp("src/lib/argus/control/state.ts");
    Object.assign(live, { on: true, name: "argus" });
    talkLive.argus = true;
    mindFlags.live = true;
    controlLive.rgbOn = true;
    controlLive.protocols = [
      { id: "gaming", name: "Gaming", steps: [] },
      { id: "movie-night", name: "Movie night", steps: [] },
    ];
    (await imp("src/lib/voice/companionCommands.ts")).installCompanion({});
    (await imp("src/lib/voice/argusHandsCommands.ts")).installArgusHands();
    (await imp("src/lib/voice/argusControlCommands.ts")).installArgusControl();
    (await imp("src/lib/voice/argusMindCommands.ts")).installArgusMind();
    (await imp("src/lib/voice/cameraCommands.ts")).installCameraVoice();
    const L = await imp("src/lib/voice/v3/learning.ts");
    const { emptyStore } = await imp("src/lib/voice/learned.ts");
    const classify = await imp("src/lib/convo/classify.ts");
    const { chattable } = await imp("src/lib/voice/v3/hearGuard.ts");
    const { smallTalkOf } = await imp("src/lib/convo/smalltalk.ts");
    const order = await imp("src/lib/voice/intent/order.ts");
    const layer = await imp("src/lib/voice/intent/layer.ts");
    const exact = await imp("src/lib/convo/exact.ts");
    const plain = await imp("src/lib/voice/intent/plainer.ts");
    const brain = L.emptyBrain();
    const ctx = { brain, memory: {}, macros: [], learned: emptyStore() };
    const decide = (t) => R.resolve(t, ctx);
    const decided = (d) => ({ kind: d.kind, actions: d.kind === "run" ? d.steps.map((s) => (s.action === "companion" ? `companion:${String(s.args.op ?? "")}` : s.action)) : [], via: d.kind === "run" ? d.via : undefined });
    const routeCtx = { smallTalk: true, chat: true, persona: "argus", sinceReply: Number.POSITIVE_INFINITY, brain: true };
    const route = (t, d) => classify.routeOf(t, decided(d), routeCtx);
    const bare = (t) => classify.stripLeadName(t, "Argus");
    const names = controlLive.protocols.map((p) => p.name);
    const steps = {
      exact: (t, d) => exact.exactFirst(d) && exact.exactAnswer(t, { now: new Date(2026, 11, 28, 14, 5) }) !== null,
      plainer: (t, d) => plain.pickPlainer(t, d, decide, names)?.d ?? null,
    };
    return { steps, R, C, K, L, classify, chattable, smallTalk: (t) => !!smallTalkOf(t), order, layer, ctx, decide, route, bare };
  })());
}

/** Sim deps for one run; `intent` is the model step (null = rules only). */
export async function simDeps(intent) {
  const e = await loadEnv();
  const lists = e.layer.intentLists();
  return { decide: e.decide, route: e.route, bare: e.bare, chattable: e.chattable, smallTalk: e.smallTalk, request: (t) => lists.request(t), intent, brain: true, ...(e.noPlain ? {} : e.steps) };
}

const low = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** A free-text detail is right when the words match closely ("check the oven" vs "check oven"). */
function argOk(want, got) {
  const a = low(want);
  const b = low(got);
  if (a === b) return true;
  // "an hour" and "1 hour" are the same length.
  const len = parseDuration(a);
  if (len !== null && len === parseDuration(b)) return true;
  if (!a || !b) return false;
  const wa = a.split(" ").filter((w) => !["the", "a", "an", "my", "to"].includes(w));
  const wb = new Set(b.split(" "));
  return wa.length > 0 && wa.filter((w) => wb.has(w)).length / wa.length >= 0.75;
}

/** Does one step match one expectation ({ action, args })? Only the listed args are checked. */
export function stepOk(want, step) {
  if (!step || step.action !== want.action) return false;
  return Object.entries(want.args ?? {}).every(([k, v]) => argOk(v, step.args?.[k]));
}

/** Right or wrong for one phrase. `expect` is "chat", "small", "none", or { any: [{ action, args }] }. */
export function grade(expect, out) {
  if (expect === "none") return out.kind === "none";
  if (expect === "small") return out.kind === "small";
  if (expect === "chat") return out.kind === "exact" || out.kind === "chat" || out.kind === "small" || out.kind === "help";
  if (expect.alsoSmall && out.kind === "small") return true;
  if (expect.alsoChat && (out.kind === "chat" || out.kind === "small" || out.kind === "help")) return true;
  // "what can I say": self-help answers it (the help action's job).
  if (out.kind === "help") return (expect.any ?? [expect]).some((w) => w.action === "help");
  if (out.kind === "exact") return (expect.any ?? [expect]).some((w) => WORKS_OUT.has(w.action));
  if (out.kind !== "action") return false;
  return (expect.any ?? [expect]).some((w) => stepOk(w, out.steps[0]));
}

const label = (o) => (o.kind === "action" ? `${o.steps.map((s) => `${s.action}${Object.keys(s.args).length ? " " + JSON.stringify(s.args) : ""}`).join(" + ")} (${o.via})` : o.kind === "ask" ? `ask “${o.candidate}”` : o.kind === "small" ? `small:${o.intent}` : o.kind);

/** Scores every phrase with `intent` (null = rules only). Returns per-area and overall numbers plus each line. */
export async function score(cases, intent) {
  const deps = await simDeps(intent);
  const { simulate } = (await loadEnv()).order;
  const areas = {};
  const lines = [];
  for (const c of cases) {
    const t0 = performance.now();
    const out = await simulate(c.say, deps);
    const ms = performance.now() - t0;
    const ok = grade(c.expect, out);
    const a = (areas[c.area] ??= { n: 0, ok: 0 });
    a.n++;
    if (ok) a.ok++;
    lines.push({ say: c.say, area: c.area, ok, got: label(out), ms: Math.round(ms) });
  }
  const n = lines.length;
  const good = lines.filter((l) => l.ok).length;
  const pct = (x, y) => (y ? Math.round((1000 * x) / y) / 10 : 0);
  return { overall: pct(good, n), right: good, n, areas: Object.fromEntries(Object.entries(areas).sort().map(([k, v]) => [k, { ...v, pct: pct(v.ok, v.n) }])), lines };
}

/** The model step replaying recorded answers (zero tokens). An answer that was never recorded counts as no answer. */
export async function recordedModel(file = RECORDED) {
  const rec = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { answers: {} };
  const e = await loadEnv();
  const chat = async (req) => rec.answers[e.layer.requestKey(req)] ?? null;
  return { chat, models: rec.models ?? { quick: "qwen3:1.7b", hard: "qwen4:35b-a3b" }, rec };
}

/** The real local Ollama (non-streamed /api/chat), recording every answer under its request key. */
export async function liveModel(rec) {
  const e = await loadEnv();
  const chat = async (req) => {
    let t0 = performance.now();
    let j = null;
    // Another program may be loading a model in Ollama: a refused or failed call is retried (not scored as a miss).
    for (let i = 0; i < 4 && !j; i++) {
      try {
        t0 = performance.now();
        const r = await fetch(`${OLLAMA}/api/chat`, { method: "POST", body: JSON.stringify(e.layer.ollamaBody(req)), signal: AbortSignal.timeout(60000) });
        const v = await r.json();
        if (v.error) throw new Error(v.error);
        j = v;
      } catch (err) {
        if (i === 3) throw err;
        await new Promise((res) => setTimeout(res, 3000));
      }
    }
    const ans = { content: j.message?.content ?? "", tool_calls: j.message?.tool_calls ?? [], ms: Math.round(performance.now() - t0), evalMs: Math.round((j.eval_duration ?? 0) / 1e6), promptMs: Math.round((j.prompt_eval_duration ?? 0) / 1e6) };
    rec.answers[e.layer.requestKey(req)] = ans;
    return ans;
  };
  return { chat };
}

async function ollamaUp() {
  try {
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(3000) });
    return ((await r.json()).models ?? []).map((m) => m.name);
  } catch {
    return null;
  }
}

/** The intent step for the scorer: the real layer with an injected chat function, no cache between phrases. */
export async function scorerIntent(chat, models, timings, opts = {}) {
  const e = await loadEnv();
  return async (text, d, chatty = false) => {
    const t0 = performance.now();
    const a = await e.layer.understandAny(text, { chatty, chat, quick: models.quick, hard: opts.quickOnly ? "" : models.hard, cache: null, learn: null, decide: e.decide, timeoutMs: opts.timeoutMs ?? 60000, mode: opts.mode, noRewrite: opts.noRewrite }).catch(() => null);
    const t = { say: text, ms: Math.round(performance.now() - t0), via: a?.kind === "run" ? a.via : a?.kind ?? "no answer" };
    timings?.push(t);
    if (opts.progress) process.stderr.write(`  ${String(t.ms).padStart(6)} ms  ${t.via.padEnd(26)} ${text}\n`);
    return a;
  };
}

const ms = (list) => {
  const v = list.map((x) => x.ms).sort((a, b) => a - b);
  return v.length ? { median: v[Math.floor(v.length / 2)], p90: v[Math.floor(v.length * 0.9)], max: v[v.length - 1], calls: v.length } : null;
};

async function main() {
  const args = process.argv.slice(2);
  const live = args.includes("--live");
  const show = args.includes("--show");
  const area = args.includes("--area") ? args[args.indexOf("--area") + 1] : null;
  // The app's default: the quick model only ("Ask the smart model when unsure" is off; it took 10-30 s here).
  const opts = { quickOnly: !args.includes("--smart") && !args.includes("--hard"), progress: args.includes("--progress"), noRewrite: args.includes("--no-rewrite"), mode: args.includes("--tools") ? "tools" : "json" };
  const pickModel = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const qm = pickModel("--quick");
  const hm = pickModel("--hard");
  const tag = [qm && `quick ${qm}`, hm && `smart ${hm}`, !opts.quickOnly && "with the smart model", opts.noRewrite && "no rewrite", opts.mode === "tools" && "tools"].filter(Boolean).join(", ");
  const fx = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  const cases = fx.cases.filter((c) => !area || c.area === area);
  const baseline = await score(cases, null);
  const { chat: replay, models: recModels, rec } = await recordedModel();
  const models = { quick: qm ?? recModels.quick, hard: hm ?? recModels.hard };
  const t1 = [];
  const after = await score(cases, await scorerIntent(replay, models, t1, { quickOnly: opts.quickOnly }));
  const report = { generated: new Date().toISOString().slice(0, 10), note: "Scores: rules only (baseline) vs the model step replaying recorded answers (after) and the last live run. Latency is per model call during the recording run; Ollama may have been shared with other programs then (spec 2026-12-27-understanding.md has the uncontended numbers).", phrases: cases.length, models, baseline: strip(baseline), after: { ...strip(after), source: "recorded answers", latencyMs: latencyOf(rec, cases) } };
  let liveRes = null;
  if (live) {
    const have = await ollamaUp();
    if (!have) console.log("Ollama isn't answering on 127.0.0.1:11434: live score skipped.");
    else {
      const fresh = { models, answers: {} };
      const { chat } = await liveModel(fresh);
      const t2 = [];
      liveRes = await score(cases, await scorerIntent(chat, models, t2, opts));
      report.live = { ...strip(liveRes), source: `live Ollama${tag ? ` (${tag})` : ""}`, latencyMs: ms(t2), modelCalls: Object.keys(fresh.answers).length, perCall: latencyOf({ answers: fresh.answers }, cases) };
      if (!area && !tag) fs.writeFileSync(RECORDED, `${JSON.stringify({ note: "Model answers recorded by scripts/understanding-score.mjs --live on the owner's PC; replayed for the zero-token score.", recorded: report.generated, models, answers: fresh.answers }, null, 1)}\n`);
      if (!tag) report.after = { ...strip(await score(cases, await scorerIntent((await recordedModel()).chat, models, [], opts))), source: "recorded answers", latencyMs: latencyOf({ answers: fresh.answers }, cases) };
    }
  }
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  if (!live && prev.live) report.live = prev.live;
  if (!area && !tag) fs.writeFileSync(OUT, `${JSON.stringify(report, null, 1)}\n`);
  const row = (name, r) => console.log(`${name.padEnd(10)} ${String(r.overall).padStart(5)}%  ${Object.entries(r.areas).map(([k, v]) => `${k} ${v.pct}`).join(" | ")}`);
  row("rules", baseline);
  row("recorded", after);
  if (liveRes) row("live", liveRes);
  if (show) for (const [i, l] of (liveRes ?? after).lines.entries()) console.log(`${l.ok ? "ok " : "-- "}${l.area.padEnd(10)} ${l.say.padEnd(48)} → ${l.got}   [rules: ${baseline.lines[i].got}]`);
}

const strip = (r) => ({ overall: r.overall, right: r.right, n: r.n, areas: r.areas, misses: r.lines.filter((l) => !l.ok).map((l) => `${l.say} → ${l.got}`) });
/** Median and p90 model time over the recorded calls (what the live PC took). */
function latencyOf(rec, cases) {
  const v = Object.values(rec.answers ?? {}).map((a) => a.ms).filter((x) => typeof x === "number").sort((a, b) => a - b);
  return v.length ? { median: v[Math.floor(v.length / 2)], p90: v[Math.floor(v.length * 0.9)], max: v[v.length - 1], calls: v.length, phrases: cases.length } : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
