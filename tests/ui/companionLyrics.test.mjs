// Lyrics and captions in the companion's bubble (owner, 2026-12-26; spec "Lyrics and captions in the companion's
// bubble"): synced LRC lyrics timed to the music, live captions for everything else, a karaoke line or scrolling
// captions, the When / Display / Sharing settings, the voice phrases and "What song is this?".
import { test } from "node:test";
import assert from "node:assert/strict";
import { captionLines, cleanTrack, karaoke, lineAt, lineWords, mouthAt, parseLrc, scrollAt } from "../../src/lib/companion/lrc.ts";
import { CHARACTERS } from "../../src/lib/companion/characters.ts";
import { singMouth } from "../../src/lib/companion/faceKit.ts";
import { captionsPaused, pickMode, planLyrics, songSay } from "../../src/lib/companion/lyricsPlan.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import "../../src/lib/voice/v3/actions3.ts";

const LRC = `[ar:Rick Astley]
[ti:Never Gonna Give You Up]
[00:18.50]We're no strangers to love
[00:22.75]You know the rules and so do I
[00:27.00]
[01:02.10][00:31.00]Never gonna give you up`;

// ---------- LRC parsing ----------

test("LRC lines parse with their times, sorted, and metadata tags are skipped", () => {
  const l = parseLrc(LRC);
  assert.deepEqual(l.map((x) => [x.t, x.text]), [
    [18500, "We're no strangers to love"],
    [22750, "You know the rules and so do I"],
    [27000, ""],
    [31000, "Never gonna give you up"],
    [62100, "Never gonna give you up"],
  ]);
});

test("time formats: mm:ss, mm:ss.x, mm:ss.xxx and Windows line endings", () => {
  const l = parseLrc("[00:05]one\r\n[00:06.5]two\r\n[00:07.125]three\r\n[1:02.03]four");
  assert.deepEqual(l.map((x) => x.t), [5000, 6500, 7125, 62030]);
  assert.equal(l[0].text, "one");
});

test("an [offset] tag shifts every line (positive = earlier)", () => {
  const l = parseLrc("[offset:+500]\n[00:10.00]hi");
  assert.equal(l[0].t, 9500);
  assert.equal(parseLrc("[offset:-250]\n[00:10.00]hi")[0].t, 10250);
});

test("enhanced LRC word times are kept", () => {
  const [l] = parseLrc("[00:10.00]<00:10.00>Never <00:10.40>gonna <00:10.90>give");
  assert.equal(l.text, "Never gonna give");
  assert.deepEqual(l.words.map((w) => [w.t, w.w]), [[10000, "Never"], [10400, "gonna"], [10900, "give"]]);
});

test("garbage and empty input give no lines", () => {
  assert.deepEqual(parseLrc(""), []);
  assert.deepEqual(parseLrc("just plain words\nno times"), []);
});

// ---------- timing ----------

test("the current line follows the position", () => {
  const l = parseLrc(LRC);
  assert.equal(lineAt(l, 0), -1);
  assert.equal(lineAt(l, 18500), 0);
  assert.equal(lineAt(l, 22000), 0);
  assert.equal(lineAt(l, 23000), 1);
  assert.equal(lineAt(l, 999999), 4);
});

test("words spread over the line by length, never slower than a sung pace", () => {
  const l = parseLrc("[00:10.00]a longword\n[00:40.00]next");
  const w = lineWords(l, 0);
  assert.equal(w.length, 2);
  assert.equal(w[0].start, 10000);
  assert.ok(w[1].start > w[0].start && w[1].end > w[1].start);
  // 30 s to the next line, but two words are sung in about a second, not stretched over 30 s.
  assert.ok(w[1].end - 10000 < 2000, `ends at ${w[1].end}`);
  assert.ok(w[1].end - w[1].start > w[0].end - w[0].start, "the longer word takes longer");
});

