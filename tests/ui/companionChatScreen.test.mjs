// Companion Part 1d in a fake page: the companion's chat page (AI Chat's pane with the companion beside it),
// @mentions and private mode on a real send, /commands, "remember this", a request from the desktop companion's
// box landing in the same thread, and the Companion page's Chat tab and "Ask … anything" line.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";
import { mockWindows } from "@tauri-apps/api/mocks";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

function InWindow({ children }) {
  mockWindows("main");
  return children;
}

const conv = { id: "c1", projectId: "default", title: "Companion chat", providerId: "lmstudio", model: "qwen3-8b", createdAt: 1, updatedAt: 2, messageCount: 2, tags: ["Companion"] };
const msg = (id, role, content, extra = {}) => ({
  id, conversationId: "c1", role, content, status: "complete", error: null, providerId: role === "assistant" ? "lmstudio" : null,
  model: role === "assistant" ? "qwen3-8b" : null, createdAt: Date.now(), inputTokens: 40, outputTokens: 60, costUsd: null, attachments: [], ...extra,
});
const preflight = {
  providerLabel: "LM Studio", kind: "local", model: "qwen3-8b", estInputTokens: 120, estCostUsd: null, priceKnown: false,
  budget: {}, findings: [], blocked: null, needsConsent: false, warnings: [], context: { contextTokens: 32000, messagesSent: 2, messagesDropped: 0 },
};
const status = (id, kind) => ({ id, label: id, kind, endpoint: "", defaultEndpoint: "", needsKey: false, hasKey: true, available: true, detail: "", blockedByOffline: false });

function fakes(init = {}) {
  const store = { "companion.on": "1", "companion.character": "crt", "companion.chat.thread": "c1", "companion.chat.last": "lmstudio::qwen3-8b", "device.voice.localModel": "lmstudio::qwen3-8b", "companion.chat.planSecs": "0", ...init };
  let history = [msg("m1", "user", "Hi"), msg("m2", "assistant", "Hello! **Ready.**")];
  const answers = {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    conversation_list: () => [conv],
    conversation_messages: () => history,
    message_versions: [],
    persona_list: [],
    persona_assigned: null,
    score_votes: {},
    actions_list: [],
    handoff_list: { items: [] },
    model_hints: [],
    usage_meter: [],
    library_shelf: { folder: "", free: null, owned: [{ file: "wikipedia_en_top_2026-11.zim", bytes: 5 }], jobs: [] },
    code_call: { envs: [], sessions: [], detected: [], added: [], accounts: [], agents: { claude: true, codex: true }, settings: {}, device: "pc" },
    provider_status_list: [status("lmstudio", "local"), status("claude-cli", "cloud")],
    provider_models: ({ providerId }) => [{ id: providerId === "claude-cli" ? "claude-sonnet-4-5" : "qwen3-8b", label: "m", contextTokens: 32000, cloud: providerId === "claude-cli" }],
    chat_preflight: preflight,
    chat_send: (a) => {
      const user = msg(`u${history.length}`, "user", a.content);
      const answer = msg(`a${history.length}`, "assistant", `Answer to: ${a.content}`, { providerId: a.providerId, model: a.model });
      history = [...history, user, answer];
      // The answer ends (the pane is free for the next message), as the real stream's last event does.
      setTimeout(() => a.onEvent?.onmessage?.({ event: "finished", data: { status: "complete", error: null, usage: null } }), 0);
      return { streamId: "s1", before: [user], assistantMessage: answer, library: [] };
    },
    memory_save: ({ content }) => ({ id: "mem1", projectId: null, kind: "fact", content, access: "all", source: "companion", createdAt: 1, updatedAt: 1 }),
    conversation_organize: null,
  };
  return { store, answers };
}

