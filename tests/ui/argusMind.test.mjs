// Argus Mind (spec 2026-12-27-argus-jarvis.md, part 5): settings and defaults, memory recall windows and answers,
// local-first routing with the cloud for hard questions, research reports, game names, "build me …" names, fix plans
// (risk recomputed), and the self-improvement rules for each `argus.selfImprove` mode.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeMind, encodeMind, MIND_DEFAULTS, MIND_KEYS, modelLabel, applyMindFlags, mindFlags } from "../../src/lib/argus/mind/settings.ts";
import { parseRecall, recallAnswer, timeWindow } from "../../src/lib/argus/mind/recall.ts";
import { cleanQuestion, cloudNote, hardness, routeFor, HARD } from "../../src/lib/argus/mind/route.ts";
import { gameName, mergeSources, reportDoc, reportPrompt, researchQueries, spokenSummary, tipsQuery } from "../../src/lib/argus/mind/research.ts";
import { buildPrompt, freeName, parseFixPlan, planLine, projectName } from "../../src/lib/argus/mind/builder.ts";
import { afterTest, due, gist, noteMiss, parseState, pendingLine, skillName, skillTargets, CANT, EMPTY } from "../../src/lib/argus/mind/improve.ts";

// Saturday, Dec 26 2026, 3 pm local
const NOW = new Date(2026, 11, 26, 15, 0, 0).getTime();
const DAY = 86_400_000;
const midnight = new Date(2026, 11, 26).getTime();

test("defaults follow the owner's answers and the measured models", () => {
  const s = decodeMind({});
  assert.equal(s.selfImprove, "overnight", "answer 19 default");
  assert.equal(s.cloud, "hard", "answer 15: local first, cloud for hard ones");
  assert.equal(s.memory, true, "answer 9: remember everything");
  assert.equal(s.localModel, "ollama::qwen4:35b-a3b");
  assert.equal(s.quickModel, "ollama::qwen3:1.7b");
  assert.ok(!/qwen3\.5-4b/.test(JSON.stringify(MIND_DEFAULTS)), "LM Studio's thinking model stays off interactive paths");
  assert.equal(MIND_KEYS.selfImprove, "argus.selfImprove");
  const t = decodeMind({ "argus.selfImprove": "auto", "argus.mind.cloud": "never", "argus.mind.memory": "0", "argus.mind.localModel": "bad key", "argus.mind.remindMin": "999" });
  assert.deepEqual([t.selfImprove, t.cloud, t.memory, t.localModel, t.remindMin], ["auto", "never", false, MIND_DEFAULTS.localModel, 240]);
  assert.equal(decodeMind({ "argus.selfImprove": "nonsense" }).selfImprove, "overnight");
  assert.equal(encodeMind(true), "1");
  assert.deepEqual([modelLabel("claude-cli::sonnet"), modelLabel("codex-cli::default"), modelLabel("ollama::qwen4:35b-a3b")], ["Claude", "ChatGPT", "qwen4:35b-a3b"]);
  applyMindFlags({ ...s, icsUrl: "https://x/y.ics", live: false });
  assert.deepEqual(mindFlags, { live: false, calendar: true, memory: true });
});

test("time windows for recall", () => {
  assert.deepEqual(timeWindow("yesterday", NOW), { since: midnight - DAY, until: midnight, label: "yesterday" });
  assert.equal(timeWindow("last week", NOW).since, midnight - 7 * DAY);
  assert.equal(timeWindow("3 days ago", NOW).since, midnight - 3 * DAY);
  assert.equal(timeWindow("in the last 2 weeks", NOW).since, midnight - 14 * DAY);
  const mon = timeWindow("on monday", NOW);
  assert.equal(new Date(mon.since).getDay(), 1);
  assert.ok(mon.since < NOW && NOW - mon.since < 7 * DAY);
  assert.equal(timeWindow("this morning", NOW).since, midnight);
  assert.equal(timeWindow("about my gpu", NOW), null);
});

