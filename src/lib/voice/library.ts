// Voice library: every voice Omnex can speak with, in one list (tests: tests/ui/voiceLibrary.test.mjs).
// Three sources are merged: the Kokoro voices (natural voice, instant), the local speech servers' voices
// (the gated Orpheus clone API on 8095, the older Orpheus on 8091, Chatterbox on 8092; GET /v1/voices, rich
// metadata or a plain list of names) and the
// voice lab's library file (library.json). No browser APIs here; libraryRuntime.ts loads and plays.
//
// Rules: designed voices are marked "Original"; public-domain reader voices keep their credits and a
// likeness note; entries that copy a real actor or celebrity are never offered.
import { fitScore, normalize } from "./text.ts";

export type VoiceEngine = "kokoro" | "orpheus" | "chatterbox" | "server";
export type Gender = "female" | "male" | "neutral" | "";
export type VoiceSource = "kokoro" | "designed" | "public-domain" | "own" | "server";
export interface VoicePreview {
  /** "file": inside the library folder (served by the backend); "server": a path on the speech server. */
  kind: "file" | "server";
  path: string;
}
export interface LibraryVoice {
  /** Unique across sources: "kokoro:af_heart", "orpheus:noir" (the "char:" prefix left out). */
  key: string;
  /** What the engine is given: a Kokoro voice name, or the speech server's voice id. */
  id: string;
  name: string;
  gender: Gender;
  accent: string;
  styles: string[];
  description: string;
  engine: VoiceEngine;
  source: VoiceSource;
  /** Designed by the voice lab (not based on anyone). */
  original: boolean;
  credits: string;
  /** Shown for public-domain reader voices. */
  likeness?: string;
  preview: VoicePreview | null;
  effect?: string;
  /** Speech server address (Orpheus, Chatterbox or another). */
  serverUrl?: string;
  /** Kokoro speaker id. */
  sid?: number;
  /** It can speak right now (Kokoro set up, or its server running). */
  available: boolean;
  origin: ("kokoro" | "server" | "file" | "builtin")[];
  /** The Kokoro voice that says quick replies while this (slow) voice is the main one. */
  fastTwin?: string;
}

/** The voice lab's quality-gated clone API (Orpheus on the GPU; streams, starts speaking in about 0.5 s). */
export const ORPHEUS_URL = "http://127.0.0.1:8095";
/** The older Orpheus server: only a fallback for the main voice. */
export const ORPHEUS_FALLBACK_URL = "http://127.0.0.1:8091";
export const CHATTERBOX_URL = "http://127.0.0.1:8092";
export const SPEECH_SERVERS: { engine: VoiceEngine; name: string; url: string }[] = [
  { engine: "orpheus", name: "Orpheus", url: ORPHEUS_URL },
  { engine: "orpheus", name: "Orpheus (older)", url: ORPHEUS_FALLBACK_URL },
  { engine: "chatterbox", name: "Chatterbox", url: CHATTERBOX_URL },
];
export const DEFAULT_LIBRARY_PATH = "G:\\OmnexWork\\voicelab\\voices\\characters\\library.json";
/** Saved per computer ("device." never syncs). */
export const LIBRARY_KEYS = { path: "device.voice.libraryPath", favorites: "device.voice.favorites", recent: "device.voice.recentVoices" };
/** Sent to open (and scroll to) the library in Settings → Voice control. */
export const VOICE_LIBRARY_OPEN = "omnex:voice-library-open";
/** Set before going to Settings, so the library opens once the page is there. */
export const VOICE_LIBRARY_OPEN_KEY = "omnex.voiceLibraryOpen";

export const ENGINE_LABEL: Record<VoiceEngine, string> = { kokoro: "Kokoro", orpheus: "Orpheus", chatterbox: "Chatterbox", server: "Speech server" };

export function isSlowEngine(e: VoiceEngine | string): boolean {
  return e === "orpheus" || e === "chatterbox" || e === "server";
}

