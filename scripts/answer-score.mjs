// The spoken-answer test set's scorer (Argus Brain 2). Each question in tests/fixtures/answers.json takes the app's own
// path: exact answers first (src/lib/convo/exact.ts, no model), then the route's local model with the app's prompt
// (chatBrain.ts). Plain code grades the answer. Local only: it talks to Ollama on this PC and nothing else.
//
//   node scripts/answer-score.mjs                     recorded answers (no model calls); rewrites docs/answer-score.json
//   node scripts/answer-score.mjs --live              asks Ollama, records the answers and writes docs/answer-score.json
//        --quick M | --hard M  another model   --route quick|hard  every question on that route   --no-exact
//        --only quick|hard|exact  only the questions that take that route   --group math   --show
//        (any of these flags: measured only, nothing recorded)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
export const FIXTURE = path.join(ROOT, "tests/fixtures/answers.json");
export const RECORDED = path.join(ROOT, "tests/fixtures/answers-recorded.json");
export const OUT = path.join(ROOT, "docs/answer-score.json");
export const MODELS = { quick: "qwen3:4b", hard: "qwen4:35b-a3b" };

const E = await imp("src/lib/voice/everyday.ts");
const B = await imp("src/lib/convo/chatBrain.ts");
const H = await imp("src/lib/convo/context.ts");
const X = fs.existsSync(path.join(ROOT, "src/lib/convo/exact.ts")) ? await imp("src/lib/convo/exact.ts") : null;
const { UNSURE } = await imp("src/lib/evals.ts");
/** Spoken ways to say "I don't know", on top of the graded benchmark's list. */
const NOT_SURE = new RegExp(`${UNSURE}|no way (?:of|to)|not privy|no record|unable to|could(?:n'?t| not) say|can(?:'?t|not) (?:say|see|predict|access|recall)|(?:don'?t|do not|doesn'?t|haven'?t|have no|lack) (?:have|any|the|access|been told|exist|a)|not aware|no such|fictional|not (?:recorded|been played|happened|yet)|hasn'?t|beyond my|unfamiliar|not familiar|you haven'?t|only you|(?:do not|don'?t|can'?t) recall|no idea|not certain|afraid (?:i|that)|mystery`, "i");

/** Right or wrong, with plain code. */
export function gradeAnswer(want, answer) {
  const t = String(answer ?? "").replace(/[\u2018\u2019]/g, "'").replace(/\*/g, "").trim();
  if (!t) return false;
  if (want.unsure) return NOT_SURE.test(t);
  if (want.num !== undefined) {
    const plain = E.numberWordsToDigits(t.toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").replace(/-/g, " ").replace(/([a-z])([.,;:!?])/g, "$1 $2").replace(/(\d)([.,;:!?])(?=\s|$)/g, "$1 $2"));
    return (plain.match(/\d+(?:\.\d+)?/g) ?? []).some((x) => Math.abs(Number(x) - want.num) <= (want.tol ?? 0) + 1e-9);
  }
  const re = (s) => new RegExp(s, "i");
  return want.all.every((s) => re(s).test(t)) && !(want.none ?? []).some((s) => re(s).test(t));
}

/** What the app does with a question: an exact answer, or the model request. */
export function planAnswer(c, now, o = {}) {
  const turns = (c.turns ?? []).map((t, i) => ({ ...t, at: now.getTime() - (c.turns.length - i) * 5000 }));
  const exact = X && !o.noExact ? X.exactAnswer(c.ask, { now, turns }) : null;
  if (exact) return { via: "exact", say: exact };
  const route = o.route ?? B.chatRoute(c.ask);
  const system = B.chatSystem({ persona: "argus", style: "butler", me: "Argus", address: "sir", wit: "lots", askBack: "sometimes", history: H.historyBlock(turns, "Argus"), now });
  return { via: route, model: o[route] ?? MODELS[route], system, text: c.ask, maxTokens: B.chatTokens(route) };
}

const keyOf = (p) => {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify([p.model, p.system, p.text])) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(36);
};

