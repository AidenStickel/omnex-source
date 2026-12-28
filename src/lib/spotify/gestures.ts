// Spotify by camera gesture (owner's answer 6). The default gestures already reach Spotify on this PC: swipe = next /
// previous song and an open palm = pause or play (the media keys), a thumbs up = like (rated here and, with this
// setting, liked in Spotify too). The Gestures hub can also give any gesture "Spotify: next / previous / pause or
// play / like this song". All of it follows the Spotify card's "Camera gestures" switch.
import { invoke } from "@tauri-apps/api/core";
import { loadSpotifyCfg, spCfg } from "./api";

const MEDIA: Record<string, string> = { spotifyNext: "next", spotifyPrev: "previous", spotifyPause: "play_pause" };

/** A thumbs up on the playing song: like it in Spotify (connected, Spotify playing, gestures on). */
export async function gestureLike(): Promise<boolean> {
  if (!spCfg.s.clientId) await loadSpotifyCfg();
  const { spLive } = await import("./runtime");
  if (!spCfg.s.gestures || !spLive.connected || !spLive.track?.title) return false;
  const { runSpotifyOp } = await import("./ops");
  await runSpotifyOp("like", {});
  return true;
}

/** A Spotify action picked in the Gestures hub. */
export async function gestureAction(a: string): Promise<void> {
  if (!spCfg.s.clientId) await loadSpotifyCfg();
  if (!spCfg.s.gestures) return;
  if (a === "spotifyLike") return void (await gestureLike());
  const { spLive } = await import("./runtime");
  const { runSpotifyOp } = await import("./ops");
  if (spLive.connected) {
    const op = a === "spotifyNext" ? "next" : a === "spotifyPrev" ? "previous" : spLive.track?.playing ? "pause" : "resume";
    await runSpotifyOp(op, {});
    return;
  }
  const op = MEDIA[a] === "play_pause" ? (spLive.track?.playing ? "pause" : "play") : MEDIA[a];
  if (op) await invoke("pc_action", { kind: "media", args: { op }, confirmed: true }).catch(() => {});
}