export function speedHint(e: VoiceEngine | string): "instant" | "realistic, slower" {
  return isSlowEngine(e) ? "realistic, slower" : "instant";
}

/** Which engine a speech server address is (by its port). */
export function engineForUrl(url: string): VoiceEngine {
  const m = url.trim().match(/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d+))?/i);
  if (m?.[1] === "8091" || m?.[1] === "8095") return "orpheus";
  if (m?.[1] === "8092") return "chatterbox";
  return "server";
}

const bare = (id: string) => id.replace(/^char:/i, "");
const str = (v: unknown, max = 400): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const title = (s: string) =>
  s
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

function gender(v: unknown): Gender {
  const g = str(v).toLowerCase();
  if (/^(f|female|woman|girl)$/.test(g)) return "female";
  if (/^(m|male|man|boy)$/.test(g)) return "male";
  if (/^(n|neutral|nonbinary|non-binary|androgynous|other|robot)$/.test(g)) return "neutral";
  return "";
}

function accent(v: unknown): string {
  const a = str(v, 40);
  if (!a) return "";
  const l = a.toLowerCase();
  if (/^(us|usa|american|en-us|united states)$/.test(l)) return "US";
  if (/^(uk|gb|british|english|en-gb|united kingdom)$/.test(l)) return "British";
  return title(a);
}

function styles(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return [...new Set(list.map((s) => str(s, 30).toLowerCase()).filter(Boolean))].slice(0, 12);
}

/** Sources that copy a real person are never offered. */
const BLOCKED_SOURCE = /^(celebrity|actor|actress|famous|impersonation|imitation|soundalike|sound-alike|clone|cloned|real-person)$/;

function source(v: unknown): VoiceSource | null {
  const s = str(v, 40).toLowerCase();
  if (BLOCKED_SOURCE.test(s)) return null;
  if (/^(public-domain|public domain|pd|librivox)$/.test(s)) return "public-domain";
  if (/^(own|mine|self|my voice|your voice)$/.test(s)) return "own";
  if (/^(kokoro)$/.test(s)) return "kokoro";
  if (/^(server|builtin|built-in)$/.test(s)) return "server";
  return "designed";
}

export function likenessNote(credits: string): string {
  return `Based on a public-domain recording${credits ? ` (${credits})` : ""}. It isn't meant to sound like the reader or anyone else, and they don't endorse it.`;
}

function credit(src: VoiceSource, given: string, engine: VoiceEngine): string {
  if (given) return given;
  if (src === "designed") return "Original voice from the voice lab";
  if (src === "public-domain") return "A public-domain recording (the reader isn't named)";
  if (src === "own") return "Your own voice";
  if (src === "kokoro") return "Kokoro voices (Apache-2.0)";
  return `Comes with ${ENGINE_LABEL[engine]}`;
}

/** Orpheus's built-in voices (by name). */
const ORPHEUS_GENDER: Record<string, Gender> = { tara: "female", leah: "female", jess: "female", mia: "female", zoe: "female", leo: "male", dan: "male", zac: "male" };

// ---------- the default main voice ----------

/** The owner's main voice: a British Orpheus voice cloned from a public-domain LibriVox reading, on the
 *  voice lab's quality-gated clone API (8095). The older clone on 8091 is its first fallback, then Kokoro. */
export const BRITISH_ASSISTANT_ID = "clone:omnex-justin";
export const BRITISH_ASSISTANT_KEY = `orpheus:${BRITISH_ASSISTANT_ID}`;
export const BRITISH_ASSISTANT_FALLBACK_ID = "clone:british-male-justin-brett";
/** Its fast twin: the closest Kokoro British male voice. */
export const BRITISH_ASSISTANT_TWIN = "bm_george";
const BRITISH_ASSISTANT_CREDITS = "Justin Brett, LibriVox, “The Gospel of Mark” (public domain)";

