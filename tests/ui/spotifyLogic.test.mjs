// Spotify for Argus, the pure parts: its settings (this PC's own key, sane defaults, DJ off, ducking at 25%), the
// redirect address (127.0.0.1, never localhost), the DJ line, "who sings this", the listening log's answers, when
// to duck, the popup card on a song change (art only as a data: picture, Like / Skip buttons) and how "play …" is
// routed. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPOTIFY_DEFAULTS, SPOTIFY_KEY, decodeSpotify, encodeSpotify, redirectUri, validClientId } from "../../src/lib/spotify/settings.ts";
import { aboutSay, djLine, DJ_LINES, historySay, playRoute, shouldDuck, songCard, SONG_CARD_ID } from "../../src/lib/spotify/talk.ts";
import { cleanPanel } from "../../src/lib/argus/talk/hud.ts";
import { duckNow } from "../../src/lib/argus/talk/welcomePlan.ts";

const ID = "0123456789abcdef0123456789abcdef";

test("settings: defaults, this PC's own key, bad values cleaned", () => {
  assert.ok(SPOTIFY_KEY.startsWith("device."), "never synced");
  const d = decodeSpotify({});
  assert.deepEqual(d, SPOTIFY_DEFAULTS);
  assert.equal(d.dj, false, "DJ announcements are off by default");
  assert.equal(d.duck, 25, "ducks to about 25%");
  assert.equal(d.port, 43117);
  const s = decodeSpotify({ [SPOTIFY_KEY]: JSON.stringify({ clientId: ` ${ID} `, port: 80, duck: 300, dj: true, device: "  DESKTOP-OMNEX " }) });
  assert.equal(s.clientId, ID);
  assert.equal(s.port, 1024);
  assert.equal(s.duck, 90);
  assert.equal(s.dj, true);
  assert.equal(s.device, "DESKTOP-OMNEX");
  assert.equal(decodeSpotify({ [SPOTIFY_KEY]: JSON.stringify({ clientId: "not-an-id" }) }).clientId, "");
  assert.equal(decodeSpotify({ [SPOTIFY_KEY]: "{broken" }).duck, 25);
  assert.deepEqual(decodeSpotify({ [SPOTIFY_KEY]: encodeSpotify(s) }), s);
  assert.ok(validClientId(ID) && !validClientId("abc"));
  assert.equal(redirectUri(43117), "http://127.0.0.1:43117/callback");
  assert.doesNotMatch(redirectUri(43117), /localhost/);
});

test("the DJ line: the song and artist, the form of address, never the same line twice in a row", () => {
  const song = { title: "Back In Black", artist: "AC/DC", album: "Back In Black" };
  const lines = new Set();
  let prev = "";
  for (let i = 0; i < 30; i++) {
    const l = djLine(song, { address: "sir", witty: true }, () => (i * 0.37) % 1);
    assert.match(l, /Back In Black/);
    assert.notEqual(l, prev, "never back to back");
    assert.doesNotMatch(l, /\{[tra]\}/, "every blank filled");
    prev = l;
    lines.add(l);
  }
  assert.ok(lines.size >= 3, "varied");
  assert.ok([...lines].some((l) => l.includes(", sir")), "his form of address");
  assert.match(djLine(song, { address: "none", witty: false }), /^(Now playing|This is) Back In Black by AC\/DC\.$/);
  assert.match(djLine({ title: "Intro", artist: "", album: "" }, { address: "none", witty: true }), /Intro/);
  assert.ok(DJ_LINES.witty.every((l) => l.length < 70), "short lines");
});

test("who sings this, what album, what's this song", () => {
  const s = { title: "Under Pressure", artist: "Queen and David Bowie", album: "Hot Space" };
  assert.equal(aboutSay(s, "artist"), "That's Queen and David Bowie. The song is Under Pressure.");
  assert.equal(aboutSay(s, "album"), "It's from Hot Space, by Queen and David Bowie.");
  assert.equal(aboutSay(s, "song"), "This is Under Pressure by Queen and David Bowie, from Hot Space.");
  assert.equal(aboutSay(null, "artist"), "Nothing is playing on Spotify right now.");
  assert.match(aboutSay({ title: "X", artist: "", album: "" }, "album"), /can't tell which album/);
});

test("the listening log's answers", () => {
  const now = new Date(2026, 11, 27, 20, 0).getTime();
  const p = (d, h, m, title, artist) => ({ at: new Date(2026, 11, d, h, m).getTime(), title, artist, album: "" });
  const plays = [p(26, 15, 30, "Under Pressure", "Queen"), p(26, 14, 0, "Bohemian Rhapsody", "Queen")];
  assert.match(historySay(plays, "yesterday afternoon", "", now), /^Yesterday afternoon you played Under Pressure by Queen at 3:30\s?PM and Bohemian Rhapsody by Queen at 2:00\s?PM\.$/);
  assert.match(historySay(plays.slice(0, 1), "yesterday afternoon", "", now), /^Yesterday afternoon you played Under Pressure by Queen, at 3:30\s?PM\.$/);
  assert.equal(historySay([], "this morning", "", now), "I don't have any songs from this morning in your listening log.");
  assert.match(historySay(plays, "", "queen", now), /^You last played Under Pressure by Queen yesterday at 3:30\s?PM\.$/);
  assert.equal(historySay([], "", "drake", now), "I don't have drake in your listening log.");
  const many = [1, 2, 3, 4, 5].map((i) => p(27, 9, i, `Song ${i}`, "X"));
  assert.match(historySay(many, "today", "", now), /That's the last three of 5\.$/);
});

test("ducking: the welcome song's rule, only while Spotify plays and the switch is on", () => {
  const busy = duckNow({ phase: "speaking", status: "", partial: "" }, false);
  assert.equal(shouldDuck(true, true, busy), true);
  assert.equal(shouldDuck(false, true, busy), false, "switch off");
  assert.equal(shouldDuck(true, false, busy), false, "paused");
  assert.equal(shouldDuck(true, true, duckNow({ phase: "wake", status: "", partial: "" }, false)), false, "waiting for the wake word doesn't duck");
});

test("the popup card on a song change", () => {
  const art = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
  const c = cleanPanel(songCard({ title: "Hotline Bling", artist: "Drake", album: "Views", art }));
  assert.equal(c.id, SONG_CARD_ID);
  assert.equal(c.big, "Hotline Bling");
  assert.equal(c.sub, "Drake · Views");
  assert.equal(c.art, art);
  assert.ok(c.ttlMs > 0 && c.ttlMs <= 12_000, "fades by itself");
  assert.deepEqual(c.buttons.map((b) => [b.label, b.action]), [["Like", "sp:like"], ["Skip", "sp:next"]]);
  const liked = cleanPanel(songCard({ title: "X", artist: "Y", album: "", liked: true }));
  assert.equal(liked.buttons[0].label, "Liked");
  assert.equal(liked.art, undefined);
  const evil = cleanPanel({ ...songCard({ title: "X", artist: "Y", album: "" }), art: "https://evil.example/a.jpg" });
  assert.equal(evil.art, undefined, "only data: pictures");
  const bad = cleanPanel({ ...songCard({ title: "X", artist: "Y", album: "" }), buttons: [{ label: "Run", action: "sp:rm -rf" }] });
  assert.equal(bad.buttons, undefined, "unknown actions dropped");
});

test("play: Spotify's own search when connected, the old way otherwise", () => {
  assert.equal(playRoute(true, ""), "api");
  assert.equal(playRoute(true, "spotify"), "api");
  assert.equal(playRoute(true, "youtube"), "fallback");
  assert.equal(playRoute(false, ""), "fallback");
});
