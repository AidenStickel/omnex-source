// Voice library: one list from Kokoro, the local speech servers and the voice lab's library file; filters,
// favorites, voice-command switching and the fast-voice rule. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentVoiceKey,
  facets,
  fallbackNotice,
  filterVoices,
  findVoice,
  kokoroVoices,
  looksLikeVoiceQuery,
  mainVoicePrefs,
  mergeVoices,
  parseKeyList,
  parseLibrary,
  parseServerVoices,
  pushRecent,
  replyEngine,
  sortVoices,
  speedHint,
  stepVoice,
  toggleFavorite,
  LIBRARY_KEYS,
  ORPHEUS_URL,
  CHATTERBOX_URL,
  BRITISH_ASSISTANT_ID,
  BRITISH_ASSISTANT_KEY,
  mainVoiceLabel,
  quickSid,
  quickVoiceName,
  ORPHEUS_FALLBACK_URL,
  BRITISH_ASSISTANT_FALLBACK_ID,
  engineForUrl,
  serverChain,
} from "../../src/lib/voice/library.ts";
import { matchCommand, ACTIONS } from "../../src/lib/voice/commands.ts";
import { decodePrefs, DEFAULT_PREFS, PREF_KEYS } from "../../src/lib/voice/engines.ts";

const KOKORO = ["af_alloy", "af_aoede", "af_bella", "af_heart", "am_adam", "bf_emma", "bm_george"];
// sherpa-onnx's Kokoro v1.0 table (speaker-id order), as voice_tts.rs lists it.
const KOKORO_V1 = ["af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa", "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis"];

const LIB = {
  voices: [
    { id: "storyteller", name: "Storyteller", gender: "male", accent: "British", styles: ["storyteller", "warm"], description: "A warm voice for long stories.", engine: "orpheus", source: "designed", reference: "refs/storyteller.wav", preview: "previews/storyteller.wav" },
    { id: "noir", name: "Noir Narrator", gender: "male", accent: "US", styles: ["noir", "narrator", "gravelly"], description: "Rain on the window.", engine: "orpheus", source: "designed", preview: "previews/noir.wav", effect: "radio" },
    { id: "reader-ann", name: "Ann the Reader", gender: "female", accent: "US", styles: ["calm", "audiobook"], description: "A gentle reading voice.", engine: "orpheus", source: "public-domain", credits: "LibriVox reader Ann Example, public domain", preview: "previews/ann.wav" },
    { id: "assistant-uk", name: "Calm Assistant", gender: "female", accent: "British", styles: ["calm", "assistant"], description: "A calm AI assistant.", engine: "orpheus", source: "designed" },
    { id: "famous", name: "Movie Star", gender: "male", accent: "US", styles: ["actor"], description: "Sounds like a film star.", engine: "orpheus", source: "celebrity" },
    { id: "heart-tagged", name: "Heart", engine: "kokoro", reference: "af_heart", styles: ["cheerful", "helper"], description: "Cheerful helper.", source: "designed" },
  ],
};

const SERVER_RICH = {
  voices: [
    { id: "char:storyteller", name: "Storyteller", gender: "male", accent: "British", styles: ["storyteller"], description: "From the server.", source: "designed", preview: "/v1/voices/char:storyteller/preview" },
    { id: "char:robot", name: "Ship Computer", gender: "neutral", accent: "US", styles: ["robotic", "sci-fi", "computer"], description: "A robotic sci-fi computer.", source: "designed" },
    "tara",
    { id: "leo" },
  ],
};

function sources({ orpheusUp = true, chatterboxUp = true, orpheusRaw = SERVER_RICH, chatterboxRaw = ["default"], library = LIB, kokoroReady = true } = {}) {
  return {
    kokoro: { ready: kokoroReady, voices: KOKORO },
    servers: [
      { engine: "orpheus", url: ORPHEUS_URL, ready: orpheusUp, raw: orpheusUp ? orpheusRaw : null },
      { engine: "chatterbox", url: CHATTERBOX_URL, ready: chatterboxUp, raw: chatterboxUp ? chatterboxRaw : null },
    ],
    library: { found: !!library, raw: library },
  };
}

