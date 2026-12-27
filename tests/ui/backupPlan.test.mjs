// Settings → Backup: the plan from the checkboxes, exclusions, size math, the fits check, the folder name,
// the ETA, and manifest.json + RESTORE.md. Pure functions only: no real backup runs. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildPlan, decodeChoices, defaultChoices, driveDest, etaSeconds, excluded, fits, folderName, formatBytes, formatEta, insideSource,
  itemJobs, itemSize, ITEMS, jobKey, join, measureTarget, needBytes, NEVER, textBar, totalBytes,
} from "../../src/lib/backup/plan.ts";
import { buildManifest, buildRestoreMd, summarize } from "../../src/lib/backup/manifest.ts";

const GB = 1024 ** 3;
const roots = {
  version: "5.12.0",
  platform: "windows",
  dataDir: "C:\\Users\\me\\AppData\\Roaming\\com.omnex.app",
  webviewDir: "C:\\Users\\me\\AppData\\Local\\com.omnex.app\\EBWebView\\Default",
  home: "C:\\Users\\me",
  desktop: "C:\\Users\\me\\Desktop",
  startMenu: "C:\\Users\\me\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs",
  omnexWork: "G:\\OmnexWork",
  apps: "G:\\Apps",
  voiceData: null,
  ollamaModels: "C:\\Users\\me\\.ollama\\models",
  lmStudioModels: "G:\\LocalAI",
  repoDir: "N:\\CodingStuff\\Omnex",
  selfhostDb: "N:\\CodingStuff\\Omnex\\selfhost\\backups\\omnex-db-20261226-023001.sql.gz",
  selfhostFiles: null,
  normalWallpaper: "G:\\Downloads\\dragon-7680x1080.jpg",
};
const allSized = (r, bytes = 1000) => Object.fromEntries(ITEMS.flatMap((i) => itemJobs(i.id, r)).map((j) => [jobKey(j), { exists: true, bytes, files: 2 }]));

test("defaults: everything on except the big AI models, source code and the server dump", () => {
  const c = defaultChoices();
  for (const id of ["omnexData", "voiceLab", "apps", "hologram", "omnexStuff", "claudeMemory"]) assert.equal(c[id], true, id);
  for (const id of ["ollamaModels", "lmStudioModels", "source", "syncServer"]) assert.equal(c[id], false, id);
  assert.deepEqual(decodeChoices({ ollamaModels: true, bogus: true, apps: "yes" }), { ...c, ollamaModels: true });
  assert.deepEqual(decodeChoices(null), c);
});

test("the plan follows the checkboxes and puts G: folders under drive-G", () => {
  const sizes = allSized(roots);
  const plan = buildPlan(roots, defaultChoices(), sizes);
  const items = new Set(plan.map((j) => j.item));
  assert.ok(items.has("omnexData") && items.has("voiceLab") && items.has("hologram"));
  assert.ok(!items.has("ollamaModels") && !items.has("source") && !items.has("syncServer"));
  const dests = plan.map((j) => j.dest);
  assert.ok(dests.includes("drive-G/OmnexWork/voicelab"));
  assert.ok(dests.includes("drive-G/Apps"));
  assert.ok(dests.includes("drive-G/OmnexWork/hologram"));
  assert.ok(dests.includes("drive-G/OmnexWork/voice-data"), "Argus's voice recordings come along");
  assert.ok(dests.includes("omnex-data/webview/Local Storage"));
  assert.ok(dests.includes("shortcuts/Startup"));
  for (const d of dests) assert.ok(!d.includes("..") && !/^[A-Za-z]:/.test(d) && !d.startsWith("/"), d);
  const watcher = plan.find((j) => j.dest === "shortcuts/Startup");
  assert.match(watcher.src, /Startup\\Omnex wallpaper watcher\.lnk$/);
  const wall = plan.find((j) => j.src.endsWith("dragon-7680x1080.jpg"));
  assert.equal(wall.dest, "drive-G/Downloads", "the normal wallpaper goes back to the same folder");
  assert.equal(totalBytes(plan), plan.length * 1000);
});

