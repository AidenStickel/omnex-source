// "Make it unlimited": thousands of learned voice commands load, match about as fast as a handful (an index,
// src/lib/voice/learnedIndex.ts, that gives exactly the answer of checking every phrase), merge AI suggestions
// into the review and import from a file. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { addCandidates, buildReview, builtInConflict, emptyStore, matchLearned, matchLearnedSlow, mergeImported, parseLearned, parseScanPrefs } from "../../src/lib/voice/learned.ts";

const SYL = ["ro", "ve", "play", "fin", "ance", "track", "er", "king", "dom", "game", "hub", "ebss", "note", "pad", "go", "dot", "studio", "code", "music", "photo", "shop", "craft", "mine", "web", "site", "app", "lab", "box", "sky", "star"];
let seed = 7;
const rand = (n) => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return (seed >>> 8) % n;
};
const word = () => Array.from({ length: 1 + rand(3) }, () => SYL[rand(SYL.length)]).join("");

/** n learned commands like a big scan makes: "open <name>", "open <name> project", nicknames, groups. */
function bigStore(n) {
  const targets = {};
  const commands = [];
  const seen = new Set();
  for (let i = 0; commands.length < n; i++) {
    const id = `project:n:/code/p${i}`;
    targets[id] = { id, kind: "project", name: `P${i}`, path: `N:\\code\\p${i}`, exe: null, shortcut: false, label: "", tags: [] };
    const shape = i % 4;
    const phrase = shape === 0 ? `open ${word()} ${word()}` : shape === 1 ? `open ${word()} project` : shape === 2 ? `${word()} ${word()} time` : `${word()}`;
    if (seen.has(phrase) || phrase.split(" ").length > 6) continue;
    seen.add(phrase);
    commands.push({ phrase, kind: "project", steps: [{ action: "open_target", args: { target: id, label: `P${i}` } }], targets: [id], source: i % 2 ? "ai" : "plain", on: i % 5 !== 0 });
  }
  return { v: 1, commands, targets, scannedAt: 1 };
}

/** What a speech engine hears: the phrase with a letter changed, dropped, a space lost, or something else. */
function heard(phrase) {
  const k = rand(6);
  if (k === 0) return phrase;
  if (k === 1) return phrase.replace(/ /, "");
  if (k === 2) {
    const i = rand(phrase.length);
    return phrase.slice(0, i) + "x" + phrase.slice(i + 1);
  }
  if (k === 3) {
    const i = rand(phrase.length);
    return phrase.slice(0, i) + phrase.slice(i + 1);
  }
  if (k === 4) return `${phrase} please`;
  return `${word()} ${word()} ${word()}`;
}

test("10,000 learned commands load: no 500 cap", () => {
  const big = bigStore(10_000);
  const t0 = performance.now();
  const s = parseLearned(JSON.stringify(big));
  const ms = performance.now() - t0;
  console.log(`parse 10,000 commands: ${ms.toFixed(1)} ms`);
  assert.equal(s.commands.length, 10_000);
  assert.deepEqual(s.commands.map((c) => c.phrase), big.commands.map((c) => c.phrase));
});

test("the index gives exactly the answer of checking every phrase", () => {
  const s = parseLearned(JSON.stringify(bigStore(1_000)));
  let fuzzy = 0;
  for (let k = 0; k < 1_200; k++) {
    const c = s.commands[rand(s.commands.length)];
    const said = heard(c.phrase);
    const fast = matchLearned(said, s);
    const slow = matchLearnedSlow(said, s);
    assert.deepEqual(fast, slow, `“${said}”`);
    if (fast && fast.phrase !== said) fuzzy++;
  }
  assert.ok(fuzzy > 100, `close matches were exercised (${fuzzy})`);
  // Short phrases still need to be said exactly; switched-off ones never match.
  const off = s.commands.find((c) => !c.on);
  assert.equal(matchLearned(off.phrase, s)?.phrase === off.phrase, false);
});