// ---------- sources ----------

test("Kokoro voices get names, gender, accent, a speaker id and the instant speed hint", () => {
  const v = kokoroVoices(KOKORO, true);
  assert.equal(v.length, KOKORO.length);
  const heart = v.find((x) => x.id === "af_heart");
  assert.equal(heart.key, "kokoro:af_heart");
  assert.equal(heart.name, "Heart");
  assert.equal(heart.gender, "female");
  assert.equal(heart.accent, "US");
  assert.equal(heart.sid, 3);
  assert.equal(heart.engine, "kokoro");
  assert.equal(heart.available, true);
  assert.equal(speedHint(heart.engine), "instant");
  const george = v.find((x) => x.id === "bm_george");
  assert.equal(george.accent, "British");
  assert.equal(george.gender, "male");
  assert.equal(kokoroVoices(KOKORO, false)[0].available, false);
});

test("server voices: rich metadata, plain name lists and the {data:[...]} shape", () => {
  const rich = parseServerVoices(SERVER_RICH, { engine: "orpheus", url: ORPHEUS_URL });
  const st = rich.find((v) => v.id === "char:storyteller");
  assert.equal(st.key, "orpheus:storyteller");
  assert.deepEqual(st.styles, ["storyteller"]);
  assert.deepEqual(st.preview, { kind: "server", path: "/v1/voices/char:storyteller/preview" });
  assert.equal(st.original, true);
  assert.equal(speedHint(st.engine), "realistic, slower");
  const tara = rich.find((v) => v.id === "tara");
  assert.equal(tara.name, "Tara");
  assert.equal(tara.gender, "female", "Orpheus's built-in voices have known genders");
  assert.equal(rich.find((v) => v.id === "leo").gender, "male");

  const plain = parseServerVoices(["default", "british-female"], { engine: "chatterbox", url: CHATTERBOX_URL });
  assert.deepEqual(plain.map((v) => v.id), ["default", "british-female"]);
  assert.equal(plain[1].name, "British Female");
  assert.equal(plain[0].serverUrl, CHATTERBOX_URL);

  const data = parseServerVoices({ data: [{ voice_id: "mia" }, { name: "zac" }] }, { engine: "orpheus", url: ORPHEUS_URL });
  assert.deepEqual(data.map((v) => v.id), ["mia", "zac"]);

  for (const bad of [null, undefined, 42, "x", { nothing: 1 }, [{}], [""]]) assert.deepEqual(parseServerVoices(bad, { engine: "orpheus", url: ORPHEUS_URL }), [], JSON.stringify(bad));
});

test("library file entries: designed voices are Original, public-domain readers keep credits and a likeness note, celebrity copies are skipped", () => {
  const { voices, skipped } = parseLibrary(LIB);
  const st = voices.find((v) => v.key === "orpheus:storyteller");
  assert.equal(st.original, true);
  assert.equal(st.source, "designed");
  assert.deepEqual(st.preview, { kind: "file", path: "previews/storyteller.wav" });
  const ann = voices.find((v) => v.key === "orpheus:reader-ann");
  assert.equal(ann.source, "public-domain");
  assert.equal(ann.original, false);
  assert.match(ann.credits, /LibriVox reader Ann Example/);
  assert.ok(ann.likeness && /public-domain/i.test(ann.likeness), "likeness note");
  assert.equal(voices.find((v) => v.key === "orpheus:noir").effect, "radio");
  assert.ok(!voices.some((v) => v.id.includes("famous")), "copies of real actors are never offered");
  assert.ok(skipped.some((s) => /Movie Star/.test(s)), skipped.join("; "));
  // A plain array works too; bad files give nothing.
  assert.equal(parseLibrary(LIB.voices).voices.length, voices.length);
  assert.deepEqual(parseLibrary("nope").voices, []);
  assert.deepEqual(parseLibrary({ voices: [{ name: "no id" }] }).voices, []);
});

test("public-domain voices without named credits still say where they came from", () => {
  const { voices } = parseLibrary([{ id: "pd1", name: "Old Reader", engine: "orpheus", source: "public-domain" }]);
  assert.ok(voices[0].credits.length > 0);
  assert.ok(voices[0].likeness);
});

