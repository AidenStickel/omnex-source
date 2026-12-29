// Argus "Talk" (owner's answers 1, 2, 3, 4, 8, 18; 2026-12-27): settings, the one proactivity gate, personality,
// conversations (end phrases, barge-in level, whisper), voiceprints, briefings, weather words, reply speed routing,
// streamed sentences, HUD panels, monitors and the voice phrases. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeTalk, encodeTalk, parsePlace, parsePrint, talkKey, TALK_DEFAULTS } from "../../src/lib/argus/talk/settings.ts";
import { ANY_GAP_MS, gate, GateLog, GAP_MS } from "../../src/lib/argus/talk/gate.ts";
import { line, styleFor, systemPrompt } from "../../src/lib/argus/talk/personality.ts";
import { bargeLevel, convoFollowMs, isEndPhrase, utteranceStats, WhisperMeter, whisperText } from "../../src/lib/argus/talk/convo.ts";
import { cosine, enroll, ENROLL_MIN, verify } from "../../src/lib/argus/talk/voiceprint.ts";
import { briefingSources, composeBriefing, doneToday, eveningDue, gatherBriefing, markDone, morningDue, registerBriefingSource } from "../../src/lib/argus/talk/briefing.ts";
import { codeWords, parseWeather, weatherSay } from "../../src/lib/argus/talk/weather.ts";
import { isPlainQuestion, modelFor, pickRoute, QUICK_LADDER, Sentences, stripThink, voiceOk } from "../../src/lib/argus/talk/route.ts";
import { cleanPanel, HudStore, MAX_PANELS, panelSide, PANEL_W } from "../../src/lib/argus/talk/hud.ts";
import { attentionScreen, Follower, DWELL_MS, sameSpot, screenOf, visitPlan, yawScreen } from "../../src/lib/argus/talk/monitors.ts";
import { ARGUS_TALK, talkLive } from "../../src/lib/argus/talk/talkCommands.ts";
import { compilePhrase } from "../../src/lib/voice/catalog.ts";
import { normalize } from "../../src/lib/voice/text.ts";

const at = (h, m = 0) => new Date(2026, 11, 27, h, m).getTime();

test("settings: defaults match the owner's answers, bad values fall back", () => {
  const d = decodeTalk({});
  assert.equal(d.proactivity, "very", "JARVIS brain answer 6: often by default");
  assert.equal(d.personality, "adaptive");
  assert.equal(d.monitors, "stay");
  assert.ok(d.briefMorning && d.briefEvening && d.briefStatus && d.convo && d.ownerOnly && d.whisper && d.panels);
  assert.equal(d.quickModel, "qwen3:4b", "quick brain bench 2026-12-27: 10/10 logic at 66.7 tok/s");
  assert.equal(d.hardModel, "qwen4:35b-a3b");
  const s = decodeTalk({ [talkKey("proactivity")]: "loud", [talkKey("personality")]: "butler", [talkKey("convoSecs")]: "99", [talkKey("ownerMatch")]: "x", [talkKey("briefMorning")]: "0", [talkKey("quickModel")]: " " });
  assert.equal(s.proactivity, "very");
  assert.equal(s.personality, "butler");
  assert.equal(s.convoSecs, 30);
  assert.equal(s.ownerMatch, TALK_DEFAULTS.ownerMatch);
  assert.equal(s.briefMorning, false);
  assert.equal(s.quickModel, "qwen3:4b");
  assert.equal(encodeTalk(true), "1");
  assert.deepEqual(parsePlace('{"name":"Denver","lat":39.7,"lon":-104.9}'), { name: "Denver", lat: 39.7, lon: -104.9 });
  assert.equal(parsePlace('{"name":"X","lat":200,"lon":0}'), null);
  assert.equal(parsePrint("[1,2]"), null);
  assert.equal(parsePrint(JSON.stringify(Array(192).fill(0.1))).length, 192);
});

