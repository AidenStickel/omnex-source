// Argus JARVIS brain, Task 1: talking back, undo, the owner's day (weather, calendar, day log), memory (Task 5) and
// knowledge (Task 4). Memory and knowledge are supplied by the driver (`ctx.ext`, memory.ts and knowledge.ts); the rest
// are quiet built-in phrases (argus/agent/tools.ts uses the same ones). Pure. Tests: tests/ui/brainAbilities.test.mjs.
import { act, ext, look, NONE, schema, str, type Ability, type Args } from "../abilities.ts";

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const DAY = /\b(?:today|tonight|tomorrow|yesterday|this week|next week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/;

export const MIND_ABILITIES: Ability[] = [
  {
    name: "ask_owner", description: "Ask the owner ONE short question with 2 or 3 choices when the request is unclear; returns the choice.",
    params: schema([["question", str("the question, short")], ["choices", { type: "array", items: { type: "string" }, description: "2 or 3 short choices" }]]), risk: "safe",
    words: ["which one", "unclear", "or"],
    run: async (a, ctx) => {
      const choices = (Array.isArray(a.choices) ? a.choices : []).map(String).filter(Boolean).slice(0, 3);
      if (!ctx.ask) return { ok: false, say: "I can't ask right now." };
      const pick = await ctx.ask(s(a, "question"), choices);
      return pick ? { ok: true, say: `The owner chose: ${pick}` } : { ok: false, say: "The owner didn't answer." };
    },
  },
  {
    name: "undo_last", description: "Undo the last thing Argus did (where it can be undone).", params: NONE, risk: "undoable",
    words: ["undo", "take that back", "put it back", "revert", "never mind that", "cancel that"],
    run: async (_a, ctx) => {
      const r = ctx.undo ? await ctx.undo() : "";
      return r ? { ok: !/nothing|can't|cannot/i.test(r), say: r } : { ok: false, say: "There's nothing I can undo." };
    },
  },
  look("weather", "The weather now, today or tomorrow: rain, temperature, wind (here or in a city).", schema([["when", str("now, today or tomorrow", ["now", "today", "tomorrow"]), false], ["city", str("a city; empty = here"), false]]),
    (a) => (s(a, "when") === "tomorrow" ? "whats the weather tomorrow" : s(a, "city") ? `whats the weather in ${s(a, "city")}` : "whats the weather"),
    ["weather", "rain", "raining", "umbrella", "forecast", "temperature outside", "cold", "hot outside", "snow", "jacket", "sunny"]),
  look("calendar", "The owner's calendar for a day: events, meetings, whether they're free.", schema([["day", str("today, tomorrow, friday…"), false]]),
    (a) => `whats on my calendar ${DAY.exec(s(a, "day").toLowerCase())?.[0] ?? "today"}`, ["calendar", "schedule", "meeting", "appointment", "free", "busy", "plans"]),
  look("day_log", "What the owner did on this PC before: work, games, programs, how long, when last.", schema([["question", str("like: what did i work on tuesday, when did i last play valorant")]]), (a) => s(a, "question"),
    ["what did i do", "how long did i", "when did i last", "worked on", "played", "yesterday", "today"]),
  act("calculate", "Work out a sum exactly (no guessing).", schema([["expr", str("the sum, like 12 * 7 or 15% of 80")]]), (a) => ({ action: "calc", args: { expr: s(a, "expr") } }), { risk: "safe", words: ["times", "plus", "minus", "divided", "percent of", "how much is", "calculate", "math"] }),
  act("convert_units", "Convert units: length, weight, volume, temperature, data, speed.", schema([["query", str("like 5 miles to km")]]), (a) => ({ action: "convert", args: { query: s(a, "query") } }), { risk: "safe", words: ["convert", "in km", "to celsius", "how many", "pounds", "inches"] }),

  // Background jobs (jobs.ts) and the first-try score (firstTry.ts)
  ext("job_status", "Say which background jobs are running or waiting.", NONE, "safe", ["jobs", "whats running", "how is the job", "background"]),
  ext("cancel_jobs", "Stop every background job.", NONE, "undoable", ["stop the job", "cancel the job", "stop all jobs", "never mind the job"]),
  ext("first_try_score", "How often Argus got requests right the first time: today and the last 7 days.", NONE, "safe", ["first try", "first-try score", "how am i doing", "how often do you get it right"]),

  // Memory (Task 5, memory.ts)
  ext("remember", "Keep a fact about the owner for later (likes, people, projects, habits).", schema([["fact", str("the fact, short, like: the owner's game project is RovePlay")]]), "undoable", ["remember", "dont forget", "keep in mind", "my favorite", "i like", "call me"]),
  ext("recall", "Look up what the owner told Argus before (facts kept in memory).", schema([["query", str("what to look for")]]), "safe", ["do you remember", "what did i tell you", "what is my", "whats my", "my favorite", "who is"]),
  ext("forget", "Forget a kept fact (\"that\" = the newest one).", schema([["what", str("the fact or topic; \"that\" for the newest")]]), "undoable", ["forget", "delete that memory", "dont remember"]),

  // Knowledge (Task 4, knowledge.ts)
  ext("search_my_stuff", "Search the owner's own notes, chats, documents and project folders on this PC.", schema([["query", str("what to look for")]]), "safe", ["my notes", "my files", "my documents", "readme", "my project", "i wrote", "in my", "where did i"]),
  ext("wiki_lookup", "Look up facts about the world in the offline Wikipedia on this PC (people, places, history, science).", schema([["topic", str("the topic, like Eiffel Tower")]]), "safe", ["who is", "who was", "what is", "where is", "how tall", "how old", "history", "capital of", "tell me about", "wikipedia", "how far", "population"]),
];