async function type(s, text) {
  const box = s.host.querySelector('textarea[aria-label="Message"]');
  assert.ok(box, "the message box is there");
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(box, text);
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
const sendBtn = (s) => s.host.querySelector(".btn-primary .send-label").closest("button");

async function page(init) {
  const f = fakes(init);
  const { CompanionChatPage } = await load("src/pages/CompanionChatPage.tsx");
  const s = await render(h(InWindow, null, h(CompanionChatPage)), f.answers);
  await settleUntil(() => s.text().includes("Companion chat") && s.host.querySelector('textarea[aria-label="Message"]'));
  return { s, f };
}

test("the chat page: AI Chat's pane with the companion beside it", async () => {
  const { s, f } = await page();
  const t = s.text();
  assert.match(t, /Chat with CRT Bot/);
  assert.match(t, /Hi! What are we doing today\?/);
  assert.match(t, /Home AI \(qwen3-8b\)/);
  assert.ok(s.host.querySelector("canvas.cc-sprite"), "the live mini sprite is drawn");
  assert.match(t, /Hello! Ready\./, "the thread's rich answer");
  assert.match(t, /Home AI \(qwen3-8b\) · \d/, "the line under the answer");
  assert.match(t, /New offline knowledge: wikipedia en top 2026-11/);
  assert.match(t, /\/standup/);
  for (const b of ["■ Stop", "🎙 Talk", "🖥 Use my screen", "🔒 Private", "⇄ Compare with Claude"]) assert.ok(s.button(b));
  await s.click("All of it");
  assert.equal(f.store["companion.chat.knowledge"], "all");
  assert.match(f.store["companion.chat.known"], /wikipedia_en_top/);
  await s.unmount();
});

test("@claude routes one message to Claude; private mode blocks it", async () => {
  const { s, f } = await page();
  await type(s, "@claude what's a monad?");
  await s.click(sendBtn(s));
  await settleUntil(() => s.sent("chat_send").length > 0);
  const sent = s.sent("chat_send")[0].args;
  assert.equal(sent.providerId, "claude-cli");
  assert.equal(sent.content, "what's a monad?");
  await settleUntil(() => s.text().includes("Answer to: what's a monad?"));
  assert.match(s.text(), /Asked Claude for this one message/);
  // One message only: the next one goes back to the AI in use (the home AI here).
  await settle(30);
  await type(s, "and a functor?");
  await s.click(sendBtn(s));
  await settleUntil(() => s.sent("chat_send").length > 1);
  assert.equal(s.sent("chat_send")[1].args.providerId, "lmstudio");
  await settleUntil(() => s.text().includes("Answer to: and a functor?"));

  await s.click("🔒 Private");
  assert.equal(f.store["companion.chat.private"], "1");
  await settle(10);
  await type(s, "@claude hi");
  await s.click(sendBtn(s));
  await settleUntil(() => s.text().includes("Private mode is on"));
  assert.equal(s.sent("chat_send").length, 2, "nothing went to the cloud");
  await s.unmount();
});

test("/commands expand, “remember this” saves to memory, the default AI is the last one used", async () => {
  const { s, f } = await page();
  await type(s, "/standup");
  await s.click(sendBtn(s));
  await settleUntil(() => s.sent("chat_send").length > 0);
  const a = s.sent("chat_send")[0].args;
  assert.match(a.content, /^Write my standup/);
  assert.equal(`${a.providerId}::${a.model}`, f.store["companion.chat.last"]);
  await settleUntil(() => s.text().includes("Answer to: Write my standup"));
  await settle(20);
  await type(s, "remember that I like green tea");
  await s.click(sendBtn(s));
  await settleUntil(() => s.sent("memory_save").length > 0);
  assert.equal(s.sent("memory_save")[0].args.content, "I like green tea");
  assert.equal(s.sent("chat_send").length, 1, "remembering doesn't ask the AI");
  await settleUntil(() => s.text().includes("Saved to memory"));
  await s.unmount();
});

test("one thread: the desktop companion's box and a spoken request land in this chat", async () => {
  const { s } = await page();
  const { hub } = await load("src/lib/companion/chat/hub.ts");
  assert.equal(hub.attached, true);
  await React.act(async () => hub.typed("what's the capital of France", "desktop"));
  await settleUntil(() => s.sent("chat_send").length > 0);
  assert.equal(s.sent("chat_send")[0].args.content, "what's the capital of France");
  assert.equal(s.sent("chat_send")[0].args.conversationId, "c1");
  await settleUntil(() => s.text().includes("Answer to: what's the capital of France"));
  await settle(50);
  await React.act(async () => hub.voice({ op: "send", text: "and of Spain?" }));
  await settleUntil(() => s.sent("chat_send").length > 1);
  const v = s.sent("chat_send")[1].args;
  assert.equal(v.content, "and of Spain?");
  assert.equal(v.conversationId, "c1");
  await s.unmount();
  assert.equal(hub.attached, false);
});

test("voice control's chat steps go to the companion's thread while it's on (AI Chat never sees them)", async () => {
  const f = fakes();
  const s = await render(h("div"), f.answers);
  const { hub } = await load("src/lib/companion/chat/hub.ts");
  const { startLink, stopLink } = await load("src/lib/companion/chat/link.ts");
  const got = [];
  const view = { voice: (op) => got.push(op.op + ":" + (op.text ?? "")), typed: () => {} };
  hub.attach(view);
  let aiChat = 0;
  const pane = () => aiChat++;
  window.addEventListener("omnex:voice-chat", pane);
  window.dispatchEvent(new CustomEvent("omnex:voice-chat", { detail: { op: "send", text: "before" } }));
  assert.equal(aiChat, 1, "companion off: AI Chat gets it");
  startLink();
  await settle(10);
  window.dispatchEvent(new CustomEvent("omnex:voice-chat", { detail: { op: "send", text: "tell me a joke" } }));
  assert.deepEqual(got, ["send:tell me a joke"]);
  assert.equal(aiChat, 1, "AI Chat's listener never ran");
  stopLink();
  window.dispatchEvent(new CustomEvent("omnex:voice-chat", { detail: { op: "send", text: "after" } }));
  assert.equal(aiChat, 2);
  assert.equal(got.length, 1);
  window.removeEventListener("omnex:voice-chat", pane);
  hub.detach(view);
  await s.unmount();
});

test("Companion page: the Chat tab and the “Ask … anything” line under the live preview", async () => {
  const f = fakes();
  const { CompanionPage } = await load("src/pages/CompanionPage.tsx");
  const { hub } = await load("src/lib/companion/chat/hub.ts");
  const got = [];
  const view = { voice: () => {}, typed: (text, source) => got.push([source, text]) };
  hub.attach(view);
  const s = await render(h(InWindow, null, h(CompanionPage)), { ...f.answers, companion_show: null });
  await settle(20);
  const box = s.host.querySelector('input[aria-label^="Ask "]');
  assert.ok(box, "the Ask line is there");
  assert.match(box.getAttribute("placeholder"), /^Ask .+ anything…$/);
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(box, "summarize my day");
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await s.click("Ask");
  await settleUntil(() => got.length > 0);
  assert.deepEqual(got, [["home", "summarize my day"]]);
  hub.detach(view);
  await s.click("Chat");
  await settleUntil(() => s.text().includes("Chat with"), 5000);
  assert.match(s.text(), /Chat with .+ · one chat for everything/);
  assert.ok(s.host.querySelector('textarea[aria-label="Message"]'), "the chat's message box");
  await s.click("Home");
  assert.ok(s.host.querySelector('input[aria-label^="Ask "]'));
  await s.unmount();
});
