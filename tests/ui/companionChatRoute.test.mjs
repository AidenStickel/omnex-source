// Companion Part 1d (the companion's chat page): where one message goes. @mentions route a single message, the
// default AI is the one in use, else the last one used, else the home AI; private mode keeps everything on the home
// AI; coding requests go to a Code session (or ask first). Also its light personality lines and the smart chips.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultKey, isCodingRequest, isLocalKey, parseMention, pickCloud, projectIn, route } from "../../src/lib/companion/chat/route.ts";
import { chips, chipText, hello, onIt } from "../../src/lib/companion/chat/talk.ts";

const HOME = "lmstudio::qwen3-8b";
const CLAUDE = "claude-cli::claude-sonnet-4-5";
const GPT = "codex-cli::gpt-5";
const base = { typed: true, privateMode: false, current: null, last: null, keys: { home: HOME, claude: CLAUDE, chatgpt: GPT }, coding: "session", projects: ["Omnex", "RovePlay"] };
const r = (text, o = {}) => route({ ...base, ...o, text });

test("@mentions: parsed anywhere after a space, never inside an e-mail", () => {
  assert.deepEqual(parseMention("@claude fix this"), { mention: "claude", rest: "fix this" });
  assert.deepEqual(parseMention("summarize this @home"), { mention: "home", rest: "summarize this" });
  assert.deepEqual(parseMention("@code, run tests"), { mention: "code", rest: "run tests" });
  assert.deepEqual(parseMention("@gpt hi"), { mention: "chatgpt", rest: "hi" });
  assert.deepEqual(parseMention("mail me at me@claude.com"), { mention: null, rest: "mail me at me@claude.com" });
  assert.deepEqual(parseMention("@nobody hello"), { mention: null, rest: "@nobody hello" });
});

test("@mentions route one message to that AI or tool", () => {
  assert.deepEqual(r("@claude explain monads"), { kind: "chat", key: CLAUDE, text: "explain monads", note: "Asked Claude for this one message." });
  assert.equal(r("@chatgpt write a haiku").key, GPT);
  assert.equal(r("@home summarize", { current: CLAUDE }).key, HOME);
  assert.deepEqual(r("@agent open chrome and search cats"), { kind: "agent", text: "open chrome and search cats" });
  assert.deepEqual(r("@code run the tests"), { kind: "code", text: "run the tests", ask: false, project: null });
  assert.equal(r("@claude hi", { keys: { home: HOME, claude: null, chatgpt: null } }).kind, "blocked");
});

test("default AI: the one in use, else the last one used, else the home AI", () => {
  assert.equal(defaultKey(CLAUDE, GPT, HOME), CLAUDE);
  assert.equal(defaultKey(null, GPT, HOME), GPT);
  assert.equal(defaultKey(null, null, HOME), HOME);
  assert.equal(r("what's a monad").key, HOME);
  assert.equal(r("what's a monad", { last: GPT }).key, GPT);
  assert.equal(r("what's a monad", { current: CLAUDE, last: GPT }).key, CLAUDE);
  assert.equal(r("hello", { keys: { home: null, claude: null, chatgpt: null } }).kind, "blocked");
});

test("private mode: only the home AI, no cloud, no Code sessions", () => {
  const p = { privateMode: true, current: CLAUDE, last: GPT };
  assert.equal(r("what's a monad", p).key, HOME);
  assert.equal(r("what's a monad", { ...p, current: "ollama::llama3" }).key, "ollama::llama3");
  assert.match(r("@claude hi", p).why, /Private mode is on/);
  assert.match(r("@chatgpt hi", p).why, /ask ChatGPT/);
  assert.match(r("@code fix the build", p).why, /Code sessions/);
  assert.equal(r("hi", { ...p, keys: { home: null, claude: CLAUDE, chatgpt: GPT } }).kind, "blocked");
  assert.ok(isLocalKey(HOME) && !isLocalKey(CLAUDE) && !isLocalKey(null));
});

test("coding requests go to a Code session (or ask first); questions about code stay in the chat", () => {
  assert.ok(isCodingRequest("fix the build", []));
  assert.ok(isCodingRequest("Fix the login bug in Omnex", ["Omnex"]));
  assert.ok(isCodingRequest("add a settings page to the project", []));
  assert.ok(!isCodingRequest("write a function that sorts a list", []));
  assert.ok(!isCodingRequest("what is a closure in javascript", []));
  assert.deepEqual(r("fix the login bug in Omnex"), { kind: "code", text: "fix the login bug in Omnex", ask: false, project: "Omnex" });
  assert.equal(r("fix the build", { coding: "ask" }).ask, true);
  // Voice requests were already decided by voice control: never re-routed as code.
  assert.equal(r("fix the build", { typed: false }).kind, "chat");
  assert.equal(projectIn("work on roveplay please", ["RovePlay", "Rove"]), "RovePlay");
  assert.equal(projectIn("nothing here", ["Omnex"]), null);
});

test("Claude and ChatGPT keys: the plan sign-in first, then an API key", () => {
  const avail = [{ provider: "anthropic", model: "claude-opus" }, { provider: "claude-cli", model: "sonnet" }, { provider: "openai", model: "gpt-5" }];
  assert.equal(pickCloud("claude", avail), "claude-cli::sonnet");
  assert.equal(pickCloud("chatgpt", avail), "openai::gpt-5");
  assert.equal(pickCloud("chatgpt", []), null);
});

test("light personality and smart chips", () => {
  assert.equal(hello("buddy", ""), "Hi! What are we doing today?");
  assert.equal(hello("buddy", "Aiden"), "Hi Aiden! What are we doing today?");
  assert.equal(hello("calm", "Aiden"), "Ready when you are.");
  assert.equal(onIt("playful"), "Ooh, on it!");
  const morning = chips({ running: 0, lastTask: null, hour: 9, screen: true, prompts: ["standup"], empty: true });
  assert.deepEqual(morning, ["Summarize my screen", "Plan my day", "/standup", "How's my usage?"]);
  const busy = chips({ running: 2, lastTask: "fix the build", hour: 18, screen: false, prompts: [], empty: false });
  assert.deepEqual(busy, ["What's running?", "Continue the last task", "What did my AIs do today?", "How's my usage?"]);
  assert.equal(chipText("Continue the last task", "fix the build"), "Continue where we left off: fix the build");
});