test("recall questions and answers", () => {
  const r = parseRecall("What did I say about the GPU last week?", NOW);
  assert.equal(r.query, "gpu");
  assert.equal(r.who, "you");
  assert.equal(r.window.label, "in the last week");
  assert.equal(parseRecall("what did you say about my backup yesterday", NOW).who, "argus");
  assert.equal(parseRecall("what did we talk about yesterday", NOW).query, "");
  const hits = [
    { id: 1, at: NOW - DAY, day: "", role: "you", source: "voice", text: "The GPU hits 85 degrees in games" },
    { id: 2, at: NOW - DAY + 1000, day: "", role: "argus", source: "voice", text: "I'll watch it" },
  ];
  const a = recallAnswer(r, hits, NOW);
  assert.match(a, /^yesterday at .+, you said: “The GPU hits 85 degrees in games”\.$/);
  assert.equal(recallAnswer(r, [], NOW), "I don't remember anything about gpu in the last week.");
  const many = Array.from({ length: 5 }, (_, i) => ({ ...hits[0], id: i, at: NOW - i * 1000 }));
  assert.match(recallAnswer({ ...r, who: "any" }, many, NOW), /And 2 more in the Memory card\.$/);
});

test("local first; hard questions go to the cloud and Argus says so", () => {
  const s = { cloud: "hard", localModel: "ollama::qwen4:35b-a3b", cloudModel: "claude-cli::sonnet" };
  assert.equal(routeFor(s, "what time is it in tokyo").where, "local");
  assert.ok(hardness("prove that there are infinitely many primes, step by step") >= HARD);
  assert.ok(hardness("write a python function to merge two sorted lists and explain the algorithm in detail") >= HARD);
  assert.ok(hardness("hi there") < HARD);
  const hard = routeFor(s, "Write a detailed step-by-step plan for migrating a SQL database and compare the trade-offs");
  assert.deepEqual([hard.where, hard.model], ["cloud", "claude-cli::sonnet"]);
  assert.equal(routeFor({ ...s, cloud: "never" }, "prove the theorem formally in detail").where, "local");
  assert.equal(routeFor({ ...s, cloud: "ask" }, "prove the theorem formally in detail").where, "ask");
  assert.equal(routeFor(s, "prove the theorem formally in detail", true).where, "local", "offline mode keeps it here");
  assert.equal(routeFor(s, "ask chatgpt for a dinner idea").model, "codex-cli::default");
  assert.equal(routeFor(s, "ask claude what a monad is").where, "cloud");
  assert.equal(routeFor(s, "prove the theorem formally in detail locally").where, "local");
  assert.equal(cloudNote("claude-cli::sonnet"), "I asked Claude for that.");
  assert.equal(cleanQuestion("ask claude what a monad is"), "what a monad is");
  assert.equal(cleanQuestion("ask chatgpt for a dinner idea"), "a dinner idea");
});

test("research: queries, sources, report and summary", () => {
  assert.deepEqual(researchQueries("solid state batteries", 2026), ["solid state batteries", "solid state batteries latest 2026", "solid state batteries explained guide"]);
  const a = { n: 1, title: "A", url: "https://a", snippet: "sa", text: "ta" };
  const b = { n: 1, title: "B", url: "https://b", snippet: "sb", text: "" };
  const m = mergeSources([[a], [a, b]]);
  assert.deepEqual(m.map((x) => [x.n, x.url]), [[1, "https://a"], [2, "https://b"]]);
  const p = reportPrompt("batteries", m);
  assert.ok(p.includes("[1] A\nhttps://a\nta") && p.includes("[2] B\nhttps://b\nsb"));
  const d = reportDoc("batteries", "They are safer [1]. More detail [2].", m, "qwen4:35b-a3b", NOW);
  assert.equal(d.title, "Research: Batteries");
  assert.ok(d.markdown.includes("## References\n\n[1] A. Available: https://a"));
  assert.equal(spokenSummary("## Summary\nThey are safer [1]. They cost more [2]. Third."), "They are safer. They cost more.");
});