test("gate: matters lets important lines and briefings through, spaces ordinary ones, never small talk", () => {
  const c = { proactivity: "matters", now: at(10), quiet: false, fullscreen: false, away: false };
  assert.ok(gate({ source: "guardian", priority: "high" }, c).speak);
  assert.ok(gate({ source: "briefing", priority: "normal", kind: "briefing" }, c).allow);
  assert.equal(gate({ source: "tips", priority: "low" }, c).allow, false);
  const last = { tips: c.now - 60000 };
  assert.equal(gate({ source: "tips", priority: "normal" }, c, last).allow, false, "ordinary line too soon");
  assert.ok(gate({ source: "tips", priority: "normal" }, c, { tips: c.now - GAP_MS.matters - 1 }).allow);
  assert.equal(gate({ source: "x", priority: "normal" }, c, { "*": c.now - ANY_GAP_MS + 100 }).allow, false, "two lines in a row");
});

test("gate: only-when-asked, very proactive, games, away, quiet and critical", () => {
  const c = { proactivity: "asked", now: at(10), quiet: false, fullscreen: false, away: false };
  assert.equal(gate({ source: "guardian", priority: "high" }, c).allow, false);
  assert.ok(gate({ source: "guardian", priority: "critical" }, c).speak, "critical always speaks");
  const v = { ...c, proactivity: "very" };
  assert.ok(gate({ source: "tips", priority: "low" }, v).allow);
  assert.equal(gate({ source: "tips", priority: "low" }, v, { tips: v.now - 60000 }).allow, false);
  const g = gate({ source: "guardian", priority: "high" }, { ...v, fullscreen: true });
  assert.ok(g.allow && g.show && !g.speak, "a game shows high lines without speaking");
  assert.equal(gate({ source: "tips", priority: "normal" }, { ...v, fullscreen: true }).allow, false);
  const away = gate({ source: "guardian", priority: "high" }, { ...v, away: true });
  assert.ok(!away.allow && away.hold, "held for when you're back");
  const q = gate({ source: "briefing", priority: "high" }, { ...v, quiet: true });
  assert.ok(q.allow && q.show && !q.speak);
  const log = new GateLog();
  log.note({ source: "a", priority: "normal" }, 1000);
  assert.equal(log.last["*"], 1000);
  log.hold("Disk is almost full.", { source: "guardian", priority: "high" }, 5);
  assert.deepEqual(log.takeHeld(), ["Disk is almost full."]);
  assert.deepEqual(log.takeHeld(), []);
});

test("personality: adaptive is formal at work, relaxed in games, the butler otherwise; prompts and lines follow", () => {
  assert.equal(styleFor("adaptive", "coding"), "professional");
  assert.equal(styleFor("adaptive", "office"), "professional");
  assert.equal(styleFor("adaptive", "game"), "casual");
  assert.equal(styleFor("adaptive", "video"), "casual");
  assert.equal(styleFor("adaptive", "browsing"), "butler");
  assert.equal(styleFor("adaptive", "", "focus"), "professional");
  assert.equal(styleFor("butler", "game"), "butler");
  assert.equal(styleFor("professional", "game"), "professional");
  assert.match(systemPrompt("butler"), /butler/);
  assert.match(systemPrompt("professional", { whisper: true }), /one short sentence/);
  assert.doesNotMatch(systemPrompt("casual"), /Jarvis|Stark|Marvel/i);
  assert.equal(line("morning", "professional", { name: "Sam" }), "Good morning, Sam. Here is your briefing.");
  assert.equal(line("placeSaved", "casual", { place: "Denver" }), "Got it, Denver!");
  assert.notEqual(line("ack", "butler", {}, 0), line("ack", "butler", {}, 0.99));
});

test("conversation: follow-up window, end phrases, barge-in level", () => {
  assert.equal(convoFollowMs(null, true, 8), 8000);
  assert.equal(convoFollowMs(120000, true, 8), 120000, "a chat's longer window stays");
  assert.equal(convoFollowMs(null, false, 8), null);
  for (const t of ["That's all.", "thanks, that's it", "Argus, that will be all", "okay that's all for now", "goodbye", "we're done"]) assert.ok(isEndPhrase(t), t);
  for (const t of ["that's all the files?", "what's all this", "is that it"]) assert.equal(isEndPhrase(t), false, t);
  assert.equal(bargeLevel(0.02, 1), 0, "its own echo alone doesn't count");
  assert.ok(bargeLevel(0.2, 1) > 0.05, "the owner talking over it does");
  assert.ok(Math.abs(bargeLevel(0.1, 0) - 0.04) < 1e-9, "nothing playing: 40% as before");
});