/** Voices Omnex knows without any file or server list. */
export function builtinVoices(orpheusReady: boolean): LibraryVoice[] {
  return [
    {
      key: BRITISH_ASSISTANT_KEY,
      id: BRITISH_ASSISTANT_ID,
      name: "British Assistant",
      gender: "male",
      accent: "British",
      styles: ["calm", "precise", "assistant"],
      description: "A calm, precise British RP assistant. Speaks from the voice lab's clone API on port 8095 (starts in about half a second); falls back to the older clone on 8091, then to Kokoro's George.",
      engine: "orpheus",
      source: "public-domain",
      original: false,
      credits: BRITISH_ASSISTANT_CREDITS,
      likeness: likenessNote("Justin Brett, LibriVox"),
      preview: null,
      serverUrl: ORPHEUS_URL,
      available: orpheusReady,
      origin: ["builtin"],
      fastTwin: BRITISH_ASSISTANT_TWIN,
    },
  ];
}

/** The Kokoro speaker id for quick replies: the main voice's fast twin when it has one, else the chosen Kokoro voice. */
/** The library key for a server voice; the older 8091 clone counts as the British Assistant. */
function serverKey(url: string, voice: string): string {
  if (voice === BRITISH_ASSISTANT_FALLBACK_ID && engineForUrl(url) === "orpheus") return BRITISH_ASSISTANT_KEY;
  return `${engineForUrl(url)}:${bare(voice)}`;
}

/** Where a server voice is spoken, in order: the gated API (streamed), then the older clone on 8091. */
export function serverChain(p: { serverUrl: string; serverVoice: string }): { url: string; voice: string; stream: boolean }[] {
  const url = p.serverUrl.trim().replace(/\/+$/, "");
  const streams = (u: string) => /:8095$/.test(u);
  if (serverKey(url, p.serverVoice) === BRITISH_ASSISTANT_KEY) {
    const chain = [{ url: ORPHEUS_URL, voice: BRITISH_ASSISTANT_ID, stream: true }, { url: ORPHEUS_FALLBACK_URL, voice: BRITISH_ASSISTANT_FALLBACK_ID, stream: false }];
    return chain;
  }
  return [{ url, voice: p.serverVoice, stream: streams(url) }];
}

export function quickSid(p: { speaking: string; serverUrl: string; serverVoice: string; naturalSid: number }, kokoroIds: string[]): number {
  if (p.speaking !== "server") return p.naturalSid;
  const key = serverKey(p.serverUrl, p.serverVoice);
  const twin = builtinVoices(true).find((v) => v.key === key)?.fastTwin;
  const i = twin ? kokoroIds.indexOf(twin) : -1;
  return i >= 0 ? i : p.naturalSid;
}

/** "George (Kokoro)" for the voice that stands in for a slow main voice. */
export function quickVoiceName(sid: number, kokoroIds: string[]): string {
  const id = kokoroIds[sid];
  return id ? `${kokoroVoices([id], true)[0].name} (Kokoro)` : "Kokoro";
}

// ---------- the three sources ----------

/** The Kokoro voices from natural_voice_status ("af_heart": a = US, b = British; f/m = female/male). */
export function kokoroVoices(ids: string[], ready: boolean): LibraryVoice[] {
  return ids.map((id, i) => {
    const m = id.match(/^([ab])([fm])_?(.*)$/);
    return {
      key: `kokoro:${id}`,
      id,
      name: m ? (m[3] ? title(m[3]) : "Default") : title(id),
      gender: m ? (m[2] === "f" ? "female" : "male") : "",
      accent: m ? (m[1] === "b" ? "British" : "US") : "",
      styles: ["everyday"],
      description: "A clear everyday voice that answers instantly.",
      engine: "kokoro",
      source: "kokoro",
      original: false,
      credits: credit("kokoro", "", "kokoro"),
      preview: null,
      sid: i,
      available: ready,
      origin: ["kokoro"],
    };
  });
}

