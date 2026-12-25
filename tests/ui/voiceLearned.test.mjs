// "Update voice commands": the saved list is checked, rescans show only changes, the review decides what's
// on, and approved commands match like built-ins (src/lib/voice/learned.ts; the scan is in voice_scan.rs).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyReview, buildReview, builtInConflict, checkStep, describeLearnedStep, diffScan, emptyStore, isUpdateVoiceCommands, learnedPhrases,
  linesOf, matchLearned, parseLearned, parseScanPrefs, removeLearned, setLearnedOn,
} from "../../src/lib/voice/learned.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";

const T = {
  code: { id: "app:visual studio code", kind: "app", name: "Visual Studio Code", path: "/sm/Code.lnk", exe: "C:/Code/Code.exe", shortcut: true, label: "Visual Studio Code", tags: ["editor:code"] },
  chrome: { id: "app:google chrome", kind: "app", name: "Google Chrome", path: "/sm/Chrome.lnk", shortcut: true, label: "Google Chrome", tags: [] },
  godot: { id: "app:godot", kind: "app", name: "Godot", path: "C:/Godot/Godot.exe", exe: "C:/Godot/Godot.exe", shortcut: false, tags: ["editor:godot"] },
  rove: { id: "project:n:/codingstuff/roveplay", kind: "project", name: "RovePlay", path: "N:\\CodingStuff\\RovePlay", tags: ["git", "godot"] },
  fin: { id: "project:n:/codingstuff/finance_tracker", kind: "project", name: "finance_tracker", path: "N:\\CodingStuff\\finance_tracker", tags: ["python"] },
};
const openApp = (t) => ({ action: "open_app", args: { name: t.label } });
const openIn = (t, a) => ({ action: "open_target", args: { target: t.id, app: a.id, label: `${t.name} in ${a.name}` } });

function report(targets, candidates, extra = {}) {
  return { targets, candidates, ai: "", note: null, roots: [], tookMs: 5, ...extra };
}
const cand = (phrase, kind, steps, targets, source = "plain") => ({ phrase, kind, steps, targets, source });

const first = report(Object.values(T), [
  cand("open google chrome", "app", [openApp(T.chrome)], [T.chrome.id]),
  cand("open rove play", "project", [openIn(T.rove, T.godot)], [T.rove.id, T.godot.id]),
  cand("open finance tracker", "project", [openIn(T.fin, T.code)], [T.fin.id, T.code.id]),
  cand("open my roveplay project", "project", [openIn(T.rove, T.godot)], [T.rove.id], "ai"),
  cand("work mode", "group", [openApp(T.code), openApp(T.chrome), { action: "open_target", args: { target: T.godot.id } }], [T.code.id, T.chrome.id, T.godot.id], "ai"),
  cand("open settings", "app", [openApp(T.chrome)], [T.chrome.id], "ai"), // clashes with a built-in
  cand("delete my files", "app", [{ action: "press_keys", args: { keys: "ctrl+a" } }], [], "ai"), // not an allowed step
  cand("open ghost", "project", [{ action: "open_target", args: { target: "project:ghost" } }], ["project:ghost"], "ai"), // not scanned
]);

test("typing or saying 'update voice commands' starts it", () => {
  for (const s of ["update voice commands", "Update my voice commands.", "please refresh voice commands", "find new voice commands", "rescan the voice commands now"]) assert.ok(isUpdateVoiceCommands(s), s);
  for (const s of ["update", "voice commands", "update voice commands and delete everything", "how do voice commands work"]) assert.ok(!isUpdateVoiceCommands(s), s);
  assert.equal(matchCommand("update voice commands")?.action, "voice_update_commands");
  assert.equal(matchCommand("refresh my voice commands")?.action, "voice_update_commands");
});

test("the review lists new commands, all off, and drops unsafe, unknown and clashing ones", () => {
  const items = buildReview(first, emptyStore());
  const phrases = items.map((i) => i.phrase);
  assert.deepEqual(phrases, ["open google chrome", "open rove play", "open finance tracker", "open my roveplay project", "work mode", "open settings"]);
  assert.ok(items.every((i) => i.on === false), "nothing is active until approved");
  assert.ok(!phrases.includes("delete my files") && !phrases.includes("open ghost"));
  assert.match(items.find((i) => i.phrase === "open settings").conflict, /built-in/);
  assert.equal(items.find((i) => i.phrase === "work mode").steps.length, 3);
  // Your own custom command wins over a suggestion with the same phrase.
  const mine = buildReview(first, emptyStore(), [{ phrase: "work mode", commands: ["open notepad"] }]);
  assert.match(mine.find((i) => i.phrase === "work mode").conflict, /your own/);
});