test("karaoke: current line, the active word lit, next line", () => {
  const l = parseLrc(LRC);
  const k = karaoke(l, 18600);
  assert.equal(k.line, "We're no strangers to love");
  assert.deepEqual(k.words, ["We're", "no", "strangers", "to", "love"]);
  assert.equal(k.lit, 0);
  assert.equal(k.next, "You know the rules and so do I");
  assert.ok(karaoke(l, 21000).lit >= 3);
  assert.equal(karaoke(l, 1000), null, "nothing before the first line");
  assert.equal(karaoke(l, 28000).line, "", "an instrumental break is an empty line");
});

test("scrolling lyrics: the last lines up to now, blanks left out", () => {
  const l = parseLrc(LRC);
  assert.deepEqual(scrollAt(l, 32000, 3), ["We're no strangers to love", "You know the rules and so do I", "Never gonna give you up"]);
  assert.deepEqual(scrollAt(l, 19000, 3), ["We're no strangers to love"]);
  assert.deepEqual(scrollAt(l, 100, 3), []);
});

test("the mouth opens on words and closes between lines", () => {
  const l = parseLrc(LRC);
  const w = lineWords(l, 0);
  const mid = (w[2].start + w[2].end) / 2;
  assert.ok(mouthAt(l, mid) > 0.4, `mid-word ${mouthAt(l, mid)}`);
  assert.ok(mouthAt(l, mid) <= 1);
  assert.equal(mouthAt(l, 100), 0, "before the song");
  assert.equal(mouthAt(l, 27500), 0, "instrumental break");
  assert.equal(mouthAt(l, 22400), 0, "after the line's words are sung");
});

// ---------- track names ----------

test("video titles clean up to song and artist", () => {
  assert.deepEqual(cleanTrack("Rick Astley - Never Gonna Give You Up (Official Music Video)", "RickAstleyVEVO"), { title: "Never Gonna Give You Up", artist: "Rick Astley" });
  assert.deepEqual(cleanTrack("One More Time", "Daft Punk"), { title: "One More Time", artist: "Daft Punk" });
  assert.deepEqual(cleanTrack("Song Name [Lyrics] (feat. Someone)", "Artist - Topic"), { title: "Song Name", artist: "Artist" });
  assert.deepEqual(cleanTrack("Blinding Lights (Official Audio) | HD", "The Weeknd"), { title: "Blinding Lights", artist: "The Weeknd" });
  assert.deepEqual(cleanTrack("  ", "x"), { title: "", artist: "x" });
});

// ---------- captions ----------

test("captions wrap into short lines and keep the last few", () => {
  const t = "so today we are going to look at how the whisper model turns sound into words and why it is fast";
  const lines = captionLines(t, 30, 3);
  assert.equal(lines.length, 3);
  assert.ok(lines.every((x) => x.length <= 30), lines.join("|"));
  assert.ok(lines.join(" ").endsWith("why it is fast"));
  assert.deepEqual(captionLines("", 30, 3), []);
  assert.deepEqual(captionLines("a supercalifragilisticexpialidociousword", 10, 2), ["a", "supercalifragilisticexpialidociousword"], "a long word stays whole");
});

// ---------- settings ----------

test("settings: when I ask, karaoke, voice first and singing along by default", () => {
  assert.equal(COMPANION_DEFAULTS.lyricsWhen, "ask");
  assert.equal(COMPANION_DEFAULTS.lyricsStyle, "karaoke");
  assert.equal(COMPANION_DEFAULTS.lyricsShare, "voice");
  assert.equal(COMPANION_DEFAULTS.lyricsSing, true);
  const s = decodeCompanion({ "companion.lyricsWhen": "all", "companion.lyricsStyle": "scroll", "companion.lyricsShare": "captions", "companion.lyricsSing": "0" });
  assert.deepEqual([s.lyricsWhen, s.lyricsStyle, s.lyricsShare, s.lyricsSing], ["all", "scroll", "captions", false]);
  const bad = decodeCompanion({ "companion.lyricsWhen": "always", "companion.lyricsStyle": "big", "companion.lyricsShare": "x" });
  assert.deepEqual([bad.lyricsWhen, bad.lyricsStyle, bad.lyricsShare], ["ask", "karaoke", "voice"]);
});