/** A speech server's GET /v1/voices answer: ["tara", ...], {voices|data: [...]}, items with metadata. */
export function parseServerVoices(raw: unknown, server: { engine: VoiceEngine; url: string }, ready = true): LibraryVoice[] {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const list = Array.isArray(raw) ? raw : Array.isArray(obj?.voices) ? (obj!.voices as unknown[]) : Array.isArray(obj?.data) ? (obj!.data as unknown[]) : [];
  const out: LibraryVoice[] = [];
  const seen = new Set<string>();
  for (const item of list.slice(0, 500)) {
    const o = item && typeof item === "object" ? (item as Record<string, unknown>) : null;
    const id = typeof item === "string" ? str(item, 80) : str(o?.id ?? o?.voice_id ?? o?.name ?? o?.voice, 80);
    if (!id || seen.has(id)) continue;
    const src = o ? source(o.source ?? (o.id && String(o.id).startsWith("char:") ? "designed" : "server")) : "server";
    if (!src) continue;
    seen.add(id);
    const cred = credit(src, str(o?.credits), server.engine);
    const previewPath = str(o?.preview ?? o?.preview_url, 300);
    out.push({
      key: `${server.engine}:${bare(id)}`,
      id,
      name: str(o?.name, 60) && o?.name !== id ? str(o?.name, 60) : title(bare(id)),
      gender: gender(o?.gender) || ORPHEUS_GENDER[id.toLowerCase()] || "",
      accent: accent(o?.accent),
      styles: styles(o?.styles ?? o?.tags),
      description: str(o?.description),
      engine: server.engine,
      source: src,
      original: src === "designed",
      credits: cred,
      likeness: src === "public-domain" ? likenessNote(str(o?.credits)) : undefined,
      preview: previewPath ? { kind: "server", path: previewPath } : null,
      effect: str(o?.effect, 40) || undefined,
      serverUrl: server.url,
      available: ready,
      origin: ["server"],
    });
  }
  return out;
}

export interface LibraryEntry {
  id: string;
  name: string;
  gender: Gender;
  accent: string;
  styles: string[];
  description: string;
  engine: VoiceEngine;
  source: VoiceSource;
  reference: string;
  preview: string;
  effect?: string;
  credits: string;
}