function tone(freq, sec, amp, rate = 16000) {
  const x = new Float32Array(Math.round(sec * rate));
  for (let i = 0; i < x.length; i++) x[i] = amp * (Math.sin((2 * Math.PI * freq * i) / rate) + 0.5 * Math.sin((4 * Math.PI * freq * i) / rate));
  return x;
}
function noise(sec, amp, rate = 16000) {
  let s = 7;
  const x = new Float32Array(Math.round(sec * rate));
  for (let i = 0; i < x.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    x[i] = amp * ((s / 0x7fffffff) * 2 - 1);
  }
  return x;
}

test("whisper: voiced speech has pitch, a whisper doesn't; quieter than usual + no pitch = whisper", () => {
  const voiced = utteranceStats(tone(140, 1.2, 0.2), 16000);
  const whisper = utteranceStats(noise(1.2, 0.03), 16000);
  assert.ok(voiced.voiced > 0.7, `voiced ${voiced.voiced}`);
  assert.ok(whisper.voiced < 0.42, `whisper ${whisper.voiced}`);
  const m = new WhisperMeter();
  for (let i = 0; i < 3; i++) assert.equal(m.isWhisper(voiced), false);
  assert.ok(m.usual() > 0.1);
  assert.equal(m.isWhisper(whisper), true);
  assert.equal(m.isWhisper(utteranceStats(noise(1.2, 0.3), 16000)), false, "loud noise is not a whisper");
  assert.equal(utteranceStats(tone(140, 1.2, 0.2, 48000), 48000).frames > 5, true, "48 kHz is folded down");
  assert.equal(whisperText("It is 72 degrees. Clear skies all day. Enjoy."), "It is 72 degrees.");
  assert.ok(whisperText("x ".repeat(200)).length <= 141);
});

test("voiceprint: enroll needs agreeing readings; verify lets short or unknown through", () => {
  const base = Array.from({ length: 192 }, (_, i) => Math.sin(i));
  const near = (k) => base.map((x, i) => x + 0.05 * Math.cos(i * k));
  assert.equal(enroll([near(1), near(2)]).print, null);
  const r = enroll([near(1), near(2), near(3)]);
  assert.ok(r.print && r.print.length === 192, r.why);
  assert.ok(cosine(r.print, base) > 0.99);
  const other = Array.from({ length: 192 }, (_, i) => Math.cos(i * 3.7));
  assert.equal(enroll([near(1), near(2), other]).print, null, "a different voice in the readings");
  assert.equal(verify(r.print, near(9), 2, 0.5), "owner");
  assert.equal(verify(r.print, other, 2, 0.5), "other");
  assert.equal(verify(r.print, other, 0.5, 0.5), "unknown", "too short to tell");
  assert.equal(verify(null, other, 2, 0.5), "unknown");
  assert.equal(ENROLL_MIN, 3);
});