// ---------- when it turns on ----------

const P = { when: "ask", asked: "", playing: false, lookup: "none", stopped: false };

test("off never shows anything, even when asked", () => {
  assert.equal(pickMode({ ...P, when: "off", asked: "lyrics", playing: true, lookup: "found" }), "off");
});

test("when I ask: nothing until asked; lyrics when found, captions when a song has none", () => {
  assert.equal(pickMode({ ...P, playing: true, lookup: "found" }), "off");
  assert.equal(pickMode({ ...P, asked: "lyrics", playing: true, lookup: "found" }), "lyrics");
  assert.equal(pickMode({ ...P, asked: "lyrics", playing: true, lookup: "pending" }), "off", "wait for the lookup");
  assert.equal(pickMode({ ...P, asked: "lyrics", playing: true, lookup: "missing" }), "captions");
  assert.equal(pickMode({ ...P, asked: "lyrics", playing: false }), "captions", "nothing playing that Windows knows: caption the sound");
  assert.equal(pickMode({ ...P, asked: "lyrics", playing: false, lookup: "found" }), "lyrics", "a paused song keeps its lyrics");
  assert.equal(pickMode({ ...P, asked: "captions", playing: true, lookup: "found" }), "captions");
});

test("automatically for music: lyrics while a song with lyrics plays; captions only when asked", () => {
  const m = { ...P, when: "music" };
  assert.equal(pickMode({ ...m, playing: true, lookup: "found" }), "lyrics");
  assert.equal(pickMode({ ...m, playing: true, lookup: "missing" }), "off");
  assert.equal(pickMode({ ...m, playing: false, lookup: "found" }), "off");
  assert.equal(pickMode({ ...m, playing: true, lookup: "found", stopped: true }), "off", "\u201cstop captions\u201d holds until the next song");
  assert.equal(pickMode({ ...m, asked: "captions", playing: true, lookup: "missing" }), "captions");
});

test("automatically for music and videos: captions when what plays has no lyrics", () => {
  const a = { ...P, when: "all" };
  assert.equal(pickMode({ ...a, playing: true, lookup: "found" }), "lyrics");
  assert.equal(pickMode({ ...a, playing: true, lookup: "missing" }), "captions");
  assert.equal(pickMode({ ...a, playing: true, lookup: "pending" }), "off");
  assert.equal(pickMode({ ...a, playing: false, lookup: "missing" }), "off");
  assert.equal(pickMode({ ...a, playing: true, lookup: "missing", stopped: true }), "off");
});

test("sharing: voice first pauses captions while you talk to him; captions first never does", () => {
  assert.equal(captionsPaused("voice", "command", false), true);
  assert.equal(captionsPaused("voice", "working", false), true);
  assert.equal(captionsPaused("voice", "idle", true), true, "while he answers");
  assert.equal(captionsPaused("voice", "idle", false), false);
  assert.equal(captionsPaused("voice", "off", false), false);
  assert.equal(captionsPaused("captions", "command", true), false);
});

// ---------- voice ----------

installCompanion();
const op = (t) => {
  const m = matchCommand(t);
  const st = m?.steps?.[0] ?? m;
  return st?.action === "companion" ? [st.args.op, st.args.arg ?? ""] : null;
};

test("phrases: show the lyrics, caption this, stop captions", () => {
  for (const t of ["show the lyrics", "show me the lyrics", "bot show the lyrics", "lyrics please", "turn on lyrics"]) assert.deepEqual(op(t), ["lyrics", "show"], t);
  for (const t of ["caption this", "caption this video", "show captions", "turn on captions", "what are they saying"]) assert.deepEqual(op(t), ["lyrics", "captions"], t);
  for (const t of ["stop captions", "stop the lyrics", "hide the captions", "turn off lyrics", "no more captions"]) assert.deepEqual(op(t), ["lyrics", "stop"], t);
});

