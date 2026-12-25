// "Are you sure?" on real screens: a guarded action runs only after a real yes. The confirm below copies what
// Tauri's dialog plugin puts on the page (an async function that resolves once the person answers).
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

/** Tauri 2's window.confirm: async, true only when the person pressed OK. */
function tauriConfirm(answer) {
  const asked = [];
  window.confirm = async (message) => {
    asked.push(String(message));
    await new Promise((r) => setTimeout(r, 5));
    return "Ok" === (answer ? "Ok" : "Cancel");
  };
  return asked;
}
after(() => { window.confirm = () => true; });

const shelf = () => {
  let owned = [{ file: "archlinux_en_all_nopic.zim", bytes: 30_000_000 }];
  return {
    library_shelf: () => ({ folder: "G:\\Library", free: 500_000_000_000, owned, jobs: [] }),
    library_filters: { categories: [], languages: [] },
    library_browse: { total: 0, start: 0, items: [] },
    library_reader_status: { installed: false, added: false, version: "3.5.2", uv: true },
    library_delete: () => {
      owned = [];
      return null;
    },
  };
};

test("Library: Cancel on 'Delete … from this PC?' keeps the archive", async () => {
  const { LibraryPage } = await load("src/pages/LibraryPage.tsx");
  const asked = tauriConfirm(false);
  const s = await render(h(LibraryPage), shelf());
  await s.click("On this PC");
  await s.click("Delete");
  await s.settle(20);
  assert.equal(asked.length, 1, "the question was asked");
  assert.match(asked[0], /from this PC\? You can download it again later\./);
  assert.deepEqual(s.sent("library_delete"), [], "nothing is deleted after Cancel");
  assert.match(s.text(), /archlinux en all nopic/);
  await s.unmount();
});

test("Library: OK on 'Delete … from this PC?' deletes the archive", async () => {
  const { LibraryPage } = await load("src/pages/LibraryPage.tsx");
  tauriConfirm(true);
  const s = await render(h(LibraryPage), shelf());
  await s.click("On this PC");
  await s.click("Delete");
  await s.settle(20);
  assert.deepEqual(s.sent("library_delete").map((c) => c.args), [{ file: "archlinux_en_all_nopic.zim" }]);
  await s.unmount();
});

const tray = () => ({
  agents_live: [],
  notifications_unread: 0,
  settings_get_all: { "automation.enabled": "1" },
  automation_emergency_stop: null,
});

test("Tray: Cancel on Emergency stop stops nothing", async () => {
  const { TrayPopover } = await load("src/components/Windows59.tsx");
  const asked = tauriConfirm(false);
  const s = await render(h(TrayPopover), tray());
  await s.click("Emergency stop");
  await s.settle(20);
  assert.deepEqual(asked, ["Stop every running AI task and pause automation?"]);
  assert.deepEqual(s.sent("automation_emergency_stop"), [], "a Cancel never stops the agents");
  await s.unmount();
});

test("Tray: OK on Emergency stop stops every task", async () => {
  const { TrayPopover } = await load("src/components/Windows59.tsx");
  tauriConfirm(true);
  const s = await render(h(TrayPopover), tray());
  await s.click("Emergency stop");
  await s.settle(20);
  assert.equal(s.sent("automation_emergency_stop").length, 1);
  await s.unmount();
});

test("a refused dialog (no permission) counts as Cancel", async () => {
  const { TrayPopover } = await load("src/components/Windows59.tsx");
  window.confirm = async () => { throw new Error("dialog.message not allowed"); };
  const s = await render(h(TrayPopover), tray());
  await s.click("Emergency stop");
  await s.settle(20);
  assert.deepEqual(s.sent("automation_emergency_stop"), []);
  await s.unmount();
});
