// Argus brain part 2, Task 5: files with undo (moves, renames, sorting, Recycle Bin), with a fake disk.
// Run: node --test tests/ui/brainFiles.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { filesOps, join, kindOf, pick, sortPlan } from "../../src/lib/argus/brain/files.ts";
import { allAbilities } from "../../src/lib/argus/brain/generated.ts";
import { riskOf } from "../../src/lib/argus/brain/abilities.ts";

const D = "C:\\Users\\A\\Downloads";
const f = (name, modified = Date.UTC(2026, 11, 5), dir = false) => ({ name, dir, size: 10, modified });
const ENTRIES = [f("Screenshot 2026-12-01.png", Date.UTC(2026, 11, 1, 12)), f("report.pdf", Date.UTC(2026, 10, 3, 12)), f("song.mp3"), f("setup.exe"), f("notes.txt"), f("Old", 0, true)];

function rig() {
  const log = [];
  const d = {
    list: async (folder) => (log.push(["list", folder]), folder === "pictures" ? { folder: "C:\\Users\\A\\Pictures", entries: [] } : { folder: D, entries: ENTRIES }),
    move: async (pairs) => (log.push(["move", pairs]), { moved: pairs.map(([from, to]) => ({ from, to })) }),
    recycle: async (paths) => (log.push(["recycle", paths]), { recycled: paths }),
    restore: async (paths) => void log.push(["restore", paths]),
  };
  return { ops: filesOps(d), log };
}

test("spoken patterns pick the right files (never folders)", () => {
  assert.deepEqual(pick(ENTRIES, "screenshots").map((e) => e.name), ["Screenshot 2026-12-01.png"]);
  assert.deepEqual(pick(ENTRIES, "all pdfs").map((e) => e.name), ["report.pdf"]);
  assert.deepEqual(pick(ENTRIES, "*.mp3").map((e) => e.name), ["song.mp3"]);
  assert.deepEqual(pick(ENTRIES, "pictures").map((e) => e.name), ["Screenshot 2026-12-01.png"]);
  assert.equal(pick(ENTRIES, "everything").length, 5);
  assert.deepEqual(pick(ENTRIES, "notes").map((e) => e.name), ["notes.txt"]);
  assert.equal(kindOf("a.JPG"), "Pictures");
  assert.equal(kindOf("x.unknown"), "Other");
  assert.equal(join("C:\\a\\", "b", "c.txt"), "C:\\a\\b\\c.txt");
});

test("sorting by date and type plans one move per file into subfolders", () => {
  const byDate = sortPlan({ folder: D, entries: ENTRIES }, "date");
  assert.equal(byDate.length, 5);
  assert.ok(byDate.some(([from, to]) => from.endsWith("report.pdf") && to === `${D}\\2026-11\\report.pdf`));
  const byType = sortPlan({ folder: D, entries: ENTRIES }, "type");
  assert.ok(byType.some(([, to]) => to === `${D}\\Installers\\setup.exe`));
  assert.ok(byType.some(([, to]) => to === `${D}\\Music\\song.mp3`));
});

test("moving files keeps an undo that moves them back", async () => {
  const r = rig();
  const res = await r.ops.move_files({ files: "screenshots", from: "downloads", to: "pictures" });
  assert.ok(res.ok);
  assert.deepEqual(r.log.find(([k]) => k === "move")[1], [[`${D}\\Screenshot 2026-12-01.png`, "C:\\Users\\A\\Pictures\\Screenshot 2026-12-01.png"]]);
  assert.match(res.say, /undo that/);
  await res.undo();
  assert.deepEqual(r.log.at(-1), ["move", [["C:\\Users\\A\\Pictures\\Screenshot 2026-12-01.png", `${D}\\Screenshot 2026-12-01.png`]]]);
});

test("renaming keeps the file's ending and asks which when several match", async () => {
  const r = rig();
  const res = await r.ops.rename_file({ name: "report", new_name: "Q4 report" });
  assert.deepEqual(r.log.at(-1), ["move", [[`${D}\\report.pdf`, `${D}\\Q4 report.pdf`]]]);
  assert.match(res.spoken, /Renamed 1 file/);
  const two = await rig().ops.rename_file({ name: "everything", new_name: "x" });
  assert.equal(two.ok, false);
  assert.match(two.say, /Which one/);
});

test("delete goes to the Recycle Bin, always asks first, and undo restores (review focus 5)", async () => {
  const del = allAbilities().find((a) => a.name === "delete_files");
  assert.equal(riskOf(del, { files: "pdfs" }), "ask");
  const r = rig();
  const res = await r.ops.delete_files({ files: "pdfs" });
  assert.deepEqual(r.log.at(-1), ["recycle", [`${D}\\report.pdf`]]);
  assert.match(res.say, /Recycle Bin/);
  await res.undo();
  assert.deepEqual(r.log.at(-1), ["restore", [`${D}\\report.pdf`]]);
  assert.equal((await r.ops.delete_files({ files: "*.zip" })).ok, false, "nothing matched: nothing deleted");
});

test("sort_folder sorts by date unless told otherwise; list_folder summarizes", async () => {
  const r = rig();
  const res = await r.ops.sort_folder({ folder: "downloads" });
  assert.equal(r.log.at(-1)[1].length, 5);
  assert.match(res.say, /Sorted by date: 5 files/);
  const l = await r.ops.list_folder({});
  assert.match(l.say, /5 files, 1 folder/);
  assert.ok(l.more);
});