test("\u201cwhat song is this\u201d stays the what's-playing command", () => {
  const m = matchCommand("what song is this");
  assert.equal((m?.steps?.[0] ?? m)?.action, "whats_playing");
});

test("voice plans: show, caption and stop; off says where to turn it on", () => {
  const S = { ...COMPANION_DEFAULTS, on: true };
  assert.deepEqual(planLyrics("show", S).tell, { op: "lyrics", arg: "show" });
  assert.deepEqual(planLyrics("captions", S).tell, { op: "lyrics", arg: "captions" });
  assert.deepEqual(planLyrics("stop", S).tell, { op: "lyrics", arg: "stop" });
  assert.equal(planLyrics("show", S).open, false);
  assert.equal(planLyrics("show", { ...S, on: false }).open, true);
  const off = planLyrics("show", { ...S, lyricsWhen: "off" });
  assert.equal(off.tell, null);
  assert.match(off.say, /Companion page/);
  assert.equal(planLyrics("stop", { ...S, lyricsWhen: "off" }).tell?.arg, "stop", "stop always works");
});

test("what song is this: the lyrics match, then the title, then what he hears", () => {
  const np = { title: "Rick Astley - Never Gonna Give You Up (Official Video)", artist: "RickAstleyVEVO" };
  assert.equal(songSay(np, { track: "Never Gonna Give You Up", artist: "Rick Astley" }, ""), "This is Never Gonna Give You Up by Rick Astley.");
  assert.equal(songSay(np, null, ""), "This is Never Gonna Give You Up by Rick Astley.");
  assert.equal(songSay({ title: "Lo-fi beats", artist: "" }, null, ""), "This is Lo-fi beats.");
  assert.match(songSay(null, null, "and I will always love you"), /I can't see a title, but I hear: \u201cand I will always love you\u201d/);
  assert.equal(songSay(null, null, ""), null, "nothing known: the caller falls back");
});

// ---------- singing along ----------


const rigIn = (state, sing) => ({ state, t: 300, clock: 1300, level: 0, sing, look: { x: 0, y: 0 }, aim: { x: 1, y: -0.3 }, vx: 0, vy: 0, facing: 1, mood: "neutral", gestureT: -1, gesture: "none", grounded: true });
const pic = (state, sing) => JSON.stringify(CHARACTERS.crt.rig(rigIn(state, sing)).layers);

test("the sung mouth opens wider as the words get louder", () => {
  assert.deepEqual([0.05, 0.2, 0.5, 0.9].map(singMouth), ["flat", "t1", "o", "t2"]);
});

test("CRT Bot mouths the words on his face and during the music moves", () => {
  assert.notEqual(pic("idle", 0.9), pic("idle", 0), "idle face");
  assert.notEqual(pic("headphones", 0.9), pic("headphones", 0), "headphones music move");
  assert.equal(pic("idle", 0), pic("idle", undefined), "not singing: the same face as before");
  assert.equal(pic("thinking", 0.9), pic("thinking", 0), "the loading screen isn't a face");
});

test("the lyrics box has a size setting: bigger by default, 100–250 %", async () => {
  const { COMPANION_DEFAULTS, decodeCompanion } = await import("../../src/lib/companion/settings.ts");
  assert.equal(COMPANION_DEFAULTS.lyricsSize, 160);
  assert.equal(decodeCompanion({ "companion.lyricsSize": "400" }).lyricsSize, 250);
  assert.equal(decodeCompanion({ "companion.lyricsSize": "10" }).lyricsSize, 100);
  const { lyricsBoxH } = await import("../../src/companion/lyricsSize.ts");
  assert.ok(lyricsBoxH(200) > lyricsBoxH(100));
});
