// N201: ten screen tests. Each draws a real Omnex screen (chat, approvals, Library, Improve) in a fake page,
// answers the Rust commands it asks for, clicks like a person would and checks what it shows and sends.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

// ---------- chat ----------

test("chat: an answer with code shows the code with Copy, Preview and Canvas", async () => {
  const { ChatMarkdown } = await load("src/components/ChatExtras.tsx");
  const canvas = [];
  const previews = [];
  const s = await render(
    h(ChatMarkdown, {
      text: "Here is a page:\n\n```html\n<h1>Hi</h1>\n```\n",
      messageId: "m1",
      onPreview: (k) => previews.push(k),
      onCanvas: (code, lang) => canvas.push([code, lang]),
    }),
  );
  assert.match(s.text(), /Here is a page/);
  assert.ok(s.host.querySelector("pre.md-code")?.textContent.includes("<h1>Hi</h1>"), "the code is shown as text, not run");
  assert.ok(s.button("Copy"));
  await s.click("Preview");
  assert.deepEqual(previews, ["m1#0"]);
  await s.click("Canvas");
  assert.deepEqual(canvas, [["<h1>Hi</h1>", "html"]]);
  await s.unmount();
});

test("chat: typing a slash opens the command menu, and picking a command fills it in", async () => {
  const { SlashMenu } = await load("src/components/ChatTools.tsx");
  const picked = [];
  const s = await render(h(SlashMenu, { input: "/tr", onPick: (c) => picked.push(c) }));
  assert.equal(s.buttons().length, 1);
  assert.match(s.text(), /\/translate/);
  await s.click("/translate", "mousedown");
  assert.deepEqual(picked, ["/translate"]);
  await s.unmount();
  const plain = await render(h(SlashMenu, { input: "hello there", onPick: () => {} }));
  assert.equal(plain.host.querySelector(".slash-menu"), null, "plain text opens no menu");
  await plain.unmount();
});

test("chat: library passages under an answer open the whole article", async () => {
  const { LibraryPassages } = await load("src/components/LibraryPassages.tsx");
  const passages = [{ file: "wiki.zim", archive: "Wikipedia", date: "2026-10-01", path: "Eiffel_Tower", title: "Eiffel Tower", text: "The Eiffel Tower is in Paris." }];
  const s = await render(h(LibraryPassages, { passages }), {
    library_article: { title: "Eiffel Tower", archive: "Wikipedia", date: "2026-10-01", paragraphs: ["It is 330 metres tall.", "It opened in 1889."] },
  });
  assert.match(s.text(), /From your library \(1\)/);
  assert.doesNotMatch(s.text(), /is in Paris/, "passages stay folded until asked");
  await s.click("From your library");
  assert.match(s.text(), /The Eiffel Tower is in Paris\./);
  await s.click("Read");
  assert.deepEqual(s.sent("library_article")[0].args, { file: "wiki.zim", path: "Eiffel_Tower" });
  assert.match(s.text(), /It is 330 metres tall\.It opened in 1889\./);
  await s.click("Close");
  assert.equal(s.host.querySelector("[role=dialog]"), null);
  await s.unmount();
});

// ---------- approvals (Inbox) ----------

const inbox = (extra = {}) => ({
  notifications_list: [],
  agents_live: [],
  task_list: [],
  code_call: { sessions: [] },
  agent_permissions: [],
  settings_get_all: {},
  ...extra,
});

test("approvals: a Claude Code permission request is allowed from the Inbox", async () => {
  const { InboxPage } = await load("src/pages/InboxPage.tsx");
  const perm = { id: "p1", sessionId: "s1", tool: "Bash", summary: "Run npm test", project: "Omnex", account: "default", at: Date.now() };
  const s = await render(h(InboxPage), inbox({ agent_permissions: [perm], settings_get_all: { "device.remoteApproval": "1" }, agent_permission_decide: null }));
  assert.match(s.text(), /Claude Code permission requests \(1\)/);
  assert.match(s.text(), /Run npm test/);
  await s.click("Allow");
  assert.deepEqual(s.sent("agent_permission_decide").map((c) => c.args), [{ id: "p1", allow: true }]);
  assert.doesNotMatch(s.text(), /Run npm test/, "the answered request leaves the list");
  await s.unmount();
});

test("approvals: Deny refuses the request, and the switch turns Inbox approvals on", async () => {
  const { InboxPage } = await load("src/pages/InboxPage.tsx");
  const perm = { id: "p2", sessionId: "s1", tool: "Edit", summary: "Edit src/main.rs", project: null, account: "work", at: Date.now() };
  const s = await render(h(InboxPage), inbox({ agent_permissions: [perm], agent_permission_decide: null, settings_set: null }));
  await s.click("Deny");
  assert.deepEqual(s.sent("agent_permission_decide").map((c) => c.args), [{ id: "p2", allow: false }]);
  const toggle = [...s.host.querySelectorAll("input[type=checkbox]")].find((i) => i.parentElement.textContent.includes("Approve from Omnex"));
  assert.ok(toggle && !toggle.checked);
  await React.act(async () => toggle.click());
  await s.settle();
  assert.deepEqual(s.sent("settings_set").map((c) => c.args), [{ key: "device.remoteApproval", value: "1" }]);
  await s.unmount();
});