test("ticking the big items adds models, the git job and the server dump", () => {
  const c = { ...defaultChoices(), ollamaModels: true, lmStudioModels: true, source: true, syncServer: true };
  const plan = buildPlan(roots, c, allSized(roots));
  const git = plan.find((j) => j.kind === "git");
  assert.equal(git.src, roots.repoDir);
  for (const x of ["node_modules", "target", "dist", ".claude/worktrees"]) assert.ok(git.exclude.includes(x), x);
  assert.equal(measureTarget(git), "N:\\CodingStuff\\Omnex\\.git");
  const dump = plan.find((j) => j.kind === "pgdump");
  assert.equal(dump.dest, "sync-server");
  assert.ok(dump.bytes > 0, "the dump has an estimate before it runs");
  assert.equal(measureTarget(dump), null);
  assert.ok(plan.some((j) => j.dest === "sync-server/nightly"));
  assert.ok(plan.some((j) => j.dest === "ai-models/ollama/models"));
});

test("folders that don't exist are dropped; a PC without G: still backs up Omnex data", () => {
  const mac = { ...roots, omnexWork: null, apps: null, startMenu: null, webviewDir: null, repoDir: null, normalWallpaper: null };
  const sizes = allSized(mac);
  sizes[jobKey(itemJobs("omnexStuff", mac)[0])] = { exists: false, bytes: 0, files: 0 };
  const plan = buildPlan(mac, defaultChoices(), sizes);
  assert.ok(plan.every((j) => !j.dest.startsWith("drive-G")));
  assert.ok(!plan.some((j) => j.item === "omnexStuff"));
  assert.ok(plan.some((j) => j.item === "omnexData"));
  assert.deepEqual(itemJobs("source", mac), []);
});

test("item sizes add up their parts and know when something is still being measured", () => {
  const sizes = allSized(roots, 5 * GB);
  const s = itemSize("voiceLab", roots, sizes);
  assert.equal(s.bytes, 7 * 5 * GB);
  assert.ok(s.found && s.measured);
  const partial = itemSize("voiceLab", roots, {});
  assert.equal(partial.measured, false);
});

test("exclusions: names, extensions and paths, the same rules as Rust", () => {
  const p = ["node_modules", "*.log", ".claude/worktrees", "TMP"];
  assert.ok(excluded("orpheus-server/node_modules/x/index.js", p));
  assert.ok(excluded("logs/Server.LOG", p));
  assert.ok(excluded(".claude/worktrees/agent-1/src/a.ts", p));
  assert.ok(excluded("tmp", p));
  assert.ok(!excluded(".claude/settings.json", p));
  assert.ok(!excluded("mytmp/a.txt", p));
  assert.ok(!excluded("voices/omnex-justin.wav", p));
});

