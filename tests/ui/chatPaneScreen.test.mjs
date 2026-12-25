// N200: the chat pane on a real page, so splitting ChatPane.tsx into ./chatpane/ can be checked against the
// same behavior: the header, the message list, the composer, sending, slash commands, editing and stopping.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";
import { mockWindows } from "@tauri-apps/api/mocks";

const h = React.createElement;
after(close);
// The pane sends page events (new CustomEvent); they must be the page's own kind, not Node's.
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

/** The pane listens for files dropped on its window, so the test page needs a current window. */
function InWindow({ children }) {
  mockWindows("main");
  return children;
}

const conv = {
  id: "c1", projectId: "p1", title: "Trip plans", providerId: "mock", model: "mock-claude-style",
  createdAt: 1, updatedAt: 2, messageCount: 2,
};
const msg = (id, role, content, extra = {}) => ({
  id, conversationId: "c1", role, content, status: "complete", error: null, providerId: role === "assistant" ? "mock" : null,
  model: role === "assistant" ? "mock-claude-style" : null, createdAt: Date.now(), inputTokens: null, outputTokens: null,
  costUsd: null, attachments: [], ...extra,
});
const preflight = {
  providerLabel: "Mock", kind: "mock", model: "mock-claude-style", estInputTokens: 120, estCostUsd: null, priceKnown: false,
  budget: {}, findings: [], blocked: null, needsConsent: false, warnings: [],
  context: { contextTokens: 200000, messagesSent: 2, messagesDropped: 0 },
};

/** Replies for every command the pane asks for when it opens. */
function answers(extra = {}) {
  let history = [msg("m1", "user", "Where should we go?"), msg("m2", "assistant", "Try **Lisbon** in spring.")];
  return {
    settings_get_all: {},
    conversation_messages: () => history,
    message_versions: [],
    persona_list: [],
    persona_assigned: null,
    score_votes: {},
    actions_list: [],
    handoff_list: { items: [] },
    model_hints: [],
    chat_preflight: preflight,
    chat_send: (a) => {
      const user = msg("m3", "user", a.content);
      const answer = msg("m4", "assistant", `You said: ${a.content}`);
      history = [...history, user, answer];
      return { streamId: "s1", before: [user], assistantMessage: answer };
    },
    ...extra,
  };
}

/** Types into the message box the way a person does (React reads the input event). */
async function type(s, text) {
  const box = s.host.querySelector('textarea[aria-label="Message"]');
  assert.ok(box, "the message box is there");
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set.call(box, text);
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  return box;
}

async function pane(extra) {
  const { ChatPane } = await load("src/components/ChatPane.tsx");
  const props = { conversationId: "c1", conversations: [conv], focused: true, label: "", onFocus: () => {}, onSelect: () => {} };
  return render(h(InWindow, null, h(ChatPane, props)), answers(extra));
}

test("an open chat shows its title, model, messages and the composer", async () => {
  const s = await pane();
  const t = s.text();
  assert.match(t, /Trip plans/);
  assert.match(t, /✦ mock-claude-style/);
  assert.match(t, /Where should we go\?/);
  assert.match(t, /Try Lisbon in spring\./);
  assert.equal(s.host.querySelector(".msg-assistant strong")?.textContent, "Lisbon", "answers are drawn as Markdown");
  assert.ok(s.button("↻ Retry"), "the last answer can be retried");
  assert.ok(s.button("✎ Edit"), "your message can be edited");
  assert.ok(s.host.querySelector('textarea[aria-label="Message"]'));
  assert.deepEqual(s.sent("conversation_messages").map((c) => c.args), [{ id: "c1" }]);
  await s.unmount();
});

test("Send runs the preflight, sends the message with the chat's model and shows the answer", async () => {
  const s = await pane();
  const box = await type(s, "Book a hotel");
  await s.click(s.host.querySelector(".btn-primary .send-label").closest("button"));
  await s.settle(10);
  const sent = s.sent("chat_send").map((c) => c.args);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].conversationId, "c1");
  assert.equal(sent[0].providerId, "mock");
  assert.equal(sent[0].model, "mock-claude-style");
  assert.equal(sent[0].content, "Book a hotel");
  assert.equal(sent[0].web, false);
  assert.equal(s.sent("chat_preflight").length, 1, "the privacy check ran first");
  assert.match(s.text(), /You said: Book a hotel/);
  assert.equal(box.value, "", "the message box is cleared");
  assert.match(s.text(), /context ~/, "the context meter shows after a send");
  await s.unmount();
});

test("a slash command changes the composer instead of asking the AI", async () => {
  const s = await pane();
  await type(s, "/web flights to Lisbon");
  await s.click(s.host.querySelector(".btn-primary .send-label").closest("button"));
  await s.settle(10);
  assert.deepEqual(s.sent("chat_send"), [], "nothing was sent");
  assert.equal(s.host.querySelector('textarea[aria-label="Message"]').value, "flights to Lisbon");
  assert.ok(s.host.querySelector('button[aria-label="Web research"][aria-pressed="true"]'), "web research is on");
  await s.unmount();
});

test("Edit opens the message in an edit box and Cancel closes it", async () => {
  const s = await pane();
  await s.click("✎ Edit");
  const edit = s.host.querySelector('textarea[aria-label="Edit message"]');
  assert.ok(edit, "the edit box opened");
  assert.equal(edit.value, "Where should we go?");
  await s.click("Cancel");
  assert.equal(s.host.querySelector('textarea[aria-label="Edit message"]'), null);
  await s.unmount();
});

test("a new chat shows the greeting and starts empty", async () => {
  const { ChatPane } = await load("src/components/ChatPane.tsx");
  const props = { conversationId: null, conversations: [], focused: true, label: "", onFocus: () => {}, onSelect: () => {} };
  const s = await render(h(InWindow, null, h(ChatPane, props)), answers());
  assert.match(s.text(), /New chat/);
  assert.match(s.text(), /What should we work on today\?/);
  assert.deepEqual(s.sent("conversation_messages"), [], "no history is loaded for a new chat");
  await s.unmount();
});

test("Retry asks again with the chat's model and swaps in the new answer", async () => {
  const answer = msg("m5", "assistant", "Try Porto instead.");
  const s = await pane({ chat_regenerate: { streamId: "s2", before: [], assistantMessage: answer } });
  await s.click("↻ Retry");
  await s.settle(10);
  const asked = s.sent("chat_regenerate").map((c) => c.args);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].conversationId, "c1");
  assert.equal(asked[0].model, "mock-claude-style");
  assert.match(s.text(), /Try Porto instead\./);
  assert.doesNotMatch(s.text(), /Try Lisbon in spring\./, "the old answer is replaced");
  await s.unmount();
});
