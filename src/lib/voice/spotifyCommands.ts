// Spotify by voice (owner's answer 3, 2026-12-27; zero tokens). Installed after start-up by src/lib/spotify/runtime.ts
// (from argus/control/boot.ts). The words are in src/lib/spotify/parse.ts (one rule, first in line, strict: plain
// "pause" and "next song" stay the media keys); the work is in src/lib/spotify/ops.ts. "play …" keeps its everyday
// rule; its handler now asks Spotify first when connected (the old search link stays the fallback), and so does
// "what's playing". Removing a song or deleting a playlist is "confirm": "Are you sure? … Yes or no?".
// Tests: tests/ui/spotifyParse.test.mjs.
import { addActions, type ActionDef, type Step } from "./commands.ts";
import { spotifyRule } from "../spotify/parse.ts";

const DESCRIBE: Record<string, (a: Step["args"]) => string> = {
  remove: (a) => `Remove this song from ${a.name}`,
  delete: (a) => `Delete the ${a.name} playlist`,
  unlike: () => "Remove this song from your liked songs",
};

/** The two Spotify actions (the voice page and help list them under "Spotify"). */
export const SPOTIFY_ACTIONS: ActionDef[] = [
  { id: "spotify", describe: "Spotify on this PC: pause, resume, skip, back, volume, shuffle, repeat, seek, queue, like, add to a playlist, make a playlist, who sings this, the listening log, DJ announcements.", params: [{ name: "op", type: "text", required: true, describe: "pause|resume|next|previous|volume|shuffle|repeat|seek|queue_add|queue_list|like|add|create|about|history|dj|setup|disconnect" }, { name: "query", type: "text", required: false, describe: "song (queue)" }, { name: "name", type: "text", required: false, describe: "playlist name" }], risk: "safe", examples: ["shuffle on", "queue bohemian rhapsody next", "like this song"], group: "Spotify" },
  { id: "spotify_confirm", describe: "Spotify: remove this song from a playlist, delete a playlist, or unlike this song (asks first).", params: [{ name: "op", type: "text", required: true, describe: "remove|delete|unlike" }, { name: "name", type: "text", required: false, describe: "playlist name" }], risk: "confirm", examples: ["remove this from my chill playlist", "delete my gym playlist"], group: "Spotify" },
];

let installed = false;
export function installSpotify() {
  if (installed) return;
  installed = true;
  addActions(
    SPOTIFY_ACTIONS,
    [(n) => spotifyRule(n)],
    (s) => (s.action === "spotify_confirm" ? (DESCRIBE[String(s.args.op)] ?? (() => "Change your Spotify library"))(s.args) : s.action === "spotify" ? `Spotify: ${s.args.op}` : null),
    true,
  );
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      const run = async (a: Step["args"]) => (await import("../spotify/ops")).runSpotify(a as Record<string, unknown>);
      EXTRA.spotify = run;
      EXTRA.spotify_confirm = run;
      // "play …" and "what's playing": Spotify first when connected, the old handlers otherwise.
      const oldPlay = EXTRA.play_media;
      if (oldPlay) EXTRA.play_media = async (a, ctx, st) => (await (await import("../spotify/ops")).playOnSpotify(String(a.query ?? ""), String(a.app ?? ""))) ?? oldPlay(a, ctx, st);
      const oldWhat = EXTRA.whats_playing;
      if (oldWhat) EXTRA.whats_playing = async (a, ctx, st) => (await (await import("../spotify/ops")).whatsPlayingSpotify()) ?? oldWhat(a, ctx, st);
    }).catch(() => {});
}
