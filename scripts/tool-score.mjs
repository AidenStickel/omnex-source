// Scores Argus's tool use (Argus Brain 2, phase 2) with the real local model and made-up tool results
// (tests/fixtures/tools.json, or --file). Nothing on the PC is read or changed. Local only: Ollama on 127.0.0.1.
//   node scripts/tool-score.mjs [--quick MODEL] [--show]      writes docs/tool-score.json (default model only)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (f) => import(pathToFileURL(path.join(ROOT, f)).href);
const { lookUp, judge, factsOf } = await imp("src/lib/argus/agent/loop.ts");
const { wantsTools } = await imp("src/lib/argus/agent/tools.ts");
const { readAsk } = await imp("src/lib/argus/agent/clauses.ts");
const { pickPlainer } = await imp("src/lib/voice/intent/plainer.ts");
const env = await (await imp("scripts/understanding-score.mjs")).loadEnv();
const resolve = (t) => { const d0 = env.decide(t); const d = pickPlainer(t, d0, env.decide, ["Gaming", "Movie night"])?.d ?? (d0.kind === "run" ? d0 : null); return d && !d.steps.some((s) => s.missing) ? d.steps : null; };
const { chatSystem } = await imp("src/lib/convo/chatBrain.ts");
const args = process.argv.slice(2);
const model = args.includes("--quick") ? args[args.indexOf("--quick") + 1] : "qwen3:4b";
const chat = async (system, text, format, max) => {
  const r = await fetch("http://127.0.0.1:11434/api/chat", { method: "POST", signal: AbortSignal.timeout(60000), body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: text }], stream: false, think: false, keep_alive: "10m", ...(format ? { format } : {}), options: { temperature: 0, num_predict: max, num_ctx: 4096 } }) });
  return (await r.json()).message?.content ?? "";
};
const file = args.includes("--file") ? path.resolve(args[args.indexOf("--file") + 1]) : path.join(ROOT, "tests/fixtures/tools.json");
const fx = JSON.parse(fs.readFileSync(file, "utf8"));
const now = new Date(2026, 11, 28, 14, 5);
const clock = "Monday, December 28, 2026, 2:05 PM";
const lines = [];
for (const c of fx.cases) {
  const t0 = performance.now();
  // The same steps as agent/run.ts, with the lookups and commands made up.
  const deps = { ask: (sys, t, f) => chat(sys, t, f, 90), now: () => Date.now(), clock, run: async (tool) => ({ result: c.results[tool] ?? "Nothing found.", ok: true }) };
  const a = wantsTools(c.ask) ? readAsk(c.ask, resolve) : { dos: [], cannot: [], condition: "", question: c.ask };
  const doing = a.dos.length > 0 || a.cannot.length > 0;
  const log = wantsTools(c.ask) && !(doing && a.waits) ? await lookUp(doing ? [a.condition, a.question].filter(Boolean).join(" and ") : c.ask, deps) : [];
  let did = false;
  let say;
  if (doing) {
    const v = a.waits || !a.dos.length ? "no" : a.condition ? await judge(a.condition, log, deps) : "yes";
    did = v !== "unclear" && (v === "yes") !== !!a.negate && !a.waits && a.dos.length > 0;
    say = [...log.map((s) => s.result), did ? `${a.dos.map((d) => d.say).join(", ")}: ${c.results.do ?? "Done."}` : "So I haven't done anything, not this time."].join(" ");
  }
  const loopMs = Math.round(performance.now() - t0);
  say ??= await chat(chatSystem({ persona: "argus", style: "butler", me: "Argus", address: "sir", wit: "lots", askBack: "sometimes", facts: factsOf(log), factsFrom: "tools", now }), c.ask, null, 120);
  const used = [...log.map((s) => s.tool), ...(did ? ["do"] : [])];
  const tools = c.need.every((t) => used.includes(t)) && !(c.never ?? []).some((t) => used.includes(t));
  const answer = new RegExp(c.answer, "i").test(say);
  lines.push({ id: c.id, ask: c.ask, ok: tools && answer, tools, answer, used: [...log.map((s) => `${s.tool}(${s.input})`), ...(did ? [`do(${a.dos.map((d) => d.say).join(", ")})`] : [])].join(" → "), say: say.replace(/\s+/g, " ").trim(), loopMs, ms: Math.round(performance.now() - t0) });
}
const n = lines.length;
const count = (k) => lines.filter((l) => l[k]).length;
const med = (k) => lines.map((l) => l[k]).sort((a, b) => a - b)[n >> 1];
const out = { generated: new Date().toISOString().slice(0, 10), model, cases: n, right: count("ok"), percent: Math.round((1000 * count("ok")) / n) / 10, rightTools: count("tools"), rightAnswer: count("answer"), medianLookMs: med("loopMs"), medianTotalMs: med("ms"), misses: lines.filter((l) => !l.ok).map((l) => `${l.ask} → ${l.used || "no tool"} → ${l.say}`) };
if (!args.includes("--quick") && !args.includes("--file")) fs.writeFileSync(path.join(ROOT, "docs/tool-score.json"), `${JSON.stringify(out, null, 1)}\n`);
console.log(`${out.percent}% right (${out.right} of ${n}); tools ${out.rightTools}, answers ${out.rightAnswer}; looking ${out.medianLookMs} ms, whole ${out.medianTotalMs} ms (median)`);
for (const l of lines) if (!l.ok || args.includes("--show")) console.log(`${l.ok ? "ok" : "--"} ${l.ask}\n     ${l.used || "no tool"}\n     ${l.say}`);
