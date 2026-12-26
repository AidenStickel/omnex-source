// Lesson progress (main window): wiki topics learned with their quiz history and next review, and the guided
// lessons finished. Kept in this PC's local storage (exported with the memory). Keeps the voice table's live list
// of topics and due reviews current, so "quiz me on volcanoes" and the review offer know them.
import { live } from "../live";
import { dueTopics, LESSONS_KEY, parseProgress, topicKey, type Progress } from "./quiz";

export const LESSONS_CHANGED = "omnex:companion-lessons";

export function readProgress(): Progress {
  try {
    return parseProgress(localStorage.getItem(LESSONS_KEY));
  } catch {
    return { topics: {}, guided: {} };
  }
}

export function writeProgress(p: Progress) {
  try {
    localStorage.setItem(LESSONS_KEY, JSON.stringify(p));
  } catch {
    // storage full or private mode
  }
  refreshLive(p);
  window.dispatchEvent(new Event(LESSONS_CHANGED));
}

export function refreshLive(p: Progress = readProgress(), now = Date.now()) {
  live.lessonTopics = Object.keys(p.topics);
  live.lessonsDue = dueTopics(p, now).map((t) => t.topic);
}

/** The stored topic for words ("volcanoes", "the volcano"), or null. */
export function topicFor(p: Progress, words: string): string | null {
  const k = topicKey(words);
  if (p.topics[k]) return k;
  const hit = Object.keys(p.topics).find((t) => t.startsWith(k.replace(/s$/, "")) || k.startsWith(t.replace(/s$/, "")));
  return hit ?? null;
}

/** Deletes a topic's progress (the Lessons card's ✕). */
export function forgetTopic(k: string) {
  const p = readProgress();
  delete p.topics[k];
  writeProgress(p);
}