test("game names from the window in front, and tips searches", () => {
  assert.equal(gameName("ELDEN RING™", "C:\\Games\\eldenring.exe"), "Elden Ring");
  assert.equal(gameName("", "C:\\x\\Cyberpunk2077.exe"), "Cyberpunk2077");
  assert.equal(gameName("Steam", "C:\\Steam\\steam.exe"), "", "launchers aren't games");
  assert.equal(gameName("Hades II - Early Access", "Hades2.exe"), "Hades II");
  assert.equal(tipsQuery("Elden Ring", "beat margit"), "Elden Ring beat margit guide");
  assert.equal(tipsQuery("Elden Ring", ""), "Elden Ring tips for beginners guide");
});

test("build me …: names, free folders, the first message", () => {
  assert.equal(projectName("a timer app"), "Timer App");
  assert.equal(projectName("me a website for my bakery!"), "Website For My Bakery");
  assert.equal(projectName("   "), "New Project");
  assert.equal(freeName("Timer App", ["timer app", "Timer App 2"]), "Timer App 3");
  assert.match(buildPrompt("a timer app"), /^Build a timer app in this empty folder\./);
});

test("fix plans: JSON only, at most 4 steps, risk recomputed", () => {
  const ans = 'Sure! {"summary":"The audio service keeps crashing.","steps":[{"describe":"Restart audio","command":"Restart-Service Audiosrv","risky":false},{"describe":"List errors","command":"Get-WinEvent -LogName System -MaxEvents 5","risky":false},{"describe":"bad","command":""}]} thanks';
  const p = parseFixPlan(ans);
  assert.equal(p.steps.length, 2);
  assert.equal(p.steps[0].risky, true, "Restart-Service changes the system even if the model said no");
  assert.equal(p.steps[1].risky, false);
  assert.match(planLine(p), /^The audio service keeps crashing\. I have 2 fix steps ready.+approve each one\.$/);
  assert.equal(parseFixPlan("no json here"), null);
});

test("self-improvement: misses, timing per mode, skills and approval", () => {
  let st = parseState("");
  assert.deepEqual(st, EMPTY);
  st = noteMiss(st, "Can you order a pizza please", NOW);
  st = noteMiss(st, "order pizza", NOW + 1);
  assert.equal(st.misses.length, 1);
  assert.equal(st.misses[0].n, 2);
  assert.equal(gist("Hey Argus, could you order the pizza for me"), "order pizza");
  assert.equal(noteMiss(st, "hi", NOW).misses.length, 1, "one-word requests aren't skills");
  const night = new Date(2026, 11, 27, 3, 0).getTime();
  const idle = { idleSecs: 900, gameMode: false };
  assert.equal(due("overnight", st, idle, night), true);
  assert.equal(due("auto", st, idle, night), true);
  assert.equal(due("asked", st, idle, night), false, "only when asked");
  assert.equal(due("asked", st, idle, NOW, true), true);
  assert.equal(due("overnight", st, idle, NOW), false, "daytime");
  assert.equal(due("overnight", st, { idleSecs: 900, gameMode: true }, night), false, "never in Game mode");
  assert.equal(due("overnight", { ...st, lastRun: night - 3_600_000 }, idle, night), false, "once a night");
  assert.deepEqual(skillTargets(st).map((m) => m.text), ["Can you order a pizza please"]);
  assert.equal(skillTargets(noteMiss(EMPTY, "rename my screenshots", NOW)).length, 0, "once isn't enough overnight");
  assert.equal(skillTargets(noteMiss(EMPTY, "rename my screenshots", NOW), true).length, 1, "but is when asked");
  assert.equal(skillName("Can you order a pizza please"), "argus-order-pizza");
  assert.equal(afterTest("overnight", "yes"), "wait", "big changes wait for approval");
  assert.equal(afterTest("auto", "yes"), "enable");
  assert.equal(afterTest("auto", "partly"), "wait");
  assert.equal(pendingLine([{ name: "argus-order-pizza", description: "", from: "", test: "yes", at: 0 }]), "1 new skill waits for your OK: order pizza.");
  assert.ok(CANT.test("Omnex doesn't know how to order_pizza.") && CANT.test("Sorry, I can't do that") && !CANT.test("Opened Chrome."));
});
