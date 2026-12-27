// Gestures hub: every action a gesture's default can mean, across contexts (thumbs up = like, yes or more details).
// Used to untick a default by what it does ("turn off swipe for windows"). Pure: tests/ui/gestureHub.test.mjs.
const HANDS: Record<string, string[]> = {
  wave: ["wake"],
  thumbsUp: ["like", "yes", "details"],
  thumbsDown: ["dislike", "no"],
  stop: ["pauseMedia", "stopTalking"],
  swipeRight: ["nextSong", "slideNext", "lessonNext", "tourNext"],
  pointRight: ["nextSong", "slideNext", "lessonNext", "tourNext"],
  swipeLeft: ["previousSong", "slidePrev", "lessonBack", "tourBack"],
  pointLeft: ["previousSong", "slidePrev", "lessonBack", "tourBack"],
  "sign:ok": ["yes"],
  "draw:check": ["yes"],
  "draw:x": ["no", "say:cancel"],
  "draw:circle": ["say:say that again"],
  "draw:arrow": ["say:next", "slideNext", "lessonNext", "tourNext"],
  "expr:nod": ["yes"],
  "expr:smile": ["yes"],
  "expr:shake": ["no"],
  "expr:sad": ["no"],
};
export function defaultMeanings(id: string): string[] {
  if (id.startsWith("count:")) return [`say:${id.slice(6)}`];
  return HANDS[id] ?? [];
}