test("steps are checked: only open steps, only known targets, no extra details", () => {
  const known = { [T.rove.id]: T.rove, [T.code.id]: T.code };
  assert.ok(checkStep(openIn(T.rove, T.code), known));
  assert.equal(checkStep({ action: "open_target", args: { target: T.rove.id, app: T.rove.id } }, known), null, "app must be an app");
  assert.equal(checkStep({ action: "open_target", args: { target: "project:x" } }, known), null);
  assert.equal(checkStep({ action: "open_app", args: { name: "x", cmd: "rm" } }, known), null);
  assert.equal(checkStep({ action: "power", args: { op: "shutdown" } }, known), null);
  assert.equal(checkStep({ action: "open_app", args: { name: 5 } }, known), null);
  assert.equal(checkStep("open_app", known), null);
});

test("approving saves the chosen commands per computer and they load back the same", () => {
  const items = buildReview(first, emptyStore());
  const pick = items.map((i) => ({ ...i, on: i.phrase !== "open finance tracker", deleted: i.phrase === "open my roveplay project" }));
  pick.find((i) => i.phrase === "work mode").phrase = "Start Work!"; // renamed in the review
  const store = applyReview(emptyStore(), first, pick, { removeGone: true }, 1000);
  const saved = store.commands.map((c) => [c.phrase, c.on]);
  assert.deepEqual(saved, [["open google chrome", true], ["open rove play", true], ["open finance tracker", false], ["start work", true]]);
  assert.equal(Object.keys(store.targets).length, 5, "every scanned target is remembered");
  const back = parseLearned(JSON.stringify(store));
  assert.deepEqual(back, store);
  assert.deepEqual(learnedPhrases(back), ["open google chrome", "open rove play", "start work"]);
  // Settings: switch one off, remove one.
  const off = setLearnedOn(back, "open rove play", false);
  assert.equal(off.commands.find((c) => c.phrase === "open rove play").on, false);
  assert.equal(removeLearned(off, "start work").commands.length, 3);
});

test("a damaged or tampered saved list loads safely", () => {
  assert.deepEqual(parseLearned(""), emptyStore());
  assert.deepEqual(parseLearned("{oops"), emptyStore());
  assert.deepEqual(parseLearned("[1,2]"), emptyStore());
  const bad = {
    commands: [
      { phrase: "lock it", on: true, steps: [{ action: "power", args: { op: "shutdown" } }] },
      { phrase: "open evil", on: true, steps: [{ action: "open_target", args: { target: "project:not-saved" } }] },
      { phrase: "way too many words in this one phrase", on: true, steps: [openApp(T.chrome)] },
      { phrase: "browser", on: true, steps: [openApp(T.chrome)] },
    ],
    targets: { "app:google chrome": T.chrome, "wrong:id": { ...T.chrome, id: "other" } },
  };
  const s = parseLearned(JSON.stringify(bad));
  assert.deepEqual(s.commands.map((c) => c.phrase), ["browser"]);
  assert.deepEqual(Object.keys(s.targets), ["app:google chrome"]);
});

