// Spotify by voice, the words (owner's answer 3; zero tokens). One rule reads what was said (normalized: lower case,
// digits, no punctuation) and answers a step:
//   "spotify"          {op}: pause / resume / next / previous ("… spotify"), volume, shuffle, repeat, seek,
//                      queue_add / queue_list, like, add, create, about (who sings this / what album), history (the
//                      listening log), dj on / off, setup / disconnect
//   "spotify_confirm"  {op}: remove from a playlist, delete a playlist, unlike: asked about first ("Are you sure?")
// "play …" keeps the everyday rule (play_media); playKind() reads what kind of thing was asked for. Generic "pause",
// "next song", "volume up" stay the PC's media keys. Pure: tests in tests/ui/spotifyParse.test.mjs.
import type { ArgValue, Step } from "../voice/commands.ts";

const sp = (op: string, args: Record<string, ArgValue> = {}): Step => ({ action: "spotify", args: { op, ...args } });
const ask = (op: string, args: Record<string, ArgValue> = {}): Step => ({ action: "spotify_confirm", args: { op, ...args } });

const WAKE = /^(?:hey |ok |okay )?(?:argus|hologram|companion|omnex)\b ?/;
const PLEASE = /^(?:please |can you |could you |would you )+|(?: please| for me| now)+$/g;
const ON = "(?:on|in|with) spotify";
const THIS = "(?:this|this song|this track|the song|the track|this one|it|that|that song|the current song|whats playing)";
/** The song itself, without "it" / "that" (so "I like it" stays small talk). */
const SONG = "(?:this|this song|this track|the song|the track|this one|that song|the current song|whats playing)";

/** Kills "my", "the", "playlist" around a playlist's name. */
export function playlistName(raw: string): string {
  return raw.replace(/^(?:my |the |our )+/, "").replace(/ (?:playlist|play list)$/, "").replace(/^(?:playlist|play list) (?:called |named )?/, "").trim();
}