test("briefings: sources plug in, slow ones are skipped, compose, due once a day", async () => {
  registerBriefingSource("t-weather", () => ({ say: "It's 41 degrees.", lines: ["41°F, cloudy"] }), { order: 1 });
  registerBriefingSource("t-slow", () => new Promise((r) => setTimeout(() => r({ say: "late", lines: [] }), 200)), { order: 2 });
  registerBriefingSource("t-fail", () => { throw new Error("x"); }, { order: 3 });
  registerBriefingSource("t-night", () => ({ say: "Two jobs ran.", lines: ["2 jobs"] }), { order: 4, kinds: ["evening"] });
  assert.ok(briefingSources("morning").includes("t-weather"));
  assert.equal(briefingSources("morning").includes("t-night"), false);
  const items = (await gatherBriefing("morning", at(8), 50)).filter((i) => i.name.startsWith("t-"));
  assert.deepEqual(items.map((i) => i.name), ["t-weather"]);
  const b = composeBriefing("morning", "Good morning.", items, "Nothing to report.");
  assert.equal(b.say, "Good morning. It's 41 degrees.");
  assert.deepEqual(b.lines, ["41°F, cloudy"]);
  assert.equal(composeBriefing("status", "Status.", [], "Nothing to report.").say, "Status. Nothing to report.");
  assert.equal(morningDue(true, at(4, 59), "", true), false);
  assert.equal(morningDue(true, at(7), "", true), true);
  assert.equal(morningDue(true, at(7), "", false), false, "only when the owner is there");
  const done = markDone("", at(7), "m");
  assert.equal(morningDue(true, at(9), done, true), false);
  assert.equal(morningDue(true, at(9) + 86400000, done, true), true, "again tomorrow");
  assert.equal(eveningDue(true, at(19, 59), done, true), false);
  assert.equal(eveningDue(true, at(20, 30), done, true), true);
  assert.deepEqual(doneToday(markDone(done, at(21), "e"), at(22)), { m: true, e: true });
  assert.equal(morningDue(false, at(7), "", true), false);
});

test("weather: open-meteo answer to words", () => {
  const w = parseWeather({ current: { temperature_2m: 40.6, weather_code: 2 }, daily: { temperature_2m_max: [50.2], temperature_2m_min: [30], precipitation_probability_max: [60] } }, "F");
  assert.equal(codeWords(0), "clear");
  assert.equal(codeWords(95), "thunderstorms");
  const s = weatherSay(w, "Denver");
  assert.equal(s.say, "In Denver it's 41 degrees and partly cloudy, with a high of 50. 60 percent chance of rain.");
  assert.equal(s.line, "41°F, partly cloudy · 50° / 30° · rain 60%");
  assert.equal(parseWeather({}, "F"), null);
});

test("routing: plain questions only; quick vs hard; never a thinking model; models present", () => {
  assert.ok(isPlainQuestion("what time is it in Tokyo"));
  assert.ok(isPlainQuestion("Argus, why is the sky blue?"));
  assert.equal(isPlainQuestion("open spotify"), false);
  assert.equal(isPlainQuestion("@claude what is this"), false);
  assert.equal(isPlainQuestion("remind me at 5 to stretch"), false);
  assert.equal(pickRoute("who wrote hamlet"), "quick");
  assert.equal(pickRoute("explain how a heat pump works"), "hard");
  assert.equal(pickRoute("what is a word ".repeat(5)), "hard");
  assert.equal(voiceOk("qwen3.5-4b"), false);
  assert.equal(voiceOk("qwen3:1.7b"), true);
  const have = ["qwen3:1.7b", "qwen4:35b-a3b", "llama3:latest"];
  assert.equal(modelFor("quick", have, "qwen3:1.7b", "qwen4:35b-a3b"), "qwen3:1.7b");
  assert.equal(modelFor("hard", have, "qwen3:1.7b", "qwen4:35b-a3b"), "qwen4:35b-a3b");
  assert.equal(modelFor("hard", ["qwen3:1.7b"], "qwen3:1.7b", "qwen4:35b-a3b"), "qwen3:1.7b", "falls back to the other");
  assert.equal(modelFor("quick", ["llama3"], "llama3", "x"), "llama3");
  assert.equal(modelFor("quick", [], "qwen3:1.7b", "qwen4:35b-a3b"), null);
});

