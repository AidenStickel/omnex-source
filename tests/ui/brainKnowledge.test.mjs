// Argus JARVIS brain, Task 4: knowledge from the owner's own stuff and the offline Wikipedia (the Rust readers are
// mocked here; src-tauri/src/argus_talk/know.rs has the file and tiny-ZIM tests).
// Run: node --test tests/ui/brainKnowledge.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { byMeaning, knowledgeExt, searchMyStuff, wikiLookup } from "../../src/lib/argus/brain/knowledge.ts";

function deps(o = {}) {
  const calls = [];
  const answers = {
    search_everything: { hits: [{ kind: "note", title: "GPU <b>notes</b>", snippet: "The <b>GPU</b> runs hot above 80 C." }, { kind: "chat", title: "Shopping", snippet: "Buy a new fan." }] },
    argus_know_search: [{ title: "roveplay/README.md", path: "N:\\x\\roveplay\\README.md", text: "The save system writes one JSON file per slot." }],
    argus_wiki: ({ path, topic }) => (path === "missing.zim" ? [] : [{ title: "Eiffel Tower", path: "Eiffel_Tower", text: `The Eiffel Tower is in Paris. It is 330 metres tall. It opened in 1889. (${topic})` }]),
    ...o.answers,
  };
  return {
    calls,
    d: {
      call: async (cmd, args) => (calls.push({ cmd, args }), typeof answers[cmd] === "function" ? answers[cmd](args) : answers[cmd]),
      embed: o.embed,
      zim: o.zim ?? "G:\\lib\\wiki.zim",
      folders: o.folders ?? ["Documents", "N:\\CodingStuff"],
      ms: 200,
    },
  };
}

test("search my stuff: Omnex's notes and chats plus the owner's folders, each with its source", async () => {
  const { d, calls } = deps();
  const r = await searchMyStuff({ query: "gpu heat" }, d);
  assert.ok(r.ok);
  assert.match(r.say, /\[Notes\] GPU notes: The GPU runs hot/);
  assert.match(r.say, /\[File N:\\x\\roveplay\\README.md\]/);
  assert.ok(!/<b>/.test(r.say), "no markup");
  assert.equal(r.panel.title, "Answers");
  assert.ok(r.panel.lines.some((l) => /\(Notes\)/.test(l)));
  assert.deepEqual(calls.find((c) => c.cmd === "argus_know_search").args.folders, ["Documents", "N:\\CodingStuff"]);
  const none = deps({ answers: { search_everything: { hits: [] }, argus_know_search: [] } });
  assert.match((await searchMyStuff({ query: "zebra" }, none.d)).say, /Nothing about “zebra”/);
});

test("by meaning: the closest passage goes first when the meaning model answers; unchanged when it doesn't", async () => {
  const found = [{ title: "a", text: "fans", source: "Notes" }, { title: "b", text: "save system", source: "File" }];
  const embed = async (texts) => texts.map((t, i) => (i === 0 ? [1, 0] : /save/.test(t) ? [0.9, 0.1] : [0, 1]));
  assert.deepEqual((await byMeaning("how do saves work", found, embed)).map((f) => f.title), ["b", "a"]);
  assert.deepEqual((await byMeaning("x", found, async () => null)).map((f) => f.title), ["a", "b"]);
  assert.deepEqual((await byMeaning("x", found, () => new Promise(() => {}), 50)).map((f) => f.title), ["a", "b"], "a slow meaning model is not waited for");
});

test("wiki lookup: the set archive, the source on the Answers panel; the Library folder when the archive is gone", async () => {
  const { d, calls } = deps();
  const r = await wikiLookup({ topic: "Eiffel Tower" }, d);
  assert.ok(r.ok);
  assert.match(r.say, /^\[Offline Wikipedia\] Eiffel Tower: The Eiffel Tower is in Paris/);
  assert.equal(r.panel.source, "Offline Wikipedia: Eiffel Tower");
  assert.equal(r.panel.lines[0], "The Eiffel Tower is in Paris. It is 330 metres tall.");
  assert.equal(calls[0].args.path, "G:\\lib\\wiki.zim");
  const gone = deps({ zim: "missing.zim" });
  const r2 = await wikiLookup({ topic: "Eiffel Tower" }, gone.d);
  assert.ok(r2.ok);
  assert.deepEqual(gone.calls.map((c) => c.args.path), ["missing.zim", null]);
  const nothing = deps({ answers: { argus_wiki: [] } });
  assert.equal((await wikiLookup({ topic: "Qwxyz" }, nothing.d)).ok, false);
});

test("the driver's helpers are the two abilities' names", () => {
  const ext = knowledgeExt(deps().d);
  assert.deepEqual(Object.keys(ext).sort(), ["search_my_stuff", "wiki_lookup"]);
});
