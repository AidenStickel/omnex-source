// Companion game Part 5: guess the song. Each round is either the owner's music playing now ("What's this song?",
// title hidden, from Windows' now-playing info) or a lyric line: from LRCLIB's lyrics for a song the owner has played
// (remembered while games run, this PC only) or a built-in traditional song. Say, type or click the title.
import { invoke } from "@tauri-apps/api/core";
import { cleanTitle, lyricQuestion, songMatches } from "./song";
import { SONGS } from "./bank/songs";
import { pickChoice } from "./fuzzy";
import { shuffle } from "./trivia";
import { opNum, p5 } from "./kit";
import { tune } from "../../companion/tune";
import type { Game, GameCtx } from "./host";

interface Known { title: string; artist: string; album?: string; secs?: number }
interface Track { title: string; artist: string; album: string; durationMs: number; playing: boolean }
const KEY = "omnex.games.songs";
const loadKnown = (): Known[] => {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(a) ? a.filter((x) => x && typeof x.title === "string") : [];
  } catch {
    return [];
  }
};
function remember(t: Track) {
  const list = loadKnown().filter((k) => !(k.title === t.title && k.artist === t.artist));
  list.unshift({ title: t.title, artist: t.artist, album: t.album, secs: Math.round(t.durationMs / 1000) });
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 200)));
  } catch {
    // private mode
  }
}
const nowPlaying = async (): Promise<Track | null> => {
  const np = await invoke<{ track: Track | null }>("lyrics_now_playing").catch(() => null);
  const t = np?.track;
  if (t?.title) remember(t);
  return t?.title ? t : null;
};

interface Round { kind: "now" | "lyric"; title: string; artist: string; line: string }

export function songGame(ctx: GameCtx): Game {
  const rounds = tune("game.song.rounds");
  const limit = tune("game.song.secs") * 1000;
  const used = new Set<string>();
  let r: Round | null = null;
  let choices: string[] = [];
  let n = 0;
  let right = 0;
  let t0 = 0;
  let phase: "pause" | "load" | "ask" | "done" = "pause";
  let waitUntil = 0;

  const makeRound = async (): Promise<Round | null> => {
    const t = await nowPlaying();
    if (t?.playing && !used.has(t.title)) return { kind: "now", title: cleanTitle(t.title), artist: t.artist, line: "" };
    for (const k of shuffle(loadKnown(), ctx.rnd).slice(0, 6)) {
      if (used.has(k.title)) continue;
      const hit = await invoke<{ synced: string | null; plain: string | null; instrumental: boolean } | null>("lyrics_lookup", { title: cleanTitle(k.title), artist: k.artist, album: k.album ?? "", durationSecs: k.secs ?? 0, cacheOnly: false }).catch(() => null);
      const lq = hit && !hit.instrumental ? lyricQuestion({ title: k.title, artist: k.artist, synced: hit.synced, plain: hit.plain }, ctx.rnd) : null;
      if (lq) return { kind: "lyric", title: lq.answer, artist: k.artist, line: lq.line };
      used.add(k.title);
    }
    const b = shuffle(SONGS.filter((s) => !used.has(s.title)), ctx.rnd)[0];
    return b ? { kind: "lyric", title: b.title, artist: "", line: b.line } : null;
  };

  const next = async (now: number) => {
    if (n >= rounds) return finish();
    phase = "load";
    const got = await makeRound();
    if (phase !== "load") return;
    if (!got) return finish();
    r = got;
    used.add(r.title);
    n++;
    const titles = [...new Set([...loadKnown().map((k) => cleanTitle(k.title)), ...SONGS.map((s) => s.title.split("/")[0])])].filter((x) => x.toLowerCase() !== r!.title.split("/")[0].toLowerCase());
    choices = ctx.voice ? [] : shuffle([r.title.split("/")[0], ...shuffle(titles, ctx.rnd).slice(0, 3)], ctx.rnd);
    t0 = now;
    phase = "ask";
    ctx.anim(r.kind === "now" ? "headphones" : "guessing", "thinking");
    const ask = r.kind === "now" ? "Listen… what's this song?" : `Which song has this line? “${r.line}”`;
    ctx.card({ big: `Song ${n} of ${rounds}`, line: ask, choices: choices.length ? choices : undefined, right: undefined, picked: undefined, timer: 1, score: `${right} right`, input: "Type the title" });
    ctx.say(r.kind === "now" ? ask : `Which song goes: ${r.line}?`, true);
    ctx.listen(ask);
  };

  const result = (ok: boolean, picked?: number, timeUp = false) => {
    if (!r) return;
    const ans = r.title.split("/")[0] + (r.artist ? ` by ${r.artist}` : "");
    if (ok) right++;
    ctx.anim(ok ? "dancealong" : "shakeno", ok ? "happy" : "sorry");
    ctx.say(ok ? p5.right() : timeUp ? p5.timeUp(ans) : p5.wrong(ans), !ok);
    ctx.card({ line: ok ? `Yes! ${ans}` : `It was ${ans}`, right: choices.length ? choices.indexOf(r.title.split("/")[0]) : undefined, picked, timer: undefined, score: `${right} right` });
    r = null;
    phase = "pause";
    waitUntil = performance.now() + 2400;
  };

  const answer = (said: string, picked?: number) => {
    if (phase !== "ask" || !r) return false;
    if (/^(skip|pass|next)( song| one)?$/i.test(said.trim())) return result(false), true;
    const i = picked ?? (choices.length ? pickChoice(said, choices) : -1);
    const ok = i >= 0 && choices.length ? choices[i] === r.title.split("/")[0] : songMatches(said, r.title, r.artist, tune("game.song.artist"));
    result(ok, i >= 0 ? i : undefined);
    return true;
  };

  const finish = () => {
    phase = "done";
    ctx.card({ choices: undefined, input: undefined, timer: undefined });
    ctx.end({ game: "song", result: right * 2 >= rounds ? "win" : "done", score: right, margin: right * 2 >= rounds ? 1 : -1 }, `You guessed ${right} of ${n} songs!`);
  };

  return {
    needs: {},
    hearAll: true,
    start() {
      ctx.card({ big: "Guess the song", line: "From a line of lyrics, or the music playing now." });
      ctx.say("Guess the song! I'll give you a line, or play detective with your music.", true);
      waitUntil = performance.now() + 2500;
    },
    tick(now) {
      if (phase === "pause" && now >= waitUntil) return void next(now);
      if (phase !== "ask") return;
      const left = 1 - (now - t0) / limit;
      ctx.card({ timer: Math.max(0, left) });
      if (left <= 0) result(false, undefined, true);
    },
    onCam() {},
    onSaid: (text) => answer(text),
    async command(op) {
      const i = opNum(op, "pick");
      if (i !== null && choices[i]) answer(choices[i], i);
      return "";
    },
    stop() {
      phase = "done";
    },
  };
}
