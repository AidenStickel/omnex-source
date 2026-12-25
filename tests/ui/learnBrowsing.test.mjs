// 5.14 (N189) Learn from my browsing: the extension's skip rules and reading timer (extension/lib/learn.js,
// run with fakes: no browser), and the switch, scope and Forget labels. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { learnedSummary, siteHost } from "../../src/lib/chrome.ts";

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

/** Loads the content-script file the way the browser does: a plain script on its own global. */
function loadLearn() {
  const box = { URL };
  vm.createContext(box);
  vm.runInContext(read("extension/lib/learn.js"), box);
  return box.OmnexLearn;
}

const L = loadLearn();
const never = { hosts: ["claude.ai", "mail.google.com", "slack.com"], words: ["everbetter"] };
const base = { on: true, incognito: false, url: "https://v2.tauri.app/start/", scope: "all", sites: [], blockedSites: ["mine.example"], never, secretFields: false };

test("every skip rule in the browser", () => {
  assert.equal(L.skipReason(base), "");
  assert.match(L.skipReason({ ...base, on: false }), /off/);
  assert.match(L.skipReason({ ...base, incognito: true }), /private window/);
  assert.match(L.skipReason({ ...base, secretFields: true }), /password or card/);
  for (const url of ["chrome://settings", "file:///C:/a.html", "http://localhost:1420/", "http://192.168.1.9/", "https://app.localhost/"]) {
    assert.notEqual(L.skipReason({ ...base, url }), "", url);
  }
  assert.match(L.skipReason({ ...base, url: "https://www.mine.example/x" }), /blocked/);
  for (const url of ["https://claude.ai/chat/1", "https://mail.google.com/mail/u/0", "https://acme.slack.com/a", "https://app.everbetter.com/p"]) {
    assert.match(L.skipReason({ ...base, url }), /private kind/, url);
  }
  const listed = { ...base, scope: "listed", sites: ["tauri.app", "https://docs.rs/"] };
  assert.equal(L.skipReason(listed), "");
  assert.equal(L.skipReason({ ...listed, url: "https://docs.rs/serde" }), "");
  assert.match(L.skipReason({ ...listed, url: "https://faketauri.app/" }), /not on your list/);
  assert.match(L.skipReason({ ...base, scope: undefined }), /not on your list/, "only listed sites unless the owner picks every site");
});

test("a page is sent once, after 30 seconds of reading", () => {
  const r = L.createReader();
  const url = "https://v2.tauri.app/start/";
  const at = (s, visible = true, u = url, on = true) => r.step({ now: s * 1000, visible, url: u, on });
  assert.equal(at(0), "");
  assert.equal(at(20), "");
  assert.equal(at(25, false), "", "hidden time doesn't count");
  assert.equal(at(200, false), "");
  assert.equal(at(205), "");
  assert.equal(at(214), "");
  assert.equal(at(216), "send", "20 + 11 visible seconds");
  assert.equal(at(300), "", "only once per page");
  assert.equal(at(301, true, `${url}#install`), "", "the same page scrolled to a heading");
});

test("a page that changes while you read starts the count again", () => {
  const r = L.createReader();
  const at = (s, u) => r.step({ now: s * 1000, visible: true, url: u, on: true });
  at(0, "https://react.dev/learn");
  assert.equal(at(25, "https://react.dev/learn"), "");
  assert.equal(at(31, "https://react.dev/reference"), "", "a link inside the app: a new page, nothing sent for the old one");
  assert.equal(at(55, "https://react.dev/reference"), "");
  assert.equal(at(62, "https://react.dev/reference"), "send");
});

test("the switch turned off mid-page sends nothing, and on again needs 30 more seconds", () => {
  const r = L.createReader();
  const url = "https://docs.rs/serde";
  const at = (s, on) => r.step({ now: s * 1000, visible: true, url, on });
  at(0, true);
  assert.equal(at(25, true), "");
  assert.equal(at(31, false), "", "switched off at 31 seconds");
  assert.equal(at(40, false), "");
  assert.equal(at(41, true), "", "on again: the count starts over");
  assert.equal(at(60, true), "");
  assert.equal(at(72, true), "send");
});

test("the main text comes from the article, else the whole page", () => {
  const long = "Tauri commands are Rust functions the window can call. ".repeat(10);
  const doc = (article, body) => ({ querySelector: (s) => (s === "article" && article ? { innerText: article } : null), body: { innerText: body } });
  assert.equal(L.mainText(doc(long, `Menu\n${long}\nFooter`)), long.trim());
  assert.equal(L.mainText(doc("Short teaser", "Menu\n\n\n\nAll the text")), "Menu\n\nAll the text");
  assert.equal(L.mainText(doc(null, long), 40).length, 40);
});

test("sites typed by the owner and the learned-pages line", () => {
  assert.equal(siteHost(" https://www.Docs.rs/serde "), "docs.rs");
  assert.equal(siteHost("tauri.app"), "tauri.app");
  assert.equal(siteHost("   "), "");
  const page = (host) => ({ id: host, title: "", url: `https://${host}/`, host, at: 0 });
  assert.equal(learnedSummary([]), "No pages learned yet.");
  assert.equal(learnedSummary([page("a.dev"), page("a.dev"), page("b.dev")]), "3 pages from 2 sites");
  assert.equal(learnedSummary([page("a.dev")]), "1 page from 1 site");
});

test("the extension wires it up: content script order, the bridge method, the dot and Forget", () => {
  const manifest = JSON.parse(read("extension/manifest.json"));
  const main = manifest.content_scripts.find((c) => c.js.includes("content.js"));
  assert.deepEqual(main.js, ["lib/learn.js", "content.js"], "the rules load first");
  assert.notEqual(manifest.version, "5.12.0", "the extension version went up so browsers reload it");
  assert.equal(manifest.incognito, undefined, "no split or incognito-only mode");
  const content = read("extension/content.js");
  assert.match(content, /inIncognitoContext/);
  assert.match(content, /call\('learn\.page'/);
  const sw = read("extension/sw.js");
  assert.match(sw, /'save\.page', 'learn\.page',/, "pages may send learn.page");
  assert.match(sw, /sender\.tab\.incognito/, "private windows are refused again in the worker");
  assert.match(sw, /learnPages\) return \{ saved: 'skipped'/, "the switch is checked again in the worker");
  assert.match(sw, /'Forget this page'/);
  const panel = read("extension/sidepanel.js");
  for (const label of ["Learn from pages I read", "Only sites I list", "Every site except blocked ones", "Forget this page", "Forget today", "Forget everything", "Forget this site"]) {
    assert.ok(panel.includes(label), `side panel: ${label}`);
  }
  const page = read("src/pages/BrowserPage.tsx");
  for (const label of ["Learn from pages I read", "Only sites I list", "Every site except blocked ones", "Forget this page", "Forget this site", "Forget today", "Forget everything"]) {
    assert.ok(page.includes(label), `Browser page: ${label}`);
  }
});