test("approvals: a task waiting for approval is approved or declined", async () => {
  const { InboxPage } = await load("src/pages/InboxPage.tsx");
  const task = { id: "t1", title: "Nightly report", providerId: "claude-cli", model: "sonnet", state: "blocked", approved: false, statusNote: "Waiting for your approval (dry run off)" };
  const s = await render(h(InboxPage), inbox({ task_list: [task], task_action: task }));
  assert.match(s.text(), /Waiting on you \(1\)/);
  assert.match(s.text(), /Nightly report/);
  await s.click("Approve");
  await s.click("Decline");
  assert.deepEqual(s.sent("task_action").map((c) => c.args), [{ id: "t1", action: "approve" }, { id: "t1", action: "cancel" }]);
  await s.unmount();
});

// ---------- Library ----------

test("Library: On this PC lists the downloaded archives and deletes one", async () => {
  const { LibraryPage } = await load("src/pages/LibraryPage.tsx");
  let owned = [{ file: "archlinux_en_all_nopic.zim", bytes: 30_000_000 }];
  const s = await render(h(LibraryPage), {
    library_shelf: () => ({ folder: "G:\\Library", free: 500_000_000_000, owned, jobs: [] }),
    library_filters: { categories: [], languages: [] },
    library_browse: { total: 0, start: 0, items: [] },
    library_reader_status: { installed: false, added: false, version: "3.5.2", uv: true },
    library_delete: () => {
      owned = [];
      return null;
    },
  });
  await s.click("On this PC");
  assert.match(s.text(), /archlinux en all nopic/);
  assert.match(s.text(), /30 MB/);
  await s.click("Delete");
  assert.deepEqual(s.sent("library_delete").map((c) => c.args), [{ file: "archlinux_en_all_nopic.zim" }]);
  assert.match(s.text(), /Nothing here yet/);
  await s.unmount();
});

test("Library: the offline catalog lists books and downloads one", async () => {
  const { LibraryPage } = await load("src/pages/LibraryPage.tsx");
  const book = (id, file, title) => ({ id, title, summary: `${title} offline`, languages: ["eng"], name: id, flavour: "nopic", category: "wikipedia", articles: 1234, media: 0, publisher: "Kiwix", issued: "2026-10-01", bytes: 2_500_000_000, meta4: `https://x/${file}.meta4`, file, icon: "", searchable: true });
  const s = await render(h(LibraryPage), {
    library_shelf: { folder: "G:\\Library", free: null, owned: [{ file: "have.zim", bytes: 1 }], jobs: [] },
    library_filters: { categories: [], languages: [] },
    library_browse: { total: 2, start: 0, items: [book("a", "simple.zim", "Simple Wikipedia"), book("b", "have.zim", "Owned Book")] },
    library_download: null,
  });
  await s.settle(400); // the search waits 350 ms after the last keystroke
  assert.match(s.text(), /2 found/);
  assert.match(s.text(), /Simple Wikipedia/);
  assert.match(s.text(), /2\.5 GB · Text only · 2026-10/);
  assert.match(s.text(), /✓ On this PC/, "a book already downloaded says so");
  await s.click("Download");
  const sent = s.sent("library_download");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].args.book.file, "simple.zim");
  await s.unmount();
});

// ---------- Improve ----------

const tally = (tests, fixed, broke, same) => ({ tests, fixed, broke, same, nowMs: 0, newMs: 0 });
const change = (over) => ({ id: "c", track: "speed", title: "Change", before: "old", after: "new", state: "live", why: "", createdAt: 1, proof: { practice: tally(20, 7, 0, 13), hidden: tally(0, 0, 0, 0) }, ...over });
const improve = (over = {}) => ({ running: false, working: "", since: 0, rounds: 0, tests: 0, reserve: 30, areas: [], waiting: [], changes: [], ...over });

test("Improve: a change waiting for you shows its proof and takes Approve or Reject", async () => {
  const { ImprovePage } = await load("src/pages/ImprovePage.tsx");
  const w = change({ id: "w1", track: "code", title: "Shorter system prompt", state: "waiting" });
  const s = await render(h(ImprovePage), { improve_status: improve({ waiting: [w] }), improve_change_decide: null });
  assert.match(s.text(), /Waiting for you/);
  assert.match(s.text(), /Practice \(20 tests\): 7 better, 0 worse, 13 same/);
  await s.click("Approve");
  await s.click("Reject");
  assert.deepEqual(s.sent("improve_change_decide").map((c) => c.args), [{ id: "w1", ok: true }, { id: "w1", ok: false }]);
  await s.unmount();
});

test("Improve: Start runs the loop, and only the newest change in use can be undone", async () => {
  const { ImprovePage } = await load("src/pages/ImprovePage.tsx");
  const newer = change({ id: "n", title: "Bigger batch", createdAt: 2 });
  const older = change({ id: "o", title: "More threads", createdAt: 1 });
  const s = await render(h(ImprovePage), { improve_status: improve({ changes: [newer, older] }), improve_start: null, improve_change_undo: null });
  const undos = s.buttons().filter((b) => b.textContent.trim() === "Undo");
  assert.equal(undos.length, 2);
  assert.equal(undos[0].disabled, false, "the newest change can be undone");
  assert.equal(undos[1].disabled, true, "an older one waits for the newer one");
  assert.equal(undos[1].title, "Undo “Bigger batch” first.");
  await s.click(undos[0]);
  assert.deepEqual(s.sent("improve_change_undo").map((c) => c.args), [{ id: "n" }]);
  await s.click("Start improving");
  assert.equal(s.sent("improve_start").length, 1);
  await s.unmount();
});
