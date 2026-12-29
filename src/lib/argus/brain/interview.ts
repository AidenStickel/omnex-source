// Argus JARVIS brain (owner, 2026-12-28: "get it first try"): "Argus, get to know me": a 10-15 minute chat that fills
// his memory with the owner's world (apps, games, projects, people, routines, likes), so later requests land the first
// time. One question at a time, the answer kept as a memory in the owner's words; "skip" moves on, "stop" ends it.
// The questions and the kept lines are pure (tested); the asking is the driver's (take.ts). Tests: brainJobs.test.mjs.

export interface Question {
  topic: string;
  ask: string;
}

export const QUESTIONS: Question[] = [
  { topic: "name and how to address them", ask: "First, what should I call you, and do you prefer sir, your name, or neither?" },
  { topic: "apps used most", ask: "Which programs do you use most during a normal day?" },
  { topic: "games", ask: "Which games do you play at the moment?" },
  { topic: "projects", ask: "What projects are you working on, and what are they called?" },
  { topic: "project folders", ask: "Where do those projects live on the PC, roughly?" },
  { topic: "people", ask: "Who are the people you mention most: family, friends, people you work with?" },
  { topic: "morning routine", ask: "What does a normal morning look like for you at the PC?" },
  { topic: "evening routine", ask: "And a normal evening?" },
  { topic: "music", ask: "What music do you like for working, and for gaming?" },
  { topic: "smart home", ask: "Which smart home things do you have, like lights, TVs or speakers, and what do you call them?" },
  { topic: "websites", ask: "Which websites do you open every day?" },
  { topic: "likes and dislikes", ask: "Anything you'd like me to always do, or never do?" },
  { topic: "goals", ask: "Last one: what are you working towards these days, so I can help with it?" },
];

export const SKIP = /^(?:skip|pass|next|next one|no idea|not sure|none|nothing|no comment)\b/i;
export const STOP = /^(?:stop|that'?s (?:enough|all)|enough|end|quit|we'?re done|later|finish)\b/i;

/** The memory kept for one answer (null: skipped or empty). */
export function keepLine(q: Question, answer: string): string | null {
  const a = answer.replace(/\s+/g, " ").trim().replace(/[.]+$/, "");
  if (!a || SKIP.test(a) || a.length < 2) return null;
  return `The owner's ${q.topic}: ${a.slice(0, 160)}`;
}

export const OPENING = (sir: string) => `With pleasure${sir}. A few questions so I get things right the first time. Say “skip” to pass one, or “stop” to finish.`;
export const CLOSING = (n: number, sir: string) => (n ? `Thank you${sir}. I've noted ${n} thing${n > 1 ? "s" : ""} about you. You can see them under Memories in my settings.` : `Another time, then${sir}.`);
