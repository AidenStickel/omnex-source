// Pill Tabs phase 2 (P2-C): the Code hub in Clean Slate. The sessions column groups sessions by status and opens
// them; the soft transcript panel's tabs, summary chips and small diff; the kept-page check for title-row buttons.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
const now = Date.now();
const ses = (id, title, status, extra = {}) => ({ id, envId: "e1", title, agent: "claude", effort: "high", mode: "ask", status, cwd: "C:/w", shared: false, createdAt: now, updatedAt: now - 60000, costUsd: 0, tokensOut: 0, filesChanged: 0, adds: 0, dels: 0, pending: [], ...extra });
const snap = (sessions) => ({ envs: [{ id: "e1", name: "Omnex", folders: ["C:/w"], vars: [], pinned: false, source: "omnex", keepSync: false, worktrees: true, createdAt: 0, lastUsed: 0 }], sessions, detected: [], added: [], accounts: [], agents: { claude: true, codex: true }, settings: { notify: "needs", maxParallel: 3, autoAdd: true }, device: "PC" });

test("pill code: sessions group as Running, Needs you, Failed, Done and Paused", async () => {
  const { groupSessions, colGroup } = await load("src/components/code/SessionsColumn.tsx");
  const list = [ses("a", "A", "running"), ses("b", "B", "waiting"), ses("c", "C", "failed"), ses("d", "D", "idle"), ses("e", "E", "idle", { finished: "merged" }), ses("f", "F", "stopped"), ses("g", "G", "queued")];
  const g = groupSessions(list);
  assert.deepEqual(g.run.map((s) => s.id).sort(), ["a", "g"]);
  assert.deepEqual(g.need.map((s) => s.id), ["b"]);
  assert.deepEqual(g.fail.map((s) => s.id), ["c"]);
  assert.deepEqual(g.done.map((s) => s.id).sort(), ["d", "e"], "ready-to-review and finished sessions are Done");
  assert.equal(colGroup(list[5]), "pause", "a stopped session is Paused");
});

test("pill code: the column opens a session, starts a new one, folds long Done lists and switches to projects", async () => {
  const { SessionsColumn } = await load("src/components/code/SessionsColumn.tsx");
  localStorage.removeItem("omnex.codeColumn");
  const done = Array.from({ length: 8 }, (_, i) => ses("d" + i, "Done " + i, "idle", { finished: "kept", updatedAt: now - (i + 2) * 60000 }));
  const opened = [];
  let fresh = 0;
  const s = await render(h(SessionsColumn, { snap: snap([ses("r", "Gesture doctor", "running"), ses("n", "HUD fade", "waiting", { waiting: "Wants to run git commit" }), ...done]), sessionId: "r", onOpen: (id) => opened.push(id), onNew: () => fresh++, projects: h("p", null, "Project list"), footer: null }));
  const groups = [...s.host.querySelectorAll(".pc-grp")].map((g) => g.textContent);
  assert.deepEqual(groups, ["Running1", "Needs you1", "Done8"]);
  assert.match(s.text(), /Claude Code · Omnex · Wants to run git commit/);
  assert.ok(s.host.querySelector(".pc-sc.on")?.textContent.includes("Gesture doctor"), "the open session is marked");
  assert.equal(s.host.querySelectorAll(".pc-g:last-child .pc-sc").length, 6, "Done shows six at first");
  await s.click("Show 2 more");
  assert.equal(s.host.querySelectorAll(".pc-g:last-child .pc-sc").length, 8);
  await s.click("HUD fade");
  assert.deepEqual(opened, ["n"]);
  await s.click("New session");
  assert.equal(fresh, 1);
  await s.click("By project");
  assert.match(s.text(), /Project list/);
  assert.equal(localStorage.getItem("omnex.codeColumn"), "projects", "the choice is remembered");
  await s.unmount();
});

test("pill code: the panel tabs, summary chips and the latest change", async () => {
  const { PanelSeg, SummaryRow, MiniDiff, SessionLine } = await load("src/components/code/SlateBits.tsx");
  const picked = [];
  const seg = await render(h(PanelSeg, { panel: null, onPick: (p) => picked.push(p), changes: 3, hasSession: true }));
  assert.match(seg.text(), /Transcript.*Changes3.*Terminal/);
  await seg.click("Changes3");
  await seg.click("Terminal");
  assert.deepEqual(picked, ["changes", "terminal"]);
  await seg.unmount();

  const s7 = ses("s7", "Wake word", "idle", { worktree: "C:/wt", branch: "omnex/s7", filesChanged: 3, adds: 65, dels: 11, model: "opus", proof: { state: "pass", tail: [], reasons: [] } });
  const line = await render(h(SessionLine, { s: s7 }));
  assert.match(line.text(), /Done ✓\s*· Claude Code · Opus\s*· Cloud\s*· worktree omnex\/s7/);
  await line.unmount();
  const panels = [];
  const sum = await render(h(SummaryRow, { session: s7, onPanel: (p) => panels.push(p) }));
  assert.match(sum.text(), /3 files changed/);
  assert.match(sum.text(), /\+65 −11/);
  assert.match(sum.text(), /Check passed/);
  assert.match(sum.text(), /Ready to commit/);
  await sum.click("Pull request");
  await sum.click("Merge…");
  assert.deepEqual(panels, ["pr", "changes"]);
  await sum.unmount();

  const file = { path: "src/a.ts", status: "M", binary: false, adds: 1, dels: 1, hunks: [{ header: "@@", oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [{ t: " ", old: 1, new: 1, s: "keep" }, { t: "-", old: 2, s: "old line" }, { t: "+", new: 2, s: "new line" }] }] };
  let open = 0;
  const diff = await render(h(MiniDiff, { session: s7, host: "local", onOpen: () => open++ }), { code_call: { files: [file] } });
  await settleUntil(() => diff.host.querySelector(".pc-diff"));
  assert.match(diff.text(), /src\/a\.ts/);
  assert.equal(diff.host.querySelectorAll(".pc-dl.add").length, 1);
  assert.equal(diff.host.querySelectorAll(".pc-dl.del").length, 1);
  assert.deepEqual(diff.sent("code_call")[0].args.action, { type: "diff", id: "s7" });
  await diff.click(diff.host.querySelector(".pc-diff"));
  assert.equal(open, 1);
  await diff.unmount();
});

test("pill code: Code hub pages put their buttons on the title row and keep every feature", () => {
  const read = (p) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
  const code = read("src/pages/CodePage.tsx");
  assert.match(code, /<SessionsColumn /);
  assert.match(code, /shown && <HubActions>/, "kept Code page: title-row buttons only while it is on screen");
  assert.match(code, /<SidePanel page="code"/, "the classic looks keep the side panel");
  assert.match(read("src/pages/StudioPage.tsx"), /shown && <HubActions>/);
  assert.match(read("src/pages/AutomationPage.tsx"), /<HubActions>[\s\S]*Emergency stop[\s\S]*<\/HubActions>/);
  assert.match(read("src/pages/WorkflowsPage.tsx"), /<HubActions>[\s\S]*Autonomy[\s\S]*<\/HubActions>/);
  for (const p of ["BrowserPage", "AutomationPage", "WorkflowsPage", "SchedulesPage", "StudioPage"]) assert.match(read(`src/pages/${p}.tsx`), /pc-page/, p);
  assert.match(read("src/pages/BrowserPage.tsx"), /role="tablist" aria-label="Browser"/);
});