/** The voice lab's library.json: {voices: [...]} or a plain array. Copies of real people are skipped. */
export function parseLibrary(raw: unknown): { voices: LibraryVoice[]; entries: LibraryEntry[]; skipped: string[] } {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const list = Array.isArray(raw) ? raw : Array.isArray(obj?.voices) ? (obj!.voices as unknown[]) : [];
  const voices: LibraryVoice[] = [];
  const entries: LibraryEntry[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const item of list.slice(0, 1000)) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const id = str(o.id, 80);
    if (!id) continue;
    const name = str(o.name, 60) || title(bare(id));
    const src = source(o.source);
    if (!src) {
      skipped.push(`${name}: copies of real actors or celebrities aren't offered.`);
      continue;
    }
    const eng = str(o.engine, 20).toLowerCase();
    const engine: VoiceEngine = eng === "kokoro" || eng === "chatterbox" || eng === "orpheus" ? eng : eng ? "server" : "orpheus";
    const key = `${engine}:${bare(id)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const given = str(o.credits);
    const e: LibraryEntry = {
      id,
      name,
      gender: gender(o.gender),
      accent: accent(o.accent),
      styles: styles(o.styles),
      description: str(o.description),
      engine,
      source: src,
      reference: str(o.reference, 300),
      preview: str(o.preview, 300),
      effect: str(o.effect, 40) || undefined,
      credits: credit(src, given, engine),
    };
    entries.push(e);
    const server = SPEECH_SERVERS.find((s) => s.engine === engine);
    voices.push({
      key,
      id: engine === "kokoro" || id.includes(":") ? id : `char:${id}`,
      name: e.name,
      gender: e.gender,
      accent: e.accent,
      styles: e.styles,
      description: e.description,
      engine,
      source: src,
      original: src === "designed",
      credits: e.credits,
      likeness: src === "public-domain" ? likenessNote(given) : undefined,
      preview: e.preview ? { kind: "file", path: e.preview } : null,
      effect: e.effect,
      serverUrl: server?.url,
      available: false,
      origin: ["file"],
    });
  }
  return { voices, entries, skipped };
}

export interface VoiceSources {
  kokoro: { ready: boolean; voices: string[] };
  servers: { engine: VoiceEngine; url: string; ready: boolean; raw: unknown }[];
  library: { found: boolean; raw: unknown };
}

/** Fills a card's empty fields from another copy of the same voice. */
function fill(a: LibraryVoice, b: LibraryVoice): LibraryVoice {
  return {
    ...a,
    gender: a.gender || b.gender,
    accent: a.accent || b.accent,
    description: a.description || b.description,
    styles: [...new Set([...a.styles, ...b.styles])],
    effect: a.effect ?? b.effect,
    origin: [...new Set([...a.origin, ...b.origin])],
  };
}

/** One list from all three sources. Servers that are down give nothing; their library voices stay, unavailable. */
export function mergeVoices(s: VoiceSources): { voices: LibraryVoice[]; notes: string[] } {
  const notes: string[] = [];
  const out = new Map<string, LibraryVoice>();
  const kokoro = kokoroVoices(s.kokoro.voices, s.kokoro.ready);
  for (const v of kokoro) out.set(v.key, v);
  for (const v of builtinVoices(s.servers.some((x) => x.engine === "orpheus" && x.ready))) out.set(v.key, v);
  for (const srv of s.servers) {
    if (!srv.ready) continue;
    for (const v of parseServerVoices(srv.raw, srv, true)) {
      if (v.id === BRITISH_ASSISTANT_FALLBACK_ID) continue; // the British Assistant's fallback, not a card of its own
      const cur = out.get(v.key);
      if (!cur) out.set(v.key, v);
      else if (cur.origin.includes("builtin")) out.set(v.key, { ...fill(cur, v), preview: cur.preview ?? v.preview });
    }
  }
  const lib = s.library.found ? parseLibrary(s.library.raw) : { voices: [] as LibraryVoice[], entries: [] as LibraryEntry[], skipped: [] as string[] };
  notes.push(...lib.skipped);
  const ready = (engine: VoiceEngine) => s.servers.some((x) => x.engine === engine && x.ready);
  lib.voices.forEach((v, i) => {
    if (v.engine === "kokoro") {
      // Tags for an installed Kokoro voice: by its id, or its reference ("af_heart").
      const ref = lib.entries[i]?.reference;
      const target = kokoro.find((k) => k.id === v.id) ?? kokoro.find((k) => k.id === ref);
      if (target) {
        const cur = out.get(target.key)!;
        out.set(target.key, { ...fill(cur, v), styles: [...new Set([...v.styles, ...cur.styles.filter((x) => x !== "everyday")])], description: v.description || cur.description, origin: [...new Set([...cur.origin, "file" as const])] });
      } else notes.push(`${v.name}: its Kokoro voice isn't installed.`);
      return;
    }
    const cur = out.get(v.key);
    if (cur) {
      // The server's id is what it answers to; a local preview file plays without the server.
      const fromFile = cur.source === "server";
      out.set(v.key, { ...fill(cur, v), preview: v.preview ?? cur.preview, credits: fromFile ? v.credits : cur.credits, source: fromFile ? v.source : cur.source, original: fromFile ? v.original : cur.original, likeness: cur.likeness ?? v.likeness });
    } else out.set(v.key, { ...v, available: ready(v.engine) });
  });
  for (const srv of s.servers) {
    if (!srv.ready && lib.voices.some((v) => v.engine === srv.engine)) notes.push(`${ENGINE_LABEL[srv.engine]} isn't running at ${srv.url}, so its voices can't speak until it starts. Kokoro speaks meanwhile.`);
  }
  return { voices: [...out.values()], notes };
}