/** "1 20" → 80 s, "2 minutes" → 120, "90 seconds" → 90, "1 minute 20" → 80, "120" → 120 (seconds). */
export function secondsOf(t: string): number | null {
  const s = t.trim().replace(/^the /, "").replace(/ mark$/, "").replace(/ (?:in|into the song)$/, "");
  let m = s.match(/^(\d{1,2}) (\d{2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = s.match(/^(\d{1,3}) (?:minutes?|min)(?: (?:and )?(\d{1,2})(?: seconds?| secs?)?)?$/);
  if (m) return Number(m[1]) * 60 + Number(m[2] ?? 0);
  m = s.match(/^(\d{1,4})(?: seconds?| secs?)?$/);
  if (m) return Number(m[1]);
  m = s.match(/^(?:a|1) (?:minute|min)$/);
  if (m) return 60;
  m = s.match(/^half (?:a|1) minute$/);
  return m ? 30 : null;
}

/** What kind of thing "play …" asked for, and its name. */
export function playKind(query: string): { kind: "any" | "track" | "album" | "artist" | "mine"; q: string } {
  const q = query.trim().replace(/ (?:on|in|from|using|with) spotify$/, "");
  let m = q.match(/^(?:the )?album (.+)$/);
  if (m) return { kind: "album", q: m[1] };
  m = q.match(/^(.+) album$/);
  if (m && !/^(?:my|the|this|that|an?)$/.test(m[1])) return { kind: "album", q: m[1].replace(/^the /, "") };
  m = q.match(/^(?:my|our) (.+?) (?:playlist|play list|mix)$/) ?? q.match(/^(?:my|our|the) (?:playlist|play list) (?:called |named )?(.+)$/) ?? q.match(/^(?:the )?(.+?) (?:playlist|play list)$/);
  if (m) return { kind: "mine", q: m[1] };
  m = q.match(/^(?:the artist|artist|(?:some )?songs by|(?:some )?music by|something by) (.+)$/);
  if (m) return { kind: "artist", q: m[1] };
  m = q.match(/^(?:the )?(?:song|track) (.+)$/);
  if (m) return { kind: "track", q: m[1] };
  return { kind: "any", q };
}

/** The Spotify step for what was said, or null. */
export function spotifyRule(said: string): Step | null {
  const n = said.trim().replace(WAKE, "").replace(PLEASE, "").trim();
  if (!n) return null;
  const re = (p: string) => new RegExp(`^(?:${p})$`);
  let m: RegExpMatchArray | null;

  // ---- control, only with "spotify" in it (plain "pause" / "next song" stay the media keys) ----
  if (re(`(?:pause|stop) (?:spotify|the music ${ON}|music ${ON})|spotify (?:pause|stop)`).test(n)) return sp("pause");
  if (re(`(?:resume|unpause|play|continue|start) spotify|spotify (?:resume|play|continue)|resume (?:the )?music ${ON}`).test(n)) return sp("resume");
  if (re(`(?:skip|next|next song|next track|skip (?:this|the) (?:song|track)) ${ON}|spotify (?:skip|next)(?: song| track)?|skip (?:this )?(?:song )?${ON}`).test(n)) return sp("next");
  if (re(`(?:previous|back|go back|last|previous song|previous track) ${ON}|spotify (?:previous|back)(?: song| track)?`).test(n)) return sp("previous");

  // ---- volume ----
  if ((m = n.match(/^(?:set |change |put |turn )?(?:the )?spotify(?:s)? volume (?:to |at )?(\d{1,3})(?: percent)?$|^(?:set|change|put|turn) spotify (?:to|at) (\d{1,3})(?: percent)?$|^(?:set |turn )?(?:the )?volume (?:on|in|of) spotify (?:to |at )?(\d{1,3})(?: percent)?$/)))
    return sp("volume", { how: "to", n: String(Math.min(100, Number(m[1] ?? m[2] ?? m[3]))) });
  if (re(`(?:turn )?spotify (?:volume )?up|turn (?:up )?spotify(?: up)?|spotify louder|(?:raise|increase) (?:the )?spotify volume|louder ${ON}|volume up ${ON}`).test(n)) return sp("volume", { how: "up" });
  if (re(`(?:turn )?spotify (?:volume )?down|turn (?:down )?spotify(?: down)?|spotify (?:quieter|softer)|(?:lower|decrease) (?:the )?spotify volume|quieter ${ON}|volume down ${ON}`).test(n)) return sp("volume", { how: "down" });

  // ---- shuffle and repeat ----
  if (re(`(?:turn |switch )?shuffle(?: mode)? on(?: ${ON})?|turn on shuffle(?: mode)?(?: ${ON})?|shuffle(?: (?:my|the) (?:music|songs|playlist|queue|album)| ${ON}| spotify)?|(?:start )?shuffling`).test(n)) return sp("shuffle", { on: true });
  if (re(`(?:turn |switch )?shuffle(?: mode)? off(?: ${ON})?|turn off shuffle(?: mode)?(?: ${ON})?|stop shuffling|(?:no|dont) shuffle|unshuffle`).test(n)) return sp("shuffle", { on: false });
  if (re(`(?:repeat|loop) ${SONG}|put ${SONG} on repeat|repeat (?:mode )?(?:one|song|track)`).test(n)) return sp("repeat", { mode: "track" });
  if (re(`(?:turn |switch )?(?:repeat|loop)(?: mode)? on|turn on (?:repeat|loop)(?: mode)?|(?:repeat|loop) (?:the|this|my) (?:album|playlist|queue)`).test(n)) return sp("repeat", { mode: "context" });
  if (re(`(?:turn |switch )?(?:repeat|loop)(?: mode)? off|turn off (?:repeat|loop)(?: mode)?|stop (?:repeating|looping)|(?:no|dont) repeat`).test(n)) return sp("repeat", { mode: "off" });

  // ---- seek ----
  if ((m = n.match(/^(?:skip|jump|fast forward|go|move|scrub) (?:ahead|forward)(?: by)? (.+)$|^fast forward (.+)$/))) {
    const s = secondsOf(m[1] ?? m[2]);
    if (s !== null) return sp("seek", { how: "ahead", n: String(s) });
  }
  if ((m = n.match(/^(?:go|skip|jump|move|scrub) back(?:wards?)?(?: by)? (.+)$|^rewind(?: by)? (.+)$/))) {
    const s = secondsOf(m[1] ?? m[2]);
    if (s !== null) return sp("seek", { how: "back", n: String(s) });
  }
  if ((m = n.match(/^(?:go|skip|jump|seek|move|scrub) to (.+)$|^start (?:it |the song )?(?:from|at) (.+)$/))) {
    const s = secondsOf(m[1] ?? m[2]);
    if (s !== null && /\d/.test(m[1] ?? m[2])) return sp("seek", { how: "to", n: String(s) });
  }
  if (re(`restart ${SONG}|start ${SONG} over|play ${SONG} from the (?:start|beginning)`).test(n)) return sp("seek", { how: "to", n: "0" });

  // ---- the queue ----
  if (re(`whats (?:in|on) my (?:spotify |music )?queue|whats (?:in|on) (?:the )?spotify queue|(?:show|read|list) (?:me )?my (?:spotify |music )?queue|whats (?:up )?next ${ON}|whats up next|what (?:song )?(?:is|plays) (?:playing )?next|whats playing next|whats coming up next`).test(n)) return sp("queue_list");
  if ((m = n.match(/^(?:queue|queue up|add) (.+?) (?:to (?:the |my )?(?:spotify )?queue|next)$|^(?:queue|queue up) (.+?)(?: on spotify)?$|^play (.+?) (?:next|after this(?: one| song)?)$/))) {
    const q = (m[1] ?? m[2] ?? m[3]).trim();
    if (q && !/^(?:the|a|me|it|up|my|song|songs|music|this|that|this song)$/.test(q)) return sp("queue_add", { query: q });
  }

  // ---- the library ----
  if (re(`(?:i )?(?:like|love|heart) ${SONG}(?: ${ON})?|(?:save|add) ${THIS} to (?:my )?(?:liked songs|likes|library|favorites|favourites)|(?:like|heart) (?:it|this) ${ON}`).test(n)) return sp("like");
  if (re(`unlike ${SONG}|unlike (?:it|that)|(?:remove|take) ${THIS} (?:out of|from) (?:my )?(?:liked songs|likes|library|favorites|favourites)|unheart ${THIS}`).test(n)) return ask("unlike");
  if ((m = n.match(new RegExp(`^(?:add|put|save) ${THIS} (?:to|in|into|on) (?:my |the )?(.+)$`)))) {
    const name = playlistName(m[1]);
    if (name && !/^(?:queue|spotify queue|liked songs|likes|library|favorites|favourites)$/.test(name)) return sp("add", { name });
  }
  if ((m = n.match(new RegExp(`^(?:remove|take|delete) ${THIS} (?:from|out of) (?:my |the )?(.+)$`)))) {
    const name = playlistName(m[1]);
    if (name && !/^(?:queue|liked songs|likes|library|favorites|favourites)$/.test(name)) return ask("remove", { name });
  }
  if ((m = n.match(/^(?:make|create|start|new|build)(?: me)?(?: a| an)?(?: new)?(?: spotify)? (?:playlist|play list)(?: called| named)? (.+)$/))) return sp("create", { name: m[1].trim() });
  if ((m = n.match(/^(?:delete|remove|get rid of)(?: my| the)? (?:spotify )?(?:playlist|play list)(?: called| named)? (.+)$|^(?:delete|get rid of)(?: my| the)? (.+?) (?:playlist|play list)$/))) return ask("delete", { name: playlistName(m[1] ?? m[2]) });

  // ---- about the song ----
  if (re(`who (?:sings|sang|is singing|s singing)(?: this| that)?(?: song| track)?|who (?:is (?:this|the song|this song) by|made (?:this|this song)|wrote (?:this|this song))|whos (?:singing|this|this by)(?: song)?|who is this|what (?:band|artist|singer) is (?:this|that|playing)`).test(n)) return sp("about", { what: "artist" });
  if (re(`what album is (?:this|that|it|this song)(?: from| on)?|which album is (?:this|that)(?: from| on)?|whats the album|what album`).test(n)) return sp("about", { what: "album" });

  // ---- the listening log ----
  if ((m = n.match(/^what (?:was )?(?:that|the|this) (?:song|track) (?:i|we) (?:played|was playing|were playing|listened to|was listening to|heard)(?: on spotify)?(?: (.+))?$/))) return sp("history", { when: (m[1] ?? "").trim() });
  if ((m = n.match(/^what (?:did|have) (?:i|we) (?:listen(?:ed)? to|play(?:ed)?|hear(?:d)?)(?: on spotify)?(?: (.+))?$/))) return sp("history", { when: (m[1] ?? "").trim() });
  if ((m = n.match(/^when did i (?:last )?(?:play|listen to|hear) (.+?)(?: last)?$/))) return sp("history", { q: m[1].replace(/ on spotify$/, "").trim(), when: "" });

  // ---- settings ----
  if (re(`(?:turn on|start|enable) (?:the )?dj(?: mode| announcements)?|dj (?:mode )?on|announce (?:the )?songs|(?:start )?announcing songs`).test(n)) return sp("dj", { on: true });
  if (re(`(?:turn off|stop|disable) (?:the )?dj(?: mode| announcements)?|dj (?:mode )?off|stop announcing(?: the)? songs|(?:dont|do not) announce(?: the)? songs`).test(n)) return sp("dj", { on: false });
  if (re(`(?:connect|set up|link|sign in to|log in to|log into) (?:my )?spotify(?: account)?|spotify (?:setup|settings)|open (?:the )?spotify (?:card|settings)`).test(n)) return sp("setup");
  if (re(`(?:disconnect|unlink|sign out of|log out of) (?:my )?spotify(?: account)?`).test(n)) return sp("disconnect");
  return null;
}

const H = 3_600_000;
/** The time range a listening question means ("yesterday afternoon", "this morning", "last night", "on tuesday"),
 *  as [from, to) epoch ms, and how to say it. Default: the last 7 days. */
export function timeRange(when: string, now: Date): { from: number; to: number; say: string } {
  const w = when.trim().replace(/^(?:on |at |in |during )/, "");
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const part = (base: number, p: string | undefined): [number, number, string] => {
    switch (p) {
      case "morning": return [base + 5 * H, base + 12 * H, " morning"];
      case "afternoon": return [base + 12 * H, base + 18 * H, " afternoon"];
      case "evening": return [base + 17 * H, base + 24 * H, " evening"];
      case "night": return [base + 18 * H, base + 30 * H, " night"];
      default: return [base, base + 24 * H, ""];
    }
  };
  let m = w.match(/^(today|tonight|yesterday|this|last)(?: (morning|afternoon|evening|night))?$/);
  if (m) {
    let d = m[1];
    let p = m[2];
    if (d === "tonight") [d, p] = ["this", "night"];
    if (d === "this" && !p) d = "today";
    if (d === "last" && p !== "night") d = "yesterday";
    const base = d === "yesterday" || d === "last" ? day0 - 24 * H : day0;
    const [from, to] = part(base, p);
    const say = d === "yesterday" ? `yesterday${p ? ` ${p}` : ""}` : d === "last" ? "last night" : p ? `this ${p}` : "today";
    return { from, to: Math.min(to, now.getTime() + 1), say };
  }
  const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  m = w.match(/^(?:last )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?: (morning|afternoon|evening|night))?$/);
  if (m) {
    const back = (now.getDay() - DAYS.indexOf(m[1]) + 7) % 7 || 7;
    const [from, to, p] = part(day0 - back * 24 * H, m[2]);
    return { from, to, say: `on ${m[1][0].toUpperCase()}${m[1].slice(1)}${p}` };
  }
  m = w.match(/^(?:an |1 )?hour ago$|^(\d{1,2}) hours ago$/);
  if (m) {
    const h = Number(m[1] ?? 1);
    return { from: now.getTime() - (h + 1) * H, to: now.getTime() - Math.max(0, h - 1) * H, say: `about ${h} hour${h === 1 ? "" : "s"} ago` };
  }
  if (/^(?:earlier|just now|a (?:minute|moment|second) ago|before)$/.test(w)) return { from: now.getTime() - 3 * H, to: now.getTime() + 1, say: "earlier" };
  return { from: now.getTime() - 7 * 24 * H, to: now.getTime() + 1, say: "this week" };
}
