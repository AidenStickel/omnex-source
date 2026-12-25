// N196 Skills manager 2: the plain helpers behind the skill page, updates and "Test this skill". Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { activeText, changeLines, changeSummary, costText, localText, shortCommit, skillTestText, warningSummary } from "../../src/lib/skillsSafety.ts";

test("an update shows the exact text that changed", () => {
  const r = changeLines({ path: "SKILL.md", status: "changed", old: "a\nb\nc\n", new: "a\nB\nc\n", binary: false, tooBig: false, editedHere: false });
  assert.ok("lines" in r);
  const changed = r.lines.filter((l) => "t" in l && l.t !== " ");
  assert.deepEqual(changed, [{ t: "-", s: "b" }, { t: "+", s: "B" }]);
  const added = changeLines({ path: "new.md", status: "added", old: null, new: "hello", binary: false, tooBig: false, editedHere: false });
  assert.deepEqual(added.lines, [{ t: "+", s: "hello" }]);
  const removed = changeLines({ path: "old.md", status: "removed", old: "bye", new: null, binary: false, tooBig: false, editedHere: false });
  assert.deepEqual(removed.lines, [{ t: "-", s: "bye" }]);
  assert.equal(changeLines({ path: "x.png", status: "changed", old: null, new: null, binary: true, tooBig: false, editedHere: false }).note, "Not a text file, so only the change is shown.");
  assert.match(changeLines({ path: "big.md", status: "changed", old: null, new: null, binary: false, tooBig: true, editedHere: false }).note, /too big/);
});

test("long unchanged parts fold into a gap", () => {
  const before = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
  const after = before.replace("line 15", "line fifteen");
  const r = changeLines({ path: "SKILL.md", status: "changed", old: before, new: after, binary: false, tooBig: false, editedHere: false });
  assert.deepEqual(r.lines[0], { gap: 12 });
  assert.ok(r.lines.some((l) => "t" in l && l.t === "+" && l.s === "line fifteen"));
});

test("summaries read as plain sentences", () => {
  assert.equal(changeSummary([]), "Nothing changed.");
  assert.equal(changeSummary([{ status: "changed" }, { status: "changed" }, { status: "added" }, { status: "removed" }]), "2 files changed, 1 added, 1 removed");
  assert.equal(changeSummary([{ status: "changed" }]), "1 file changed");
  assert.equal(costText({ always: 30, whenUsed: 1200, allFiles: 4000 }), "About 30 tokens in every session, 1,200 when used");
  assert.equal(warningSummary([]), "No known risky patterns found.");
  assert.equal(warningSummary([{ file: "a" }, { file: "a" }, { file: "b" }]), "3 warnings in 2 files");
  assert.equal(warningSummary([{ file: "SKILL.md" }]), "1 warning in 1 file");
  assert.equal(shortCommit("0123456789abcdef0123456789abcdef01234567"), "0123456");
  assert.equal(shortCommit(null), "unknown");
  assert.equal(activeText(2, 3), "2 of 3 skills on");
  assert.equal(activeText(5, 3), "5 skills on. The most is 3, so turn some off.");
});

test("local changes since install are named", () => {
  const clean = { changed: [], missing: [], added: [], links: [], outside: [], unknown: false };
  assert.equal(localText(clean), "");
  assert.equal(localText({ ...clean, changed: ["scripts/a.py"] }), "Changed on this computer since install: scripts/a.py.");
  assert.equal(localText({ ...clean, changed: ["a"], missing: ["b"], links: ["c"] }), "Changed on this computer since install: a. Missing: b. Links (Omnex never installs links): c.");
  assert.equal(localText({ ...clean, unknown: true }), "Installed before Omnex saved file hashes, so it can't tell what changed here.");
});

test("Test this skill says whether the skill helps", () => {
  const s = (passed, counted) => ({ passed, counted, percent: Math.round((passed * 1000) / counted) / 10 });
  assert.equal(skillTestText({ summaries: [s(30, 40), s(39, 40)], comparison: { win: 9, loss: 0, verdict: "better", p: 0.002 } }), "The skill helps: 97.5% with it, 75% without. With it the model got 9 answers right that it missed without, and missed 0 it got right. That is more than luck.");
  assert.match(skillTestText({ summaries: [s(30, 40), s(20, 40)], comparison: { win: 0, loss: 10, verdict: "worse", p: 0.001 } }), /^The skill makes answers worse: 50% with it, 75% without\./);
  assert.match(skillTestText({ summaries: [s(30, 40), s(31, 40)], comparison: { win: 2, loss: 1, verdict: "same", p: 0.5 } }), /^No clear difference: 77\.5% with it, 75% without\. .*Luck can explain that\.$/);
  assert.equal(skillTestText({ summaries: [s(1, 2)], comparison: null }), "The test stopped before both runs finished.");
});