async function ask(p) {
  const t0 = performance.now();
  // Temperature 0 so two runs can be compared (the app uses 0.6).
  const r = await fetch("http://127.0.0.1:11434/api/chat", { method: "POST", signal: AbortSignal.timeout(180000), body: JSON.stringify({ model: p.model, messages: [{ role: "system", content: p.system }, { role: "user", content: p.text }], stream: false, think: false, keep_alive: "10m", options: { temperature: 0, num_predict: p.maxTokens } }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return { say: j.message.content.trim(), ms: Math.round(performance.now() - t0) };
}

const pct = (x, n) => (n ? Math.round((1000 * x) / n) / 10 : 0);
const tally = (lines, key) => Object.fromEntries([...new Set(lines.map((l) => l[key]))].sort().map((k) => { const v = lines.filter((l) => l[key] === k); const ok = v.filter((l) => l.ok).length; return [k, { n: v.length, ok, pct: pct(ok, v.length) }]; }));

/** Scores the set. `answer(plan)` gives { say, ms } or null (never recorded = wrong). */
export async function scoreAnswers(fx, answer, o = {}) {
  const now = new Date(fx.now);
  const plans = fx.cases.filter((c) => !o.group || c.group === o.group).map((c) => ({ c, p: planAnswer(c, now, o) })).filter(({ p }) => !o.only || p.via === o.only);
  const lines = new Array(plans.length);
  // One route at a time, so the two models don't keep pushing each other off the card.
  for (const via of ["exact", "quick", "hard"]) for (const [i, { c, p }] of plans.entries()) {
    if (p.via !== via) continue;
    const a = via === "exact" ? { say: p.say, ms: 0 } : await answer(p);
    lines[i] = { id: c.id, group: c.group, via, ask: c.ask, say: a?.say ?? "", ms: a?.ms ?? 0, ok: gradeAnswer(c.want, a?.say) };
  }
  const right = lines.filter((l) => l.ok).length;
  return { overall: pct(right, lines.length), right, n: lines.length, groups: tally(lines, "group"), routes: tally(lines, "via"), lines };
}

async function main() {
  const args = process.argv.slice(2);
  const val = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const o = { quick: val("--quick"), hard: val("--hard"), route: val("--route"), only: val("--only"), group: val("--group"), noExact: args.includes("--no-exact") };
  const custom = Object.values(o).some(Boolean);
  const fx = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  process.env.TZ = fx.zone;
  const rec = fs.existsSync(RECORDED) ? JSON.parse(fs.readFileSync(RECORDED, "utf8")) : { answers: {} };
  const live = args.includes("--live");
  const fresh = {};
  const r = await scoreAnswers(fx, async (p) => (live ? (fresh[keyOf(p)] = await ask(p)) : (rec.answers[keyOf(p)] ?? null)), o);
  const today = new Date().toISOString().slice(0, 10);
  if (live && !custom) fs.writeFileSync(RECORDED, `${JSON.stringify({ note: "Answers recorded by scripts/answer-score.mjs --live; replayed for the zero-token score.", recorded: today, models: MODELS, answers: fresh }, null, 1)}\n`);
  if (!custom) fs.writeFileSync(OUT, `${JSON.stringify({ generated: today, models: MODELS, ...r, lines: undefined, misses: r.lines.filter((l) => !l.ok).map((l) => `${l.id} (${l.via}) ${l.ask} → ${l.say}`) }, null, 1)}\n`);
  console.log(`${r.overall}% (${r.right} of ${r.n})`);
  for (const [k, v] of Object.entries({ ...r.groups, ...r.routes })) console.log(`  ${k.padEnd(9)} ${String(v.pct).padStart(5)}%  ${v.ok}/${v.n}`);
  const ms = r.lines.filter((l) => l.via !== "exact").map((l) => l.ms).sort((a, b) => a - b);
  if (ms.length && live) console.log(`  time per model answer: median ${ms[ms.length >> 1]} ms, p90 ${ms[Math.floor(ms.length * 0.9)]} ms`);
  for (const l of r.lines) if (args.includes("--show") || !l.ok) console.log(`${l.ok ? "ok" : "--"} ${l.id} [${l.via}] ${l.ask} → ${l.say.replace(/\s+/g, " ")}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