test("a later scan shows only changes: new, removed and renamed", () => {
  const items = buildReview(first, emptyStore()).map((i) => ({ ...i, on: true }));
  const store = applyReview(emptyStore(), first, items, { removeGone: true });
  const audacity = { id: "app:audacity", kind: "app", name: "Audacity", path: "C:/A/audacity.exe", exe: "C:/A/audacity.exe", tags: [] };
  const rove2 = { ...T.rove, id: "project:n:/codingstuff/roveplay2", name: "RovePlay2", path: "N:\\CodingStuff\\RovePlay2" };
  const targets = [T.code, T.godot, T.fin, audacity, rove2]; // chrome uninstalled, RovePlay renamed
  const diff = diffScan(store, targets);
  assert.deepEqual(diff.added.map((t) => t.id), [audacity.id, rove2.id]);
  assert.deepEqual(diff.removed.map((t) => t.id), [T.chrome.id]);
  assert.deepEqual(diff.renamed.map((r) => [r.from.name, r.to.name]), [["RovePlay", "RovePlay2"]]);
  const second = report(targets, [
    cand("open google chrome", "app", [openApp(T.chrome)], [T.chrome.id]), // already saved: not offered again
    cand("open audacity", "app", [{ action: "open_target", args: { target: audacity.id, label: "Audacity" } }], [audacity.id]),
    cand("open rove play 2", "project", [openIn(rove2, T.godot)], [rove2.id]),
  ]);
  const review = buildReview(second, store);
  assert.deepEqual(review.map((i) => i.phrase), ["open audacity", "open rove play 2"]);
  assert.equal(review[1].renamedFrom, "RovePlay");
  const next = applyReview(store, second, review.map((i) => ({ ...i, on: true })), { removeGone: true });
  const phrases = next.commands.map((c) => c.phrase);
  assert.ok(!phrases.includes("open google chrome") && !phrases.includes("work mode") && !phrases.includes("open rove play"), "commands for gone apps and the old folder are removed");
  assert.ok(phrases.includes("open finance tracker") && phrases.includes("open audacity") && phrases.includes("open rove play 2"));
  // Keeping them is possible too.
  const keep = applyReview(store, second, [], { removeGone: false });
  assert.ok(keep.commands.some((c) => c.phrase === "open google chrome"));
  assert.ok(keep.targets[T.chrome.id], "a kept command's target stays known");
  // Nothing changed: nothing to review.
  assert.deepEqual(buildReview(report(targets, []), next), []);
  assert.equal(diffScan(next, targets).added.length, 0);
});

test("approved commands match like built-ins, zero tokens, spaces don't matter", () => {
  const items = buildReview(first, emptyStore()).map((i) => ({ ...i, on: i.phrase !== "open finance tracker" }));
  const store = applyReview(emptyStore(), first, items, { removeGone: true });
  assert.equal(matchLearned("Open RovePlay", store)?.phrase, "open rove play");
  assert.equal(matchLearned("open rove play.", store)?.steps[0].action, "open_target");
  assert.equal(matchLearned("open my rove play project", store)?.phrase, "open my roveplay project");
  assert.equal(matchLearned("work mode", store)?.steps.length, 3);
  assert.equal(matchLearned("open finance tracker", store), null, "switched off");
  assert.equal(matchLearned("work", store), null);
  assert.equal(matchLearned("open the moon", store), null);
  assert.equal(matchLearned("", store), null);
  // Short phrases must be said exactly.
  const short = applyReview(emptyStore(), report([T.chrome], [cand("web", "app", [openApp(T.chrome)], [T.chrome.id])]), [{ key: "k", phrase: "web", kind: "app", steps: [openApp(T.chrome)], targets: [], source: "ai", on: true, deleted: false, conflict: null }], { removeGone: true });
  assert.equal(matchLearned("web", short)?.phrase, "web");
  assert.equal(matchLearned("wed", short), null);
});

test("clashes with built-ins are found; generic open guesses may be taken over", () => {
  assert.match(builtInConflict("open settings"), /built-in/);
  assert.match(builtInConflict("stop"), /built-in/);
  assert.equal(builtInConflict("open rove play"), null);
  assert.equal(builtInConflict("work mode"), null);
});

test("steps are described with real names", () => {
  const targets = Object.fromEntries(Object.values(T).map((t) => [t.id, t]));
  assert.equal(describeLearnedStep(openIn(T.rove, T.godot), targets), "Open N:\\CodingStuff\\RovePlay in Godot");
  assert.equal(describeLearnedStep({ action: "open_target", args: { target: T.godot.id } }, targets), "Open Godot");
  assert.match(describeLearnedStep(openApp(T.chrome), targets), /Google Chrome/);
});

test("scan settings: code folders and the never-scan list", () => {
  assert.deepEqual(parseScanPrefs('{"roots":["N:\\\\CodingStuff"," "],"exclude":["Taxes"]}'), { roots: ["N:\\CodingStuff"], exclude: ["Taxes"] });
  assert.deepEqual(parseScanPrefs("nope"), { roots: [], exclude: [] });
  assert.deepEqual(linesOf(" a \n\n b\r\n"), ["a", "b"]);
});
