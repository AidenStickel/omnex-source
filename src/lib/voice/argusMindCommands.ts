// Argus Mind by voice (spec 2026-12-27-argus-jarvis.md, part 5; zero tokens to match): memory ("what did I say about
// the GPU last week?"), answers (local first, "ask Claude …"), live answers (weather, news, scores, quick facts), deep
// research, game tips, email / Discord / texts (sending always asks first), the calendar, "build me …", "fix my PC
// problem", own skills and self-improvement. Installed once from companionCommands.ts; the handlers load on first use
// (src/lib/argus/mind/voiceOps.ts). Weather, news and calendar phrases answer here only while live answers / a
// calendar are on, else the companion's older browser versions answer. Tests: tests/ui/argusMindVoice.test.mjs.
import { addActions, type ArgValue, type Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";
import { mindFlags } from "../argus/mind/settings.ts";
import { mind } from "../argus/mind/state.ts";

type Slots = Record<string, string>;
const N = "[hey] [argus|omnex|computer|companion] ";
const op = (o: string, arg = ""): Step => ({ action: "argus_mind", args: { op: o, arg } as Record<string, ArgValue> });
const send = (what: string, arg = ""): Step => ({ action: "argus_send", args: { what, arg } });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Argus", describe, example, phrases: phrases.map((p) => N + p), to });
/** Words that belong to other commands ("who is this" is the camera's). */
const real = (t: string | undefined) => !!t && !/^(this|that|it|here|there|me|you|something)$/.test(t.trim());
const whenLive = (f: (s: Slots) => Step | null) => (s: Slots) => (mindFlags.live ? f(s) : null);
const LEAGUE = /^(nba|nfl|nhl|mlb|wnba|mls|college football|college basketball|premier league|football|basketball|hockey|baseball)$/;
const whenCal = (f: (s: Slots) => Step | null) => (s: Slots) => (mindFlags.calendar ? f(s) : null);

export const ARGUS_MIND: CatalogEntry[] = [
  // ---- memory (answer 9) ----
  E("what did I say about …", "what did i say about the gpu last week", ["what did i (say|tell you|mention) about {q}", "did i (say|mention) anything about {q}", "when did i (mention|talk about) {q}"], (s) => (real(s.q) ? op("recall", `what did i say about ${s.q}`) : null)),
  E("what did you say about …", "what did you say about my backup yesterday", ["what did you (say|tell me) about {q}"], (s) => (real(s.q) ? op("recall", `what did you say about ${s.q}`) : null)),
  E("what did we talk about …", "what did we talk about yesterday", ["what did we (talk|chat) about {when}", "what were we talking about {when}"], (s) => op("recall", `what did we talk about ${s.when}`)),
  E("search your memory", "search your memory for pizza", ["(search|check) (your|my) memory for {q}"], (s) => op("recall", `about ${s.q}`)),
  E("stop remembering our conversations", "stop remembering our conversations", ["stop remembering (our|my) (conversations|chats)", "(pause|turn off) (your|argus) (conversation memory|memory of our conversations)"], () => op("memoff")),
  E("remember our conversations again", "start remembering our conversations again", ["(start|keep) remembering (our|my) (conversations|chats) [again]", "turn on (your|argus) (conversation memory|memory of our conversations)"], () => op("memon")),
  E("forget what we said today", "forget what we talked about today", ["forget (what we (talked|said) about|what i said|our conversations) today", "delete today from (your|the) memory"], () => op("forgettoday")),
  E("forget all our conversations (asks first)", "forget all our conversations", ["forget all (our|my) conversations", "(delete|erase|wipe) all [of] (your|the) conversation memory"], () => send("forgetall")),
  // ---- answers: local first, cloud for hard ones (answer 15) ----
  E("ask Claude …", "ask claude how black holes form", ["ask claude {q}"], (s) => op("ask", `ask claude ${s.q}`)),
  E("ask ChatGPT …", "ask chatgpt for a dinner idea", ["ask chatgpt {q}"], (s) => op("ask", `ask chatgpt ${s.q}`)),
  E("ask the cloud …", "ask the cloud to explain quantum computing", ["ask the cloud {q}", "think hard about {q}"], (s) => op("askcloud", s.q)),
  E("answer locally …", "answer locally what is a good name for a cat", ["answer (locally|on this pc|offline) {q}"], (s) => op("asklocal", s.q)),
  E("keep everything local", "keep everything local", ["keep everything (local|on this pc)", "(dont|do not|never) use the cloud"], () => op("cloudoff")),
  E("use the cloud for hard questions", "you can use the cloud again", ["you can use the cloud again", "use the cloud for hard (questions|ones)"], () => op("cloudon")),
  // ---- live answers (answer 14) ----
  E("weather tomorrow", "whats the weather tomorrow", ["(whats|what is) the weather [going to be] [like] tomorrow", "weather (tomorrow|for tomorrow)", "will it rain tomorrow"], whenLive(() => op("weathertomorrow"))),
  E("weather in a city", "whats the weather in chicago", ["(whats|what is|hows|how is) the weather [like] in {city}"], whenLive((s) => op("weather", s.city))),
  E("weather", "whats the weather", ["(whats|what is|hows|how is) the weather [like] [today|outside|now|right now]", "weather [today|forecast]", "(will it|is it going to) rain [today]", "is it (cold|hot|raining) [outside]"], whenLive(() => op("weather"))),
  E("my city (for the weather)", "my city is portland", ["my (city|town) is {c}", "i live in {c}"], (s) => op("city", s.c)),
  E("news headlines", "whats in the news", ["(whats|what is) in the news [today]", "[the] news headlines", "(tell me|read me|give me) the (news|headlines)", "any news [today]"], whenLive(() => op("news"))),
  E("a team's score", "how did the lakers do", ["how did the {team} do [today|tonight|last night]", "(whats|what is|what was) the score [of] [in] the {team} game", "did the {team} win"], whenLive((s) => op("scores", `${s.team}|${s.team}`))),
  E("league scores", "nba scores", ["[the] {league} scores [today]", "(any|show me|give me) [the] {league} scores"], whenLive((s) => (LEAGUE.test(s.league ?? "") ? op("scores", `${s.league}|`) : null))),
  E("quick fact", "who is ada lovelace", ["who (is|was) {q}", "quick fact (about|on) {q}", "(define|whats the definition of|what does) {q} mean", "define {q}"], (s) => (real(s.q) ? op("fact", s.q) : null)),
  // ---- research and game tips (answers 12, 14) ----
  E("deep research …", "deep research on solid state batteries", ["[do] [a|some] deep research (on|about|into) {topic}", "deep research {topic}", "(research|look into) {topic} in depth", "write [me] a research report (on|about) {topic}"], (s) => op("research", s.topic)),
  E("tips for this game", "give me tips for this game", ["(give me|any|got any) (tips|a tip|advice) [for this game]", "(game tips|tips for this game)", "how do i {q} in this game"], (s) => op("tips", s.q ?? "")),
  E("tips for a game", "tips for elden ring", ["(tips|a guide) for {game}", "how do i {q} in {game}"], (s) => (real(s.game) && s.game !== "this game" ? op("tipsfor", `${s.game}|${s.q ?? ""}`) : null)),
  // ---- email, Discord, texts (answer 10) ----
  E("check my email", "check my email", ["(check|read) [me] [my] (email|emails|mail)", "(any|do i have any) new (email|emails|mail)"], () => op("mail")),
  E("summarize my email", "summarize my email", ["(summarize|sum up) [my] [new] (email|emails|mail)"], () => op("mailsum")),
  E("reply to an email saying …", "reply to the email from sam saying friday works", ["reply to [the] email from {who} saying {wish}"], (s) => op("draft", `${s.who}|${s.wish}`)),
  E("draft a reply to an email", "draft a reply to the email from sam", ["(draft|write) a reply to [the] email from {who}", "reply to [the] email from {who}", "(draft|write) a reply to [the] (last|latest|newest) email"], (s) => op("draft", `${s.who ?? "last"}|`)),
  E("reply on Discord or by text saying …", "text sam back saying on my way", ["(text|message) {who} back saying {wish}", "reply to {who} on discord saying {wish}"], (s) => op("msgdraft", `${s.who}|${s.wish}`)),
  E("reply on Discord or by text", "text sam back", ["(text|message) {who} back", "reply to {who} on discord"], (s) => op("msgdraft", `${s.who}|`)),
  E("send the reply (asks first)", "send it", ["send (it|that|the reply|the email|the message|my reply)"], () => (mind.draft ? send("draft") : null)),
  E("throw away the draft", "throw away the draft", ["(throw away|discard|cancel|delete) [the|that|my] (draft|reply)"], () => (mind.draft ? op("dropdraft") : null)),
  E("read my Discord messages", "read my discord messages", ["(read|check) [me] [my] discord [messages]", "any new discord messages"], () => op("msgs", "discord")),
  E("read my texts", "read my texts", ["(read|check) [me] [my] (texts|text messages)", "any new texts", "did anyone text me"], () => op("msgs", "phone")),
  E("read my messages", "read my messages", ["(read|check) [me] [my] [new] messages", "any new messages"], () => op("msgs", "all")),
  E("what's on my calendar", "whats on my calendar tomorrow", ["(whats|what is) on my (calendar|schedule) [{when}]", "(read|check) my (calendar|schedule) [{when}]", "(do i have|any) (meetings|events|plans) [{when}]"], whenCal((s) => op("agenda", s.when ?? ""))),
  E("add to my calendar", "add dentist tomorrow at 3 pm to my calendar", ["(add|put) {what} (to|on|in) my calendar", "add to my calendar {what}"], (s) => op("addevent", s.what)),
  // ---- builder (answer 13) ----
  E("build me …", "build me a timer app", ["build me {what}", "(code|make) me an app (that|which|to) {what}"], (s) => (real(s.what) ? op("build", /^(a|an|the|some) /.test(s.what) ? s.what : `an app that ${s.what}`) : null)),
  E("fix my PC problem", "fix my pc problem the sound keeps cutting out", ["fix my (pc|computer) problem {p}", "fix my (pc|computer) [problem]", "(whats|what is) wrong with my (pc|computer)", "why is my (pc|computer) {p}"], (s) => op("fixpc", s.p ?? "")),
  E("run a fix step (asks first)", "run fix step 1", ["(run|approve|do) [fix] step {n}", "run fix {n}"], (s) => (/^\d$/.test(s.n ?? "") && mind.fix ? send("fix", s.n) : null)),
  // ---- own skills and self-improvement (answers 13, 19) ----
  E("learn how to …", "learn how to rename my screenshots", ["learn how to {what}", "make (a|yourself a) skill (for|to) {what}", "teach yourself (how to|to) {what}"], (s) => (real(s.what) ? op("learn", s.what) : null)),
  E("improve yourself", "improve yourself", ["improve yourself [now]", "(run|start) [your] self improvement [now]"], () => op("improve")),
  E("improvement mode", "improve yourself overnight", ["improve yourself {how}", "only improve yourself when i ask"], (s) => (s.how === undefined ? op("improvemode", "asked") : /^(overnight|at night)$/.test(s.how) ? op("improvemode", "overnight") : /^(automatically|on your own|fully automatically)$/.test(s.how) ? op("improvemode", "auto") : null)),
  E("skills waiting for my OK", "any new skills", ["any new skills", "(what|which) skills are waiting", "(show|list) [the] new skills"], () => op("skills")),
  E("approve the new skill", "approve the new skill", ["(approve|turn on|keep) the new skill"], () => op("skillyes")),
  E("reject the new skill", "reject the new skill", ["(reject|skip|turn off|dont keep) the new skill"], () => op("skillno")),
];

let installed = false;
/** Puts the Argus Mind phrases in (once), ahead of the older companion ones, and the two actions. */
export function installArgusMind() {
  if (installed) return;
  installed = true;
  addActions(
    [
      { id: "argus_mind", describe: "Argus's mind: memory, answers, live answers, research, game tips, email, messages, calendar, building, fixing the PC, own skills.", params: [{ name: "op", type: "text", required: true, describe: "recall|ask|weather|news|scores|fact|research|tips|mail|msgs|agenda|addevent|build|fixpc|learn|improve|…" }, { name: "arg", type: "text", required: false, describe: "details" }], risk: "safe", examples: ["what did i say about the gpu last week"], group: "Argus" },
      { id: "argus_send", describe: "Send the reply Argus drafted, run an approved fix step, or delete all conversation memory (always asks first).", params: [{ name: "what", type: "text", required: true, describe: "draft|fix|forgetall" }, { name: "arg", type: "text", required: false, describe: "step number" }], risk: "confirm", examples: ["send it"], group: "Argus" },
    ],
    [],
    (s) => (s.action === "argus_mind" ? `Argus: ${s.args.op}` : s.action === "argus_send" ? (s.args.what === "fix" ? `Run fix step ${s.args.arg}` : s.args.what === "forgetall" ? "Delete all conversation memory" : "Send the reply") : null),
  );
  addCatalog(ARGUS_MIND);
  // Ahead of every other phrase but the voice-model ones (their phrasings are strict), so "what's the weather"
  // answers here while live answers are on.
  for (const e of ARGUS_MIND) CATALOG.splice(CATALOG.indexOf(e), 1);
  const at = CATALOG.findIndex((e) => e.group === "Omnex pages");
  CATALOG.splice(at < 0 ? 0 : at, 0, ...ARGUS_MIND);
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.argus_mind = async (a, ctx) => (await import("../argus/mind/voiceOps")).mindVoiceOp(String(a.op), String(a.arg ?? ""), ctx);
      EXTRA.argus_send = async (a, ctx) => (await import("../argus/mind/voiceOps")).mindSendOp(String(a.what), String(a.arg ?? ""), ctx);
      void import("../argus/mind/boot").then((m) => m.bootMind()).catch(() => {});
    }).catch(() => {});
  // Argus awareness and the day log (spec 2026-12-27-jarvis-next.md): their own phrases, ahead of these.
  void import("./argusAwareCommands.ts").then((m) => m.installArgusAware()).catch(() => {});
}
