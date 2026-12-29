// What a gesture means right now, and the greeting (pure, tested in tests/ui/cameraCommands.test.mjs).
import type { Gesture } from "./gestures.ts";
import { tune } from "../companion/tune.ts";

let lastHello = "";

/** A friendly hello that isn't the same as last time (the lines live in Tune everything, "cam.say.hello"). */
export function hello(rnd = Math.random): string {
  const all = tune("cam.say.hello");
  const pool = all.length > 1 ? all.filter((h) => h !== lastHello) : all;
  lastHello = pool[Math.floor(rnd() * pool.length) % pool.length];
  return lastHello;
}

/** What a gesture does right now (exported for the tests and the Camera page's "last gesture" line). Gestures hub:
 *  `gctx` (what's happening) moves swipes and points to slides while presenting and to lesson steps in a lesson. */
export function gestureMeaning(g: Gesture, ctx: { phase: string; speaking: boolean; tour: boolean; details: boolean; gctx?: string }): string {
  const asking = ctx.phase === "confirm" || ctx.phase === "ask" || ctx.phase === "slot";
  switch (g) {
    case "wave":
      return "wake";
    case "thumbsUp":
      return asking ? "yes" : ctx.details ? "details" : "like";
    case "thumbsDown":
      return asking ? "no" : "dislike";
    case "stop":
      return ctx.speaking || ctx.phase === "command" || ctx.phase === "working" || ctx.phase === "speaking" ? "stopTalking" : "pauseMedia";
    case "swipeRight":
    case "pointRight":
      return ctx.tour ? "tourNext" : ctx.gctx === "present" ? "slideNext" : ctx.gctx === "lesson" ? "lessonNext" : "nextSong";
    case "swipeLeft":
    case "pointLeft":
      return ctx.tour ? "tourBack" : ctx.gctx === "present" ? "slidePrev" : ctx.gctx === "lesson" ? "lessonBack" : "previousSong";
  }
}