// ---------- filters, search, sort ----------

export interface VoiceFilter {
  q?: string;
  gender?: string;
  accent?: string;
  style?: string;
  engine?: string;
  favorites?: boolean;
}

const haystack = (v: LibraryVoice) => normalize(`${v.name} ${v.gender} ${v.accent} ${v.styles.join(" ")} ${v.description} ${ENGINE_LABEL[v.engine]} ${v.credits} ${v.effect ?? ""}`);

export function filterVoices(list: LibraryVoice[], f: VoiceFilter, favorites: string[]): LibraryVoice[] {
  const words = normalize(f.q ?? "").split(" ").filter(Boolean);
  const favs = new Set(favorites);
  return list.filter((v) => {
    if (f.gender && v.gender !== f.gender) return false;
    if (f.accent && v.accent.toLowerCase() !== f.accent.toLowerCase()) return false;
    if (f.style && !v.styles.includes(f.style.toLowerCase())) return false;
    if (f.engine && v.engine !== f.engine) return false;
    if (f.favorites && !favs.has(v.key)) return false;
    if (words.length) {
      const h = ` ${haystack(v)} `;
      return words.every((w) => h.includes(w));
    }
    return true;
  });
}

export function sortVoices(list: LibraryVoice[], by: "name" | "recent", recent: string[]): LibraryVoice[] {
  const byName = (a: LibraryVoice, b: LibraryVoice) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  if (by === "name") return [...list].sort(byName);
  const rank = new Map(recent.map((k, i) => [k, i]));
  return [...list].sort((a, b) => (rank.get(a.key) ?? 1e9) - (rank.get(b.key) ?? 1e9) || byName(a, b));
}

export function facets(list: LibraryVoice[]): { genders: string[]; accents: string[]; styles: string[]; engines: VoiceEngine[] } {
  const u = <T>(xs: T[]) => [...new Set(xs)].filter(Boolean).sort() as T[];
  return { genders: u(list.map((v) => v.gender)), accents: u(list.map((v) => v.accent)), styles: u(list.flatMap((v) => v.styles)), engines: u(list.map((v) => v.engine)) };
}

// ---------- favorites and recent ----------

/** A saved JSON list of voice keys; anything else gives []. */
export function parseKeyList(raw: string | undefined, max = 500): string[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 200))].slice(0, max) : [];
  } catch {
    return [];
  }
}

export function toggleFavorite(favs: string[], key: string): string[] {
  return favs.includes(key) ? favs.filter((k) => k !== key) : [...favs, key];
}

export function pushRecent(recent: string[], key: string, max = 20): string[] {
  return [key, ...recent.filter((k) => k !== key)].slice(0, max);
}

// ---------- the main voice ----------

export interface MainVoicePrefs {
  speaking: "natural" | "server";
  naturalSid?: number;
  serverUrl?: string;
  serverVoice?: string;
}

/** The voice settings that make `v` the main voice. */
export function mainVoicePrefs(v: LibraryVoice): MainVoicePrefs {
  if (v.engine === "kokoro") return { speaking: "natural", naturalSid: v.sid ?? 0 };
  return { speaking: "server", serverUrl: v.serverUrl ?? ORPHEUS_URL, serverVoice: v.id };
}

/** The library key of the voice the settings point at. */
export function currentVoiceKey(p: { speaking: string; naturalSid: number; serverUrl: string; serverVoice: string }, kokoroIds: string[]): string {
  if (p.speaking === "server") return serverKey(p.serverUrl, p.serverVoice);
  return `kokoro:${kokoroIds[p.naturalSid] ?? `sid${p.naturalSid}`}`;
}

// ---------- voice commands ----------

const FILLER = new Set(["the", "a", "an", "voice", "voices", "one", "please", "called", "named"]);

