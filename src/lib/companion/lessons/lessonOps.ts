// Lessons by voice (main window, loaded when used): "show me how to …" (guided), "teach me about …" (wiki),
// "quiz me [on …]", "quiz me again on … in 3 days", "what lessons are there", "next", "back", "repeat", quiz
// answers and "stop the lesson". The phrases live in voice/companionCommandsMem.ts.
import type { RunResult } from "../../voice/registry";
import { loadCompanion, openCompanion } from "../cmdKit";
import { live } from "../live";
import { readProgress, topicFor, writeProgress } from "./progress";
import { dueIn, dueWord } from "./quiz";
import { findGuided } from "./guided";

const say = (t: string): RunResult => (t ? { say: t } : { say: "", quiet: true });

export async function lessonVoice(op: string, arg: string): Promise<RunResult> {
  const [run, wiki] = await Promise.all([import("./run"), import("./wiki")]);
  switch (op) {
    case "lessonshow":
    case "lessonteach":
    case "lessonquiz":
    case "lessonreview": {
      const s = await loadCompanion();
      if (!s.on) {
        await openCompanion(s);
        // A new companion window needs a moment before it can walk over and point.
        await new Promise((r) => window.setTimeout(r, 2500));
      }
      // "Show me how to …": a guided lesson when one fits, else a lesson from your offline wikis.
      if (op === "lessonshow") return say(run.GUIDED.some((g) => g.id === arg) || findGuided(run.GUIDED, arg) ? await run.startGuided(arg) : await wiki.teach(arg));
      if (op === "lessonteach") return say(await wiki.teach(arg));
      return say(await wiki.quiz(arg));
    }
    case "lessonstop":
      if (run.guidedOn()) await run.stopGuided(true);
      await wiki.stopWiki(true);
      return say("Okay, lesson stopped.");
    case "lessonnext":
    case "lessonback":
    case "lessonrepeat": {
      const m = op === "lessonnext" ? "next" : op === "lessonback" ? "back" : "repeat";
      if (run.guidedOn()) await run.guidedMove(m);
      else wiki.wikiEvent(m);
      return say("");
    }
    case "lessonanswer":
      wiki.wikiEvent("answer", arg);
      return say("");
    case "lessonagain": {
      const [words, days] = arg.split("|");
      const p = readProgress();
      const k = topicFor(p, words);
      if (!k) return say(`We haven't had a lesson on ${words} yet.`);
      const t = dueIn(p.topics[k], Math.max(0, Math.min(365, Number(days) || 3)), Date.now());
      writeProgress({ ...p, topics: { ...p.topics, [k]: t } });
      return say(`Okay, I'll quiz you on ${t.title} ${dueWord(t.due, Date.now())}.`);
    }
    case "lessonlist": {
      const p = readProgress();
      const due = live.lessonsDue;
      const { GUIDED } = run;
      const topics = Object.values(p.topics).map((t) => t.title);
      return say(`I can show you how to: ${GUIDED.map((g) => g.title.toLowerCase()).join("; ")}. ${topics.length ? `Topics we've learned: ${topics.slice(0, 6).join(", ")}.` : "Say “teach me about” any topic in your offline wikis."}${due.length ? ` Due for review: ${due.slice(0, 3).join(", ")}.` : ""}`);
    }
    default:
      return say("");
  }
}
