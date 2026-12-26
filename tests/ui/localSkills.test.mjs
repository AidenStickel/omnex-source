// Local AI skills: triggering (/skill-name, matches, the model's USE SKILL pick under the three modes), chains,
// voice phrases, pickers, weekly jobs, gentle offers and known-store suggestions. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterPick, bestMatch, chatSkills, decide, offerAllowed, parseSlash, parseVoiceSkill, percent, picked, rateText, score, sortAndFilter, splitChain, suggestKnown, testLabel, weeklyDue, WEEK } from "../../src/lib/localSkillsLogic.ts";

const SKILLS = [
  { name: "summarize-file", description: "Summarizes a file or pasted text in five short bullets.", tags: ["summary", "files"] },
  { name: "make-pdf", description: "Turns text, notes or a markdown file into a clean PDF document.", tags: ["pdf", "documents"] },
  { name: "write-report", description: "Writes a short structured report from notes or a topic.", tags: ["report", "writing"] },
  { name: "email-draft", description: "Drafts a clear, polite email from a few notes.", tags: ["email"] },
  { name: "risky-one", description: "Makes a pdf report summary", blocked: true },
];

test("/skill-name forces a skill in every mode, only for skills that exist", () => {
  assert.deepEqual(parseSlash("/make-pdf my notes", ["make-pdf"]), { name: "make-pdf", rest: "my notes" });
  assert.equal(parseSlash("/web cats", ["make-pdf"]), null, "other slash commands are left alone");
  for (const mode of ["auto", "ask", "full"]) {
    const d = decide(mode, "/email-draft tell Sam we moved", SKILLS);
    assert.deepEqual(d, { kind: "run", skill: "email-draft", task: "tell Sam we moved", announce: true, canStop: true, why: "asked" });
  }
  assert.equal(decide("auto", "/risky-one go", SKILLS).kind, "none", "blocked skills never run");
});

test("matching: auto + ask shows Stop, fully automatic doesn't, only-when-I-ask never picks", () => {
  const text = "please summarize this file into bullets";
  assert.deepEqual(decide("auto", text, SKILLS), { kind: "run", skill: "summarize-file", task: text, announce: true, canStop: true, why: "match" });
  assert.equal(decide("full", text, SKILLS).canStop, false);
  assert.deepEqual(decide("ask", text, SKILLS), { kind: "none" });
  assert.deepEqual(decide("auto", "what's the weather like", SKILLS), { kind: "none" });
});

test("scores weigh names, tags and descriptions; ties pick nothing", () => {
  assert.ok(score("make a pdf", SKILLS[1]) > score("make a pdf", SKILLS[0]));
  assert.equal(bestMatch("hello there", SKILLS), null);
  assert.equal(bestMatch("draft an email", SKILLS)?.name, "email-draft");
  const tie = [{ name: "alpha-notes", description: "" }, { name: "beta-notes", description: "" }];
  assert.equal(bestMatch("notes notes", tie, 1), null);
});

test("the model's USE SKILL pick follows the mode", () => {
  assert.equal(picked("USE SKILL: make-pdf"), "make-pdf");
  assert.equal(picked("`USE SKILL: make-pdf`\n"), "make-pdf");
  assert.equal(picked("Sure, USE SKILL: make-pdf"), null);
  assert.equal(picked("USE SKILL: Not valid!"), null);
  const names = SKILLS.map((s) => s.name);
  assert.deepEqual(afterPick("auto", "make-pdf", names), { run: true, canStop: true });
  assert.deepEqual(afterPick("full", "make-pdf", names), { run: true, canStop: false });
  assert.deepEqual(afterPick("ask", "make-pdf", names), { run: false, canStop: false });
  assert.deepEqual(afterPick("auto", "nope", names), { run: false, canStop: false });
});

test("chains: 'X then Y then Z' becomes a plan of different skills", () => {
  assert.deepEqual(splitChain("summarize the file then write a report then make a pdf", SKILLS), ["summarize-file", "write-report", "make-pdf"]);
  assert.deepEqual(splitChain("summarize file -> make pdf", SKILLS), ["summarize-file", "make-pdf"]);
  assert.equal(splitChain("make a pdf", SKILLS), null);
  assert.equal(splitChain("summarize the file then go for a walk", SKILLS), null);
});

test("voice: 'use the X skill on …'", () => {
  const names = SKILLS.map((s) => s.name);
  assert.deepEqual(parseVoiceSkill("Hey, use the make pdf skill on my notes.", names), { name: "make-pdf", task: "my notes" });
  assert.deepEqual(parseVoiceSkill("run the email-draft skill for Sam about Friday", names), { name: "email-draft", task: "Sam about Friday" });
  assert.equal(parseVoiceSkill("use the brag skill on my project", names), null);
  assert.equal(parseVoiceSkill("open the browser", names), null);
});

test("pickers: favorites first, search, and the chat's own pick", () => {
  const list = [{ name: "b", description: "x" }, { name: "a", description: "pdf maker", tags: ["docs"] }, { name: "c", description: "", favorite: true }];
  assert.deepEqual(sortAndFilter(list).map((s) => s.name), ["c", "a", "b"]);
  assert.deepEqual(sortAndFilter(list, "docs").map((s) => s.name), ["a"]);
  assert.deepEqual(chatSkills(SKILLS, undefined).map((s) => s.name), ["summarize-file", "make-pdf", "write-report", "email-draft"]);
  assert.deepEqual(chatSkills(SKILLS, "off"), []);
  assert.deepEqual(chatSkills(SKILLS, JSON.stringify(["make-pdf", "risky-one"])).map((s) => s.name), ["make-pdf"]);
  assert.equal(chatSkills(SKILLS, "{broken").length, 4);
});

test("weekly jobs, gentle offers and store suggestions", () => {
  const now = 10 * WEEK;
  assert.ok(weeklyDue(0, now) && weeklyDue(now - WEEK, now) && !weeklyDue(now - 1000, now));
  const h = 3600 * 1000;
  assert.ok(offerAllowed([], "make-pdf", now));
  assert.ok(!offerAllowed([{ at: now - h, skill: "x" }], "make-pdf", now), "2 hours apart");
  assert.ok(!offerAllowed([{ at: now - 3 * h, skill: "make-pdf", declined: true }], "make-pdf", now), "not again after a no today");
  assert.ok(!offerAllowed([1, 2, 3].map((i) => ({ at: now - i * 3 * h, skill: "x" })), "y", now), "a few a day at most");
  assert.deepEqual(suggestKnown("can you turn these slides into a presentation", []), { name: "pptx", url: "https://github.com/anthropics/skills/tree/main/skills/pptx" });
  assert.equal(suggestKnown("make a presentation", ["pptx"]), null);
  assert.equal(suggestKnown("hello", []), null);
});

test("labels", () => {
  assert.equal(testLabel("yes"), "Works with your model");
  assert.equal(testLabel(undefined), "Not tested");
  assert.equal(rateText(3, 4), "75% of 4 runs");
  assert.equal(rateText(0, 0), "No runs yet");
  assert.equal(percent(1, 3), 33);
  assert.equal(percent(5, 0), 0);
});