test("quick ladder: a quick model that isn't pulled yet falls back to the next quick one, never first to the slow hard one", () => {
  assert.deepEqual(QUICK_LADDER, ["qwen3:4b", "qwen3.5:4b", "qwen3:1.7b"]);
  const today = ["qwen3:1.7b", "qwen4:35b-a3b"];
  assert.equal(modelFor("quick", today, "qwen3:4b", "qwen4:35b-a3b"), "qwen3:1.7b", "the new default before qwen3:4b is pulled");
  assert.equal(modelFor("quick", [...today, "qwen3:4b"], "qwen3:4b", "qwen4:35b-a3b"), "qwen3:4b");
  assert.equal(modelFor("quick", ["qwen3.5:4b", "qwen3:1.7b"], "qwen3:4b", "x"), "qwen3.5:4b", "best measured quick model first");
  assert.equal(modelFor("quick", ["qwen4:35b-a3b"], "qwen3:4b", "qwen4:35b-a3b"), "qwen4:35b-a3b", "the hard model only when no quick one is there");
  assert.equal(modelFor("hard", ["qwen3:4b:latest"], "qwen3:1.7b", "qwen4:35b-a3b"), "qwen3:4b", "hard falls back to the quick ladder");
  assert.equal(modelFor("quick", ["qwen3:1.7b", "mine:7b"], "mine:7b", "x"), "mine:7b", "the owner's own pick wins when it's there");
});

test("streamed sentences: the first is spoken as soon as it's written; think blocks never are", () => {
  const s = new Sentences();
  assert.deepEqual(s.push("<think>hmm. ok.</think>It is"), []);
  assert.deepEqual(s.push(" 72 degrees. Clear"), ["It is 72 degrees."]);
  assert.deepEqual(s.push(" skies all day! And"), ["Clear skies all day!"]);
  assert.deepEqual(s.end(), ["And"]);
  const long = new Sentences();
  const out = long.push("Well, the short version is that the bridge was finished in 1937, after four years of work, and it");
  assert.equal(out.length, 1, "a long first sentence breaks at a comma");
  assert.equal(stripThink("<think>abc"), "");
});

test("HUD panels: cleaned, updated by id, at most nine (6 show + more), fade, side with room", () => {
  assert.equal(cleanPanel({ id: "", title: "x" }), null);
  assert.equal(cleanPanel({ id: "a" }), null);
  const p = cleanPanel({ id: "t", title: "Timer", lines: ["  5:00  ", "", "x".repeat(200)], ttlMs: 10 });
  assert.equal(p.ttlMs, 1500);
  assert.deepEqual(p.lines.length, 2);
  assert.ok(p.lines[1].length <= 90);
  assert.equal(cleanPanel({ id: "k", title: "Keep", ttlMs: 0 }).ttlMs, 0);
  const h = new HudStore();
  h.show(p, 0);
  h.show({ ...p, lines: ["4:59"] }, 1000);
  assert.equal(h.list.length, 1);
  assert.equal(h.list[0].at, 0);
  for (const id of ["a", "b", "c", "d", "e", "f", "g", "h", "i"]) h.show({ id, title: id, lines: [], ttlMs: 5000 }, 2000);
  assert.equal(h.list.length, MAX_PANELS);
  assert.equal(h.list[0].id, "i");
  assert.equal(HudStore.alpha(h.list[0], 2000), 1);
  assert.ok(HudStore.alpha(h.list[0], 6800) < 0.5);
  assert.equal(h.prune(7001), true);
  assert.equal(h.list.length, 0);
  assert.equal(panelSide(500, { left: 0, right: 1920 }, 400), "right");
  assert.equal(panelSide(1700, { left: 0, right: 1920 }, 400), "left");
  assert.ok(PANEL_W > 150);
});