test("matching stays about a millisecond with 10,000 commands", () => {
  const s = parseLearned(JSON.stringify(bigStore(10_000)));
  const t0 = performance.now();
  matchLearned("warm up the index", s);
  const buildMs = performance.now() - t0;
  const said = Array.from({ length: 2_000 }, () => heard(s.commands[rand(s.commands.length)].phrase));
  const t1 = performance.now();
  for (const x of said) matchLearned(x, s);
  const each = (performance.now() - t1) / said.length;
  const t2 = performance.now();
  for (const x of said.slice(0, 10)) matchLearnedSlow(x, s);
  const slowEach = (performance.now() - t2) / 10;
  console.log(`10,000 commands: index built in ${buildMs.toFixed(1)} ms; ${each.toFixed(3)} ms per match (checking every phrase: ${slowEach.toFixed(2)} ms)`);
  assert.ok(each < 1, `${each.toFixed(3)} ms per match`);
});

const T = { id: "app:google chrome", kind: "app", name: "Google Chrome", path: "/sm/Chrome.lnk", shortcut: true, label: "Google Chrome", tags: [] };
const openApp = { action: "open_app", args: { name: "Google Chrome" } };
const report = (cands) => ({ targets: [T], candidates: cands, ai: "LM Studio", note: null, roots: [], tookMs: 1 });
const cand = (phrase, source = "ai") => ({ phrase, kind: "app", steps: [openApp], targets: [T.id], source });

test("AI suggestions join the review as they arrive: new phrases only, all off", () => {
  const r = report([cand("open google chrome", "plain")]);
  const items = buildReview(r, emptyStore());
  items[0].on = true;
  const more = addCandidates(items, [cand("browser time"), cand("open google chrome"), cand("Open Settings"), cand("browser time")], r, emptyStore());
  assert.deepEqual(more.map((i) => [i.phrase, i.on]), [["open google chrome", true], ["browser time", false], ["open settings", false]]);
  assert.match(more[2].conflict, /built-in/);
  assert.equal(addCandidates(more, [], r, emptyStore()), more, "nothing new: the same list");
  // A deleted suggestion isn't offered again by a later batch.
  more[1].deleted = true;
  assert.equal(addCandidates(more, [cand("browser time")], r, emptyStore()).length, 3);
});

test("an exported file imports switched off, keeps saved targets and skips unsafe ones", () => {
  const mine = { v: 1, commands: [{ phrase: "browser", kind: "app", steps: [openApp], targets: [], source: "plain", on: true }], targets: { [T.id]: T }, scannedAt: 1 };
  const file = bigStore(2_500);
  const usable = file.commands.filter((c) => !builtInConflict(c.phrase)).length; // a random name can be a built-in ("open notepad")
  file.commands.push({ phrase: "browser", kind: "app", steps: [openApp], targets: [], source: "plain", on: false });
  file.commands.push({ phrase: "shut it", kind: "app", steps: [{ action: "power", args: { op: "shutdown" } }], targets: [], source: "ai", on: true });
  file.targets[T.id] = { ...T, path: "/somewhere/else.lnk" };
  const { store, added } = mergeImported(mine, parseLearned(JSON.stringify(file)));
  assert.ok(usable > 2_400);
  assert.equal(added, usable);
  assert.equal(store.commands.length, usable + 1);
  assert.ok(store.commands.slice(1).every((c) => !c.on), "imported commands start off");
  assert.equal(store.commands[0].on, true, "your own copy wins");
  assert.equal(store.targets[T.id].path, "/sm/Chrome.lnk", "a saved target keeps its path");
  assert.ok(!store.commands.some((c) => c.phrase === "shut it"));
});

test("any number of code folders and never-scan entries (no 50 cap)", () => {
  const roots = Array.from({ length: 80 }, (_, i) => `D:\\code${i}`);
  assert.equal(parseScanPrefs(JSON.stringify({ roots, exclude: roots })).roots.length, 80);
});