/** The best voice for what was said ("storyteller", "the British assistant", "noir narator"), or null. */
export function findVoice(list: LibraryVoice[], query: string): LibraryVoice | null {
  const q = normalize(query)
    .split(" ")
    .filter((w) => w && !FILLER.has(w))
    .join(" ");
  if (!q) return null;
  let best: { v: LibraryVoice; s: number } | null = null;
  for (const v of list) {
    const tags = `${v.accent} ${v.gender} ${v.styles.join(" ")} ${v.name} ${ENGINE_LABEL[v.engine]}`;
    const s = Math.max(fitScore(v.name, q), fitScore(tags, q) * 0.95, fitScore(bare(v.id).replace(/[_-]/g, " "), q) * 0.9);
    if (s >= 0.6 && (!best || s > best.s || (s === best.s && v.available && !best.v.available))) best = { v, s };
  }
  return best?.v ?? null;
}

/** "next voice" / "previous voice": the neighbour among voices that can speak now (wraps around). */
export function stepVoice(list: LibraryVoice[], currentKey: string, dir: 1 | -1): LibraryVoice | null {
  const avail = list.filter((v) => v.available);
  if (!avail.length) return null;
  const i = avail.findIndex((v) => v.key === currentKey);
  if (i < 0) return avail[0];
  return avail[(i + dir + avail.length) % avail.length];
}

/** Words that name a character voice, so "use the British assistant" works without the word "voice". */
const VOICE_WORDS = /\b(assistant|storyteller|story teller|narrator|hype|host|mentor|helper|elder|wise|robotic|robot|sci fi|scifi|whisper|whispering|newsreader|news reader|announcer|noir|gruff|cheerful|calm|butler|pirate|wizard|villain|kokoro|orpheus|chatterbox)\b/;
let known: string[] = [];

/** Voice names from the last library load, for "use the <name>". */
export function setKnownVoices(names: string[]) {
  known = names.map((n) => normalize(n)).filter(Boolean).slice(0, 1000);
}

export function looksLikeVoiceQuery(q: string, names: string[] = known): boolean {
  const n = normalize(q);
  if (!n) return false;
  if (VOICE_WORDS.test(n)) return true;
  return names.some((name) => fitScore(name, n) >= 0.85);
}

// ---------- speed honesty ----------

/** Which voice says this reply. A slow main voice (Orpheus, Chatterbox) reads answers; short replies stay
 *  on Kokoro when "Use a fast voice for quick replies" is on and Kokoro is set up. */
export function replyEngine(o: { speaking: string; long: boolean; fastQuick: boolean; naturalReady: boolean }): string {
  if (o.speaking === "server" && !o.long && o.fastQuick && o.naturalReady) return "natural";
  return o.speaking;
}

/** Says once that the chosen speech server isn't running (again after it was back up). */
export function fallbackNotice(state: { told: boolean }, o: { wantServer: boolean; serverUp: boolean; serverName: string; naturalReady: boolean; fallbackName?: string }): { say: string | null; state: { told: boolean } } {
  if (!o.wantServer || o.serverUp) return { say: null, state: { told: false } };
  if (state.told) return { say: null, state };
  return { say: `${o.serverName} isn't running, so ${o.naturalReady ? o.fallbackName ?? "Kokoro" : "this computer's voice"} speaks for now.`, state: { told: true } };
}

/** "the British Assistant voice" or "Orpheus": what a server fallback note calls the main voice. */
export function mainVoiceLabel(p: { serverUrl: string; serverVoice: string }): string {
  const key = serverKey(p.serverUrl, p.serverVoice);
  const b = builtinVoices(true).find((v) => v.key === key);
  return b ? `The ${b.name} voice` : ENGINE_LABEL[engineForUrl(p.serverUrl)];
}

/** What a voice says when previewed without a preview file. */
export function sampleLine(v: LibraryVoice): string {
  return `Hi, I'm ${v.name}. ${v.description ? v.description.split(/(?<=[.!?])\s/)[0] : "This is how I sound."}`.slice(0, 240);
}
