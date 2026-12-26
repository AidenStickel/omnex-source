// The companion's own tour steps for its What's New tour (page + element to point at). Kept out of tour.ts so the
// start-up script stays inside its budget; tourRun.ts puts them before the guided tour's steps.
import type { TourStep } from "../tour";

export const COMPANION_TOUR: TourStep[] = [
  { id: "wn-cmp", title: "Your desktop companion", body: "Turn it on here. It wanders, sits on window edges, naps when you're away and hides in full-screen games.", page: "companion", target: '[aria-label="Companion on"]' },
  { id: "wn-cmp-char", title: "Pick a character and personality", body: "Four characters; switch any time, or say “turn into Axolotl”.", page: "companion", target: ".cp-picks" },
  { id: "wn-cmp-talk", title: "Talk to it: the speech bubble", body: "What you said and its answer show here; choose how long the bubble stays.", page: "companion", target: 'section[aria-label="Speech bubble"]' },
  { id: "wn-cmp-cmds", title: "Voice commands, fun and games", body: "How it confirms, follow-up listening, the mode it's in and how long its answers are.", page: "companion", target: 'section[aria-label="Commands"]' },
  { id: "wn-cmp-modes", title: "Timers, modes and routines", body: "Say “focus mode” or “start a focus timer”; “stop focus mode” ends it.", page: "companion", target: 'section[aria-label="Commands"]' },
  { id: "wn-cmp-tour", title: "A tour of what's new with the companion", body: "This button starts this tour again.", page: "companion", target: '.cp-head button[title^="The companion"]' },
];