test("the fits check refuses when the drive is too small and allows unknown free space with a note", () => {
  const total = 20 * GB;
  assert.ok(needBytes(total) > total);
  assert.equal(fits(total, 100 * GB).ok, true);
  const no = fits(total, 20 * GB);
  assert.equal(no.ok, false);
  assert.match(no.message, /won't fit/);
  const unknown = fits(total, null);
  assert.equal(unknown.ok, true);
  assert.match(unknown.message, /couldn't read the free space/);
});

test("the backup can't go inside a folder it copies", () => {
  const plan = buildPlan(roots, defaultChoices(), allSized(roots));
  assert.equal(insideSource("G:\\OmnexWork\\voicelab\\backups", plan), "G:\\OmnexWork\\voicelab");
  assert.equal(insideSource("E:\\", plan), null);
  assert.equal(insideSource("G:\\OmnexWork\\voicelab2", plan), null);
});

test("folder name, sizes, ETA and the text bar", () => {
  assert.equal(folderName(new Date(2026, 11, 27, 9, 5)), "Omnex-Backup-2026-12-27-0905");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(47 * GB), "47.0 GB");
  assert.equal(etaSeconds(10, 100, 1000), null, "too early to judge");
  assert.equal(etaSeconds(GB, 2 * GB, 10_000), 10);
  assert.equal(formatEta(null), "working out the time left…");
  assert.equal(formatEta(30), "under a minute left");
  assert.equal(formatEta(600), "about 10 min left");
  assert.equal(formatEta(3900), "about 1 h 5 min left");
  assert.equal(textBar(1, 2, 10), "[█████░░░░░] 50%");
  assert.equal(join("G:\\OmnexWork\\", "voicelab"), "G:\\OmnexWork\\voicelab");
  assert.equal(join("/Users/me", ".claude", "CLAUDE.md"), "/Users/me/.claude/CLAUDE.md");
  assert.equal(driveDest("G:\\Apps"), "drive-G/Apps");
});

test("manifest and RESTORE.md describe what was copied, what was skipped and the secrets left out", () => {
  const c = { ...defaultChoices(), syncServer: true };
  const plan = buildPlan(roots, c, allSized(roots));
  const done = {
    dir: "E:\\Omnex-Backup-2026-12-27-0905",
    cancelled: false,
    error: null,
    seconds: 61.4,
    jobs: [
      { item: "omnexData", kind: "tree", src: roots.dataDir, dest: "omnex-data/app-data", exists: true, bytes: 9_000_000, files: 120, skipped: [], notes: ["Database snapshot (VACUUM INTO): omnex.db"] },
      { item: "voiceLab", kind: "tree", src: "G:\\OmnexWork\\voicelab", dest: "drive-G/OmnexWork/voicelab", exists: true, bytes: 3 * GB, files: 900, skipped: [{ path: "G:\\OmnexWork\\voicelab\\locked.bin", reason: "in use" }], notes: [] },
      { item: "hologram", kind: "tree", src: "x.lnk", dest: "shortcuts/Startup", exists: true, bytes: 2000, files: 1, skipped: [], notes: [] },
      { item: "syncServer", kind: "pgdump", src: "docker exec supabase-db pg_dumpall", dest: "sync-server", exists: true, bytes: 50_000_000, files: 1, skipped: [], notes: [] },
    ],
  };
  const s = summarize(done);
  assert.equal(s.files, 1022);
  assert.equal(s.skipped.length, 1);
  const m = buildManifest({ roots, choices: c, plan, done, at: new Date(Date.UTC(2026, 11, 27, 14, 5)) });
  assert.equal(m.format, "omnex-backup/1");
  assert.equal(m.omnexVersion, "5.12.0");
  assert.equal(m.complete, true);
  assert.equal(m.totals.skipped, 1);
  assert.ok(!m.items.some((i) => i.id === "ollamaModels"), "unticked items are left out");
  assert.equal(m.items.find((i) => i.id === "voiceLab").parts[0].skipped[0].reason, "in use");
  assert.deepEqual(m.neverIncluded, NEVER);
  assert.ok(JSON.stringify(m).length > 100);
  const md = buildRestoreMd(m);
  assert.match(md, /^# Restore this Omnex backup/);
  assert.match(md, /%APPDATA%\\com\.omnex\.app/);
  assert.match(md, /drive-G/);
  assert.match(md, /shell:startup/);
  assert.match(md, /pg_dumpall|psql/);
  assert.match(md, /omnex\.key/);
  assert.doesNotMatch(md, /ai-models\\ollama/, "no step for something not in the backup");
  assert.match(md, /1 file\(s\) could not be copied/);
  const cancelled = buildManifest({ roots, choices: c, plan, done: { ...done, cancelled: true }, at: new Date() });
  assert.equal(cancelled.complete, false);
  assert.match(buildRestoreMd(cancelled), /not complete/);
  for (const t of [md, JSON.stringify(m)]) assert.doesNotMatch(t, /@/, "no e-mail addresses or handles");
});