test("merge: one list, server and library copies of the same character become one card", () => {
  const { voices, notes } = mergeVoices(sources());
  const keys = voices.map((v) => v.key);
  assert.equal(new Set(keys).size, keys.length, "no duplicates");
  const st = voices.filter((v) => v.key === "orpheus:storyteller");
  assert.equal(st.length, 1);
  assert.equal(st[0].id, "char:storyteller", "the server's own id is used to speak");
  assert.deepEqual(st[0].preview, { kind: "file", path: "previews/storyteller.wav" }, "the local preview file wins");
  assert.ok(st[0].styles.includes("warm") && st[0].styles.includes("storyteller"), "styles from both");
  assert.deepEqual([...st[0].origin].sort(), ["file", "server"]);
  assert.equal(st[0].available, true);
  // Library-only characters speak through their engine with a char: id.
  const noir = voices.find((v) => v.key === "orpheus:noir");
  assert.equal(noir.id, "char:noir");
  assert.equal(noir.serverUrl, ORPHEUS_URL);
  // Kokoro entry in the file adds tags to the installed Kokoro voice instead of a new card.
  const heart = voices.find((v) => v.key === "kokoro:af_heart");
  assert.ok(heart.styles.includes("cheerful"));
  assert.equal(voices.filter((v) => v.name === "Heart").length, 1);
  assert.ok(voices.some((v) => v.key === "chatterbox:default"));
  assert.ok(voices.some((v) => v.key === "orpheus:robot"));
  assert.ok(Array.isArray(notes));
});