test("monitors: head turn to a monitor, attention, dwell, same spot, home visits", () => {
  const scr = [{ left: 0, top: 0, right: 1920, bottom: 1080 }, { left: -1920, top: 0, right: 0, bottom: 1080 }, { left: 1920, top: 0, right: 3840, bottom: 1080 }, { left: 3840, top: 0, right: 5760, bottom: 1080 }];
  assert.equal(screenOf(scr, { x: 2000, y: 10 }), 2);
  assert.equal(yawScreen(scr, 0.02, 0), 0, "straight ahead");
  assert.equal(yawScreen(scr, 0.12, 0), 2, "turned right: the next monitor right");
  assert.equal(yawScreen(scr, 0.3, 0), 3);
  assert.equal(yawScreen(scr, -0.12, 0), 1, "turned left");
  assert.equal(yawScreen(scr, 0.9, 0), 3, "clamped");
  assert.equal(yawScreen(scr, null, 0), -1);
  assert.equal(attentionScreen({ look: -1, active: 2 }), 2);
  assert.equal(attentionScreen({ look: 1, active: 2 }), 1);
  const f = new Follower();
  assert.equal(f.step(0, 0, 2), -1);
  assert.equal(f.step(DWELL_MS - 1, 0, 2), -1);
  assert.equal(f.step(DWELL_MS + 1, 0, 2), 2);
  assert.equal(f.step(DWELL_MS + 2, 0, 1), -1, "a glance elsewhere starts over");
  const p = sameSpot(scr[0], scr[2], { x: 1700, y: 900 }, 400);
  assert.deepEqual(p, { x: 3620, y: 864 });
  assert.deepEqual(visitPlan(0, 2, 1000, 5000), { go: 2, backAt: 8000 });
  assert.equal(visitPlan(0, 0, 1000, 5000), null);
});

test("voice phrases: each example matches its entry, only while Argus is out", () => {
  talkLive.argus = true;
  // "Stop the song" is Argus's only while his welcome song is on.
  talkLive.song = true;
  for (const e of ARGUS_TALK) {
    const ok = e.phrases.some((p) => compilePhrase(p).test(normalize(e.example)));
    assert.ok(ok, `example matches: ${e.example}`);
    const m = e.phrases.map((p) => normalize(e.example).match(compilePhrase(p))).find(Boolean);
    const step = e.to(Object.fromEntries(Object.entries(m.groups ?? {}).filter(([, v]) => v !== undefined)));
    assert.ok(step && step.action === "companion" && String(step.args.op).startsWith("atalk"), e.example);
  }
  const end = ARGUS_TALK.find((e) => e.example === "thats all");
  talkLive.convo = false;
  assert.equal(end.to({}), null, "with conversations off, “that's all” keeps its old meaning");
  talkLive.convo = true;
  talkLive.song = false;
  talkLive.argus = false;
  assert.equal(ARGUS_TALK[0].to({}), null, "CRT Bot: falls through");
  talkLive.argus = true;
  const place = ARGUS_TALK.find((e) => e.example.startsWith("my city"));
  assert.equal(place.to({ place: "a b c d e f" }), null);
  talkLive.argus = false;
});

test("briefing items: time and PC lines", async () => {
  const { timeItem, pcItem } = await import("../../src/lib/argus/talk/briefing.ts");
  assert.match(timeItem(at(7, 5)).say, /^It's 7:05 AM on Sunday, December 27\.$/);
  const ok = pcItem({ cpu: 12.4, memUsedGb: 20.1, memTotalGb: 64, gpu: "12% busy", disks: [{ name: "C:", freeGb: 200, totalGb: 1000 }], tempC: 55 });
  assert.equal(ok.say, "Your PC is healthy.");
  assert.equal(ok.lines[0], "CPU 12% · RAM 20.1/64 GB · GPU 12% busy · 55°C");
  const bad = pcItem({ cpu: 90, memUsedGb: 60, memTotalGb: 64, gpu: null, disks: [{ name: "C:", freeGb: 5, totalGb: 1000 }], tempC: 91 });
  assert.equal(bad.say, "Your PC needs a look: it's running hot at 91 degrees, memory is 94 percent full, low space on C:.");
});

test("HUD panels for finished commands: PC stats, timers, answers; failures show nothing", async () => {
  const { panelForStep } = await import("../../src/lib/argus/talk/hud.ts");
  const pc = panelForStep("pc_status", "The processor is at 12 percent, memory 20.1 of 64 gigabytes, disks have room.");
  assert.deepEqual(pc.lines, ["The processor is at 12 percent", "Memory 20.1 of 64 gigabytes", "Disks have room"]);
  assert.equal(pc.title, "PC status");
  assert.equal(panelForStep("timer", "Timer set for 5 minutes.").id, "timer");
  assert.equal(panelForStep("open_app", "Opened Notes."), null);
  assert.equal(panelForStep("web_search", "I couldn't open the browser."), null);
});
