// Spotify by voice (owner's answer 3, 2026-12-27): the phrases for control and the queue, the library (removing and
// deleting ask first), questions about the song, the listening log and the settings; "play …" keeps the everyday
// rule and playKind() reads what kind of thing was asked for. With the companion's and Argus Control's phrases in,
// plain "pause", "next song", "volume up", "shuffle the lights", "whats in the queue" and "repeat the last command"
// stay theirs. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeStep, matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { installArgusControl } from "../../src/lib/voice/argusControlCommands.ts";
import { installSpotify } from "../../src/lib/voice/spotifyCommands.ts";
import { playKind, playlistName, secondsOf, spotifyRule, timeRange } from "../../src/lib/spotify/parse.ts";

installCompanion();
installArgusControl();
installSpotify();

const step = (t) => {
  const m = matchCommand(t);
  return m?.steps?.[0] ?? m;
};
const spot = (t) => {
  const s = step(t);
  return s && (s.action === "spotify" || s.action === "spotify_confirm") ? { confirm: s.action === "spotify_confirm", ...s.args } : null;
};

test("control: only with Spotify named; plain media commands stay the media keys", () => {
  const cases = {
    "pause spotify": { op: "pause" },
    "hey argus pause spotify": { op: "pause" },
    "resume spotify": { op: "resume" },
    "play spotify": { op: "resume" },
    "skip on spotify": { op: "next" },
    "spotify next song": { op: "next" },
    "previous song on spotify": { op: "previous" },
    "set spotify volume to 40": { op: "volume", how: "to", n: "40" },
    "spotify volume 70 percent": { op: "volume", how: "to", n: "70" },
    "turn spotify up": { op: "volume", how: "up" },
    "spotify quieter": { op: "volume", how: "down" },
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(spot(said), { confirm: false, ...want }, said);
  assert.equal(step("pause")?.action, "media");
  assert.equal(step("next song")?.action, "media");
  assert.equal(step("volume up")?.action, "volume");
  assert.equal(step("turn the music up")?.action, "volume");
});

test("shuffle, repeat and seek", () => {
  const cases = {
    "shuffle on": { op: "shuffle", on: true },
    "turn on shuffle": { op: "shuffle", on: true },
    shuffle: { op: "shuffle", on: true },
    "shuffle my music": { op: "shuffle", on: true },
    "turn off shuffle": { op: "shuffle", on: false },
    "stop shuffling": { op: "shuffle", on: false },
    "repeat this song": { op: "repeat", mode: "track" },
    "put this song on repeat": { op: "repeat", mode: "track" },
    "repeat on": { op: "repeat", mode: "context" },
    "repeat the playlist": { op: "repeat", mode: "context" },
    "turn off repeat": { op: "repeat", mode: "off" },
    "skip ahead 30 seconds": { op: "seek", how: "ahead", n: "30" },
    "fast forward 1 minute": { op: "seek", how: "ahead", n: "60" },
    "go back ten seconds": { op: "seek", how: "back", n: "10" },
    "rewind 15 seconds": { op: "seek", how: "back", n: "15" },
    "go to 1:20": { op: "seek", how: "to", n: "80" },
    "jump to 2 minutes": { op: "seek", how: "to", n: "120" },
    "restart this song": { op: "seek", how: "to", n: "0" },
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(spot(said), { confirm: false, ...want }, said);
  assert.equal(spot("shuffle the lights"), null, "the lights' shuffle stays Argus Control's");
  assert.equal(step("shuffle the lights")?.args?.op, "rgb_shuffle");
  assert.equal(spot("go to chrome"), null, "not a time: the everyday rule");
  assert.equal(spot("repeat the last command"), null);
  assert.equal(step("repeat the last command")?.action, "repeat");
});

test("the queue", () => {
  assert.deepEqual(spot("queue bohemian rhapsody next"), { confirm: false, op: "queue_add", query: "bohemian rhapsody" });
  assert.deepEqual(spot("add hotline bling to my queue"), { confirm: false, op: "queue_add", query: "hotline bling" });
  assert.deepEqual(spot("play under pressure next"), { confirm: false, op: "queue_add", query: "under pressure" });
  assert.deepEqual(spot("what's in my queue"), { confirm: false, op: "queue_list" });
  assert.deepEqual(spot("what's up next"), { confirm: false, op: "queue_list" });
  assert.equal(step("whats in the queue")?.action, "automation_status", "Omnex's own task queue stays");
  assert.equal(spot("queue"), null);
});

test("the library: liking and adding right away, removing and deleting ask first", () => {
  assert.deepEqual(spot("like this song"), { confirm: false, op: "like" });
  assert.deepEqual(spot("i love this track"), { confirm: false, op: "like" });
  assert.deepEqual(spot("save this to my liked songs"), { confirm: false, op: "like" });
  assert.equal(spot("i like it"), null, "small talk stays small talk");
  assert.deepEqual(spot("unlike this"), { confirm: true, op: "unlike" });
  assert.deepEqual(spot("add this to my chill playlist"), { confirm: false, op: "add", name: "chill" });
  assert.deepEqual(spot("add this song to road trip"), { confirm: false, op: "add", name: "road trip" });
  assert.deepEqual(spot("make a playlist called Road Trip"), { confirm: false, op: "create", name: "road trip" });
  assert.deepEqual(spot("create a new playlist named gym 2"), { confirm: false, op: "create", name: "gym 2" });
  assert.deepEqual(spot("remove this from my chill playlist"), { confirm: true, op: "remove", name: "chill" });
  assert.deepEqual(spot("delete my gym playlist"), { confirm: true, op: "delete", name: "gym" });
  assert.deepEqual(spot("delete the playlist called old stuff"), { confirm: true, op: "delete", name: "old stuff" });
  assert.equal(spot("create a protocol called movie night that dims the lights"), null, "protocols stay Argus Control's");
});

test("asking first: the plan says what will happen", () => {
  const m = step("delete my gym playlist");
  assert.equal(m.action, "spotify_confirm");
  assert.equal(describeStep(m), "Delete the gym playlist");
  assert.equal(describeStep(step("remove this from chill")), "Remove this song from chill");
  assert.equal(describeStep(step("unlike this song")), "Remove this song from your liked songs");
});

test("about the song, the listening log, DJ and setup", () => {
  assert.deepEqual(spot("who sings this"), { confirm: false, op: "about", what: "artist" });
  assert.deepEqual(spot("who is this song by"), { confirm: false, op: "about", what: "artist" });
  assert.deepEqual(spot("what album is this from"), { confirm: false, op: "about", what: "album" });
  assert.deepEqual(spot("what was that song I played yesterday afternoon"), { confirm: false, op: "history", when: "yesterday afternoon" });
  assert.deepEqual(spot("what did I listen to this morning"), { confirm: false, op: "history", when: "this morning" });
  assert.deepEqual(spot("when did I last play hotline bling"), { confirm: false, op: "history", q: "hotline bling", when: "" });
  assert.deepEqual(spot("turn on dj mode"), { confirm: false, op: "dj", on: true });
  assert.deepEqual(spot("stop announcing songs"), { confirm: false, op: "dj", on: false });
  assert.deepEqual(spot("connect spotify"), { confirm: false, op: "setup" });
  assert.deepEqual(spot("disconnect spotify"), { confirm: false, op: "disconnect" });
  assert.equal(spot("whats playing"), null, "the everyday question stays (its handler asks Spotify first)");
});

test("play: the everyday rule, and what kind of thing was asked for", () => {
  assert.deepEqual(step("play bohemian rhapsody")?.args, { query: "bohemian rhapsody" });
  assert.deepEqual(step("play drake on spotify")?.args, { query: "drake", app: "spotify" });
  assert.deepEqual(playKind("bohemian rhapsody"), { kind: "any", q: "bohemian rhapsody" });
  assert.deepEqual(playKind("my gym playlist"), { kind: "mine", q: "gym" });
  assert.deepEqual(playKind("the gym playlist"), { kind: "mine", q: "gym" });
  assert.deepEqual(playKind("my playlist called chill vibes"), { kind: "mine", q: "chill vibes" });
  assert.deepEqual(playKind("the album abbey road"), { kind: "album", q: "abbey road" });
  assert.deepEqual(playKind("abbey road album"), { kind: "album", q: "abbey road" });
  assert.deepEqual(playKind("songs by drake"), { kind: "artist", q: "drake" });
  assert.deepEqual(playKind("the song yesterday"), { kind: "track", q: "yesterday" });
  assert.deepEqual(playKind("drake on spotify"), { kind: "any", q: "drake" });
});

test("small parsers", () => {
  assert.equal(secondsOf("1 20"), 80);
  assert.equal(secondsOf("2 minutes"), 120);
  assert.equal(secondsOf("1 minute 20 seconds"), 80);
  assert.equal(secondsOf("90 seconds"), 90);
  assert.equal(secondsOf("half a minute"), 30);
  assert.equal(secondsOf("chrome"), null);
  assert.equal(playlistName("my chill playlist"), "chill");
  assert.equal(playlistName("the playlist called gym"), "gym");
  assert.equal(spotifyRule(""), null);
});

test("time ranges for the listening log", () => {
  const now = new Date(2026, 11, 27, 20, 0); // Sunday evening
  const at = (d, h) => new Date(2026, 11, d, h, 0).getTime();
  assert.deepEqual(timeRange("yesterday afternoon", now), { from: at(26, 12), to: at(26, 18), say: "yesterday afternoon" });
  assert.deepEqual(timeRange("this morning", now), { from: at(27, 5), to: at(27, 12), say: "this morning" });
  const night = timeRange("last night", now);
  assert.equal(night.from, at(26, 18));
  assert.equal(night.say, "last night");
  assert.equal(timeRange("today", now).from, at(27, 0));
  assert.ok(timeRange("today", now).to <= now.getTime() + 1, "never in the future");
  const tue = timeRange("on tuesday", now);
  assert.equal(tue.from, at(22, 0));
  assert.equal(tue.say, "on Tuesday");
  assert.equal(timeRange("", now).say, "this week");
});