test("merge: servers that are down still show library voices, marked unavailable, with a note", () => {
  const { voices, notes } = mergeVoices(sources({ orpheusUp: false, chatterboxUp: false }));
  assert.ok(!voices.some((v) => v.key === "orpheus:robot"), "server-only voices are gone while it's down");
  const noir = voices.find((v) => v.key === "orpheus:noir");
  assert.equal(noir.available, false);
  assert.ok(voices.filter((v) => v.engine === "kokoro").every((v) => v.available));
  assert.ok(notes.some((n) => /Orpheus/.test(n) && /isn't running/.test(n)), notes.join(" | "));
});

test("merge: a server that returns only names, and no library file", () => {
  const { voices } = mergeVoices(sources({ orpheusRaw: ["tara", "leo"], library: null }));
  assert.ok(voices.some((v) => v.key === "orpheus:tara" && v.available));
  assert.ok(voices.some((v) => v.key === "kokoro:af_heart"));
  assert.ok(!voices.some((v) => v.key === "orpheus:noir"));
});

// ---------- filters, search, sort ----------

test("filters by gender, accent, style, engine and favorites; search covers names, styles and descriptions", () => {
  const { voices } = mergeVoices(sources());
  const british = filterVoices(voices, { accent: "british" }, []);
  assert.ok(british.length >= 3 && british.every((v) => v.accent === "British"));
  assert.ok(filterVoices(voices, { gender: "female" }, []).every((v) => v.gender === "female"));
  assert.ok(filterVoices(voices, { engine: "kokoro" }, []).every((v) => v.engine === "kokoro"));
  assert.deepEqual(filterVoices(voices, { style: "noir" }, []).map((v) => v.key), ["orpheus:noir"]);
  assert.deepEqual(filterVoices(voices, { q: "rain window" }, []).map((v) => v.key), ["orpheus:noir"]);
  assert.deepEqual(filterVoices(voices, { q: "robotic" }, []).map((v) => v.key), ["orpheus:robot"]);
  assert.deepEqual(filterVoices(voices, { favorites: true }, ["orpheus:noir", "missing:x"]).map((v) => v.key), ["orpheus:noir"]);
  assert.equal(filterVoices(voices, {}, []).length, voices.length);
  const f = facets(voices);
  assert.ok(f.accents.includes("British") && f.accents.includes("US"));
  assert.ok(f.styles.includes("noir"));
  assert.ok(f.engines.includes("kokoro") && f.engines.includes("orpheus"));
  assert.ok(f.genders.includes("female"));
});

test("sort by name, or by recently used first", () => {
  const { voices } = mergeVoices(sources());
  const byName = sortVoices(voices, "name", []);
  const names = byName.map((v) => v.name.toLowerCase());
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  const recent = sortVoices(voices, "recent", ["orpheus:noir", "kokoro:bm_george"]);
  assert.deepEqual(recent.slice(0, 2).map((v) => v.key), ["orpheus:noir", "kokoro:bm_george"]);
  assert.equal(recent.length, voices.length);
});

// ---------- favorites and recent (saved per computer) ----------

test("favorites and recent voices round-trip through the saved setting", () => {
  assert.ok(LIBRARY_KEYS.favorites.startsWith("device."));
  assert.ok(LIBRARY_KEYS.recent.startsWith("device."));
  assert.ok(LIBRARY_KEYS.path.startsWith("device."));
  let favs = parseKeyList(undefined);
  assert.deepEqual(favs, []);
  favs = toggleFavorite(favs, "orpheus:noir");
  favs = toggleFavorite(favs, "kokoro:af_heart");
  const saved = JSON.stringify(favs);
  assert.deepEqual(parseKeyList(saved), ["orpheus:noir", "kokoro:af_heart"]);
  assert.deepEqual(toggleFavorite(parseKeyList(saved), "orpheus:noir"), ["kokoro:af_heart"]);
  assert.deepEqual(parseKeyList("not json"), []);
  assert.deepEqual(parseKeyList('[1, "a", null, "a", "b"]'), ["a", "b"]);
  let r = [];
  for (const k of ["a", "b", "c", "a"]) r = pushRecent(r, k, 3);
  assert.deepEqual(r, ["a", "c", "b"]);
});

// ---------- main voice ----------

test("using a voice sets the right engine and voice; the current voice is found again", () => {
  const { voices } = mergeVoices(sources());
  const heart = voices.find((v) => v.key === "kokoro:af_heart");
  assert.deepEqual(mainVoicePrefs(heart), { speaking: "natural", naturalSid: 3 });
  const noir = voices.find((v) => v.key === "orpheus:noir");
  assert.deepEqual(mainVoicePrefs(noir), { speaking: "server", serverUrl: ORPHEUS_URL, serverVoice: "char:noir" });
  const cb = voices.find((v) => v.key === "chatterbox:default");
  assert.deepEqual(mainVoicePrefs(cb), { speaking: "server", serverUrl: CHATTERBOX_URL, serverVoice: "default" });
  assert.equal(currentVoiceKey({ speaking: "natural", naturalSid: 3, serverUrl: ORPHEUS_URL, serverVoice: "tara" }, KOKORO), "kokoro:af_heart");
  assert.equal(currentVoiceKey({ speaking: "server", naturalSid: 3, serverUrl: ORPHEUS_URL, serverVoice: "char:noir" }, KOKORO), "orpheus:noir");
  assert.equal(currentVoiceKey({ speaking: "server", naturalSid: 3, serverUrl: "http://127.0.0.1:8092/", serverVoice: "default" }, KOKORO), "chatterbox:default");
});

// ---------- voice commands (zero tokens) ----------

const cmd = (t) => matchCommand(t);
const lib = (t, op, query) => {
  const s = cmd(t);
  assert.ok(s, `no match for "${t}"`);
  assert.equal(s.action, "voice_library", `"${t}" → ${s.action} ${JSON.stringify(s.args)}`);
  assert.equal(s.args.op, op, `"${t}" op`);
  if (query !== undefined) assert.equal(s.args.query ?? "", query, `"${t}" query`);
};

test("voice-library phrases are understood without AI", () => {
  assert.ok(ACTIONS.some((a) => a.id === "voice_library"));
  lib("open the voice library", "open");
  lib("show me the voice library", "open");
  lib("switch to the storyteller voice", "use", "storyteller");
  lib("use the noir voice", "use", "noir");
  lib("change the voice to wise elder", "use", "wise elder");
  lib("use the British assistant", "use", "british assistant");
  lib("switch to the hype host", "use", "hype host");
  lib("next voice", "next");
  lib("try another voice", "next");
  lib("previous voice", "previous");
  lib("list voices", "list");
  lib("what voices do you have", "list");
  lib("preview the noir voice", "preview", "noir");
  lib("what does the storyteller voice sound like", "preview", "storyteller");
  lib("preview this voice", "preview", "");
  lib("favorite this voice", "favorite", "");
  lib("favourite the noir voice", "favorite", "noir");
  lib("unfavorite this voice", "unfavorite", "");
});

test("older voice and app phrases keep their meaning", () => {
  assert.equal(cmd("use a female voice").action, "voice_set");
  assert.equal(cmd("use a british voice").action, "voice_set");
  assert.equal(cmd("use a british male voice").action, "voice_set");
  assert.equal(cmd("switch to claude").action, "switch_model");
  assert.equal(cmd("use the dark theme")?.action ?? null, cmd("use dark theme")?.action ?? null);
  assert.notEqual(cmd("use the dark theme")?.action, "voice_library");
  assert.notEqual(cmd("switch to the code page")?.action, "voice_library");
  assert.equal(cmd("next song").action, "media");
  // The voice settings moved from Settings to the Voice page; the phrase still opens them.
  assert.equal(cmd("open voice settings").args.page, "voicecontrol");
});

test("fuzzy voice matching on names, styles and accents", () => {
  const { voices } = mergeVoices(sources());
  assert.equal(findVoice(voices, "storyteller").key, "orpheus:storyteller");
  assert.equal(findVoice(voices, "the noir voice").key, "orpheus:noir");
  assert.equal(findVoice(voices, "noir narator").key, "orpheus:noir", "near spelling");
  assert.equal(findVoice(voices, "british assistant").key, BRITISH_ASSISTANT_KEY, "the owner's main voice");
  assert.equal(findVoice(voices, "calm assistant").key, "orpheus:assistant-uk");
  assert.equal(findVoice(voices, "robotic computer").key, "orpheus:robot");
  assert.equal(findVoice(voices, "george").key, "kokoro:bm_george");
  assert.equal(findVoice(voices, "zebra pancake"), null);
  assert.equal(findVoice(voices, ""), null);
});

test("next and previous voice wrap around the available voices only", () => {
  const { voices } = mergeVoices(sources({ orpheusUp: false, chatterboxUp: false }));
  const list = sortVoices(voices, "name", []);
  const avail = list.filter((v) => v.available);
  const first = avail[0];
  assert.equal(stepVoice(list, first.key, 1).key, avail[1].key);
  assert.equal(stepVoice(list, first.key, -1).key, avail[avail.length - 1].key);
  assert.equal(stepVoice(list, "nothing:here", 1).key, avail[0].key);
  assert.ok(list.some((v) => !v.available));
  for (let i = 0, k = first.key; i < avail.length * 2; i++) {
    k = stepVoice(list, k, 1).key;
    assert.ok(avail.some((v) => v.key === k), "never steps onto a voice that can't speak");
  }
  assert.equal(stepVoice([], "x", 1), null);
});

test("the no-'voice' form only fires for words that name a voice", () => {
  assert.ok(looksLikeVoiceQuery("british assistant", []));
  assert.ok(looksLikeVoiceQuery("storyteller", []));
  assert.ok(looksLikeVoiceQuery("ann the reader", ["Ann the Reader"]));
  assert.ok(!looksLikeVoiceQuery("dark theme", []));
  assert.ok(!looksLikeVoiceQuery("code page", []));
});

// ---------- speed honesty ----------

test("fast-voice rule: short replies stay on Kokoro when the main voice is slow; answers use the chosen voice", () => {
  assert.ok(PREF_KEYS.fastQuick.startsWith("device.voice."));
  assert.equal(decodePrefs({}).fastQuick, true, "on by default");
  assert.equal(decodePrefs({ [PREF_KEYS.fastQuick]: "0" }).fastQuick, false);
  const base = { speaking: "server", fastQuick: true, naturalReady: true };
  assert.equal(replyEngine({ ...base, long: false }), "natural");
  assert.equal(replyEngine({ ...base, long: true }), "server");
  assert.equal(replyEngine({ ...base, long: false, fastQuick: false }), "server");
  assert.equal(replyEngine({ ...base, long: false, naturalReady: false }), "server", "no Kokoro: the chosen voice says it");
  assert.equal(replyEngine({ speaking: "natural", fastQuick: true, naturalReady: true, long: false }), "natural");
  assert.equal(replyEngine({ speaking: "cloud", fastQuick: true, naturalReady: true, long: false }), "cloud");
  assert.equal(replyEngine({ speaking: "off", fastQuick: true, naturalReady: true, long: true }), "off");
});

test("a speech server that isn't running falls back to Kokoro and says so once", () => {
  let st = { told: false };
  let r = fallbackNotice(st, { wantServer: true, serverUp: false, serverName: "Orpheus", naturalReady: true });
  assert.match(r.say, /Orpheus/);
  assert.match(r.say, /Kokoro/);
  st = r.state;
  r = fallbackNotice(st, { wantServer: true, serverUp: false, serverName: "Orpheus", naturalReady: true });
  assert.equal(r.say, null, "only once");
  r = fallbackNotice(r.state, { wantServer: true, serverUp: true, serverName: "Orpheus", naturalReady: true });
  assert.equal(r.say, null);
  assert.equal(r.state.told, false, "back up: will tell again next time");
  r = fallbackNotice(r.state, { wantServer: true, serverUp: false, serverName: "Orpheus", naturalReady: false });
  assert.match(r.say, /this computer's voice/);
  assert.equal(fallbackNotice({ told: false }, { wantServer: false, serverUp: false, serverName: "Orpheus", naturalReady: true }).say, null);
});

// ---------- the owner's main voice ----------

test("the British Assistant (Orpheus clone of a public-domain LibriVox reader) is the default main voice", () => {
  const { voices } = mergeVoices(sources({ orpheusUp: false, chatterboxUp: false, library: null }));
  const ba = voices.find((v) => v.key === BRITISH_ASSISTANT_KEY);
  assert.ok(ba, "always in the library, with no file and no server");
  assert.equal(ba.id, BRITISH_ASSISTANT_ID);
  assert.equal(ba.name, "British Assistant");
  assert.equal(ba.gender, "male");
  assert.equal(ba.accent, "British");
  assert.deepEqual(ba.styles, ["calm", "precise", "assistant"]);
  assert.equal(ba.source, "public-domain");
  assert.equal(ba.original, false);
  assert.match(ba.credits, /Justin Brett/);
  assert.match(ba.credits, /LibriVox/);
  assert.match(ba.credits, /Gospel of Mark/);
  assert.ok(ba.likeness && /public-domain/.test(ba.likeness));
  assert.equal(ba.engine, "orpheus");
  assert.equal(speedHint(ba.engine), "realistic, slower");
  assert.equal(ba.available, false, "Orpheus is down");
  assert.equal(ba.fastTwin, "bm_george");
  // The defaults point at it.
  assert.equal(currentVoiceKey(DEFAULT_PREFS, KOKORO_V1), BRITISH_ASSISTANT_KEY);
  assert.deepEqual(mainVoicePrefs(ba), { speaking: "server", serverUrl: ORPHEUS_URL, serverVoice: BRITISH_ASSISTANT_ID });
  // Up: one card even when the server lists it as a plain name, with the built-in details kept.
  const up = mergeVoices(sources({ orpheusRaw: ["tara", BRITISH_ASSISTANT_ID] })).voices.filter((v) => v.key === BRITISH_ASSISTANT_KEY);
  assert.equal(up.length, 1);
  assert.equal(up[0].available, true);
  assert.equal(up[0].name, "British Assistant");
});

test("its fast twin is Kokoro's George: quick replies and the fallback use it", () => {
  const sid = quickSid(DEFAULT_PREFS, KOKORO_V1);
  assert.equal(KOKORO_V1[sid], "bm_george");
  assert.equal(sid, 26);
  assert.equal(quickVoiceName(sid, KOKORO_V1), "George (Kokoro)");
  // Other voices keep the chosen Kokoro voice.
  assert.equal(quickSid({ ...DEFAULT_PREFS, serverVoice: "tara" }, KOKORO_V1), DEFAULT_PREFS.naturalSid);
  assert.equal(quickSid({ ...DEFAULT_PREFS, speaking: "natural", naturalSid: 5 }, KOKORO_V1), 5);
  assert.equal(quickSid(DEFAULT_PREFS, []), DEFAULT_PREFS.naturalSid, "no Kokoro list: the chosen voice");
  assert.equal(mainVoiceLabel(DEFAULT_PREFS), "The British Assistant voice");
  assert.equal(mainVoiceLabel({ serverUrl: CHATTERBOX_URL, serverVoice: "default" }), "Chatterbox");
  const r = fallbackNotice({ told: false }, { wantServer: true, serverUp: false, serverName: mainVoiceLabel(DEFAULT_PREFS), naturalReady: true, fallbackName: quickVoiceName(sid, KOKORO_V1) });
  assert.equal(r.say, "The British Assistant voice isn't running, so George (Kokoro) speaks for now.");
});

// ---------- the gated clone API (8095), its fallback (8091), then Kokoro ----------

test("the British Assistant speaks from the gated clone API, streamed, then 8091, then Kokoro", () => {
  assert.equal(ORPHEUS_URL, "http://127.0.0.1:8095");
  assert.equal(ORPHEUS_FALLBACK_URL, "http://127.0.0.1:8091");
  assert.equal(BRITISH_ASSISTANT_ID, "clone:omnex-justin");
  assert.equal(BRITISH_ASSISTANT_FALLBACK_ID, "clone:british-male-justin-brett");
  assert.equal(DEFAULT_PREFS.serverUrl, ORPHEUS_URL);
  assert.equal(DEFAULT_PREFS.serverVoice, BRITISH_ASSISTANT_ID);
  assert.equal(engineForUrl("http://127.0.0.1:8095"), "orpheus");
  assert.equal(engineForUrl("http://localhost:8091/"), "orpheus");
  assert.deepEqual(serverChain(DEFAULT_PREFS), [
    { url: ORPHEUS_URL, voice: BRITISH_ASSISTANT_ID, stream: true },
    { url: ORPHEUS_FALLBACK_URL, voice: BRITISH_ASSISTANT_FALLBACK_ID, stream: false },
  ]);
  // Other voices: just their own server; only the gated API streams.
  assert.deepEqual(serverChain({ serverUrl: ORPHEUS_URL, serverVoice: "char:noir" }), [{ url: ORPHEUS_URL, voice: "char:noir", stream: true }]);
  assert.deepEqual(serverChain({ serverUrl: CHATTERBOX_URL, serverVoice: "default" }), [{ url: CHATTERBOX_URL, voice: "default", stream: false }]);
  // The old 8091 clone still counts as the British Assistant (same card, same fast twin).
  assert.equal(currentVoiceKey({ speaking: "server", naturalSid: 3, serverUrl: ORPHEUS_FALLBACK_URL, serverVoice: BRITISH_ASSISTANT_FALLBACK_ID }, KOKORO_V1), BRITISH_ASSISTANT_KEY);
  assert.equal(KOKORO_V1[quickSid({ ...DEFAULT_PREFS, serverUrl: ORPHEUS_FALLBACK_URL, serverVoice: BRITISH_ASSISTANT_FALLBACK_ID }, KOKORO_V1)], "bm_george");
  // Character voices from the library speak on the gated API.
  const noir = mergeVoices(sources()).voices.find((v) => v.key === "orpheus:noir");
  assert.equal(noir.serverUrl, ORPHEUS_URL);
});

test("the old 8091 clone listed by a server doesn't make a second British Assistant card", () => {
  const s = sources();
  s.servers.push({ engine: "orpheus", url: ORPHEUS_FALLBACK_URL, ready: true, raw: [BRITISH_ASSISTANT_FALLBACK_ID, "tara"] });
  const { voices } = mergeVoices(s);
  assert.equal(voices.filter((v) => /justin/i.test(v.id)).length, 1);
  assert.equal(voices.find((v) => v.key === BRITISH_ASSISTANT_KEY).id, BRITISH_ASSISTANT_ID);
});
