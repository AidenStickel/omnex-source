// Gestures hub by voice (zero tokens): "make thumbs up pause the music", "also make thumbs up confirm", "make swipe
// right go to the next slide when presenting", "turn off swipe for windows", "turn off the peace sign", "switch
// gestures to gaming", "save my gestures as movie night", "open the gesture menu", "practice thumbs up", "what does
// wave do", and the gesture doctor ("open the gesture doctor", "that was a swipe left"). Parsing only (the phrases are in lib/voice/gestureCommands.ts, the work in hub/voiceRun.ts).
// Pure: tests/ui/gestureHubVoice.test.mjs.
import { validKeys, type GCtx } from "../gestureCfg.ts";
import type { Group } from "./guide.ts";

export type HubCmd =
  | { op: "set" | "add"; ids: string[]; a: string; when?: GCtx }
  | { op: "drop"; ids: string[]; a?: string; group?: Group; when?: GCtx }
  | { op: "on" | "off"; ids: string[] }
  | { op: "profile"; name: string }
  | { op: "save"; name: string }
  | { op: "menu" }
  | { op: "practice"; ids: string[] }
  | { op: "what"; ids: string[] }
  | { op: "doctor" }
  | { op: "miss"; ids: string[] };

const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9+ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Ways to name each gesture (number words arrive as digits). Longest first when matching. */
const NAMES: [string, string[]][] = [
  ["wave", ["wave", "waving", "a wave", "hand wave"]],
  ["thumbsUp", ["thumbs up", "thumb up", "a thumbs up"]],
  ["thumbsDown", ["thumbs down", "thumb down", "a thumbs down"]],
  ["stop", ["open palm", "palm", "an open palm", "open hand", "raised hand", "stop hand", "stop sign", "hand up"]],
  ["swipeLeft", ["swipe left", "left swipe", "swiping left"]],
  ["swipeRight", ["swipe right", "right swipe", "swiping right"]],
  ["swipeLeft swipeRight", ["swipe", "swipes", "swiping", "swipe left and right", "swiping left and right"]],
  ["pointLeft", ["point left", "pointing left"]],
  ["pointRight", ["point right", "pointing right"]],
  ["pointLeft pointRight", ["point", "pointing", "points"]],
  ["sign:ok", ["ok sign", "okay sign", "ok", "okay", "the ok sign"]],
  ["sign:peace", ["peace sign", "peace", "v sign", "victory sign"]],
  ["sign:rockOn", ["rock on", "rock on sign", "horns"]],
  ["sign:pinch", ["pinch", "a pinch"]],
  ["sign:three", ["3 finger sign", "3 fingers sign"]],
  ["sign:heart", ["heart hands", "heart", "heart sign", "a heart"]],
  ["head:lookLeft", ["look left", "looking left"]],
  ["head:lookRight", ["look right", "looking right"]],
  ["head:lookUp", ["look up", "looking up"]],
  ["pose:armsUp", ["arms up", "both arms up", "raising my arms", "raise my arms", "hands up"]],
  ["pose:clap", ["clap", "a clap", "clapping"]],
  ["pose:leanIn", ["lean in", "leaning in", "lean forward"]],
  ["pose:leanBack", ["lean back", "leaning back"]],
  ["pose:standUp", ["stand up", "standing up"]],
  ["draw:check", ["air check", "check", "a check", "check mark", "tick", "air drawn check", "drawing a check"]],
  ["draw:x", ["air x", "x", "an x", "cross", "air drawn x", "drawing an x"]],
  ["draw:circle", ["air circle", "circle", "a circle", "air drawn circle", "drawing a circle"]],
  ["draw:arrow", ["air arrow", "arrow", "an arrow", "air drawn arrow", "drawing an arrow"]],
  ["count:1", ["1 finger", "1 fingers"]],
  ["count:2", ["2 fingers", "2 finger"]],
  ["count:3", ["3 fingers", "3 finger"]],
  ["count:4", ["4 fingers", "4 finger"]],
  ["count:5", ["5 fingers", "5 finger"]],
  ["expr:nod", ["nod", "nodding", "a nod", "head nod"]],
  ["expr:shake", ["head shake", "shake my head", "shaking my head", "shake"]],
  ["expr:smile", ["smile", "smiling", "a smile"]],
  ["expr:wink", ["wink", "winking", "a wink"]],
  ["expr:browRaise", ["raised eyebrows", "eyebrows raised", "raise my eyebrows", "raising my eyebrows", "eyebrow raise"]],
  ["expr:mouthOpen", ["mouth open", "open mouth", "open my mouth", "opening my mouth"]],
  ["expr:laugh", ["laugh", "laughing"]],
  ["expr:surprise", ["surprised face", "surprise"]],
  ["expr:sad", ["frown", "frowning", "sad face"]],
  ["expr:tongue", ["tongue out", "sticking my tongue out", "stick my tongue out"]],
  ["expr:eyesClosed", ["eyes closed", "closing my eyes", "close my eyes"]],
];
const strip = (t: string) => t.replace(/^(the|my|a|an) /, "").replace(/ gestures?$/, "");

/** The gesture ids a name stands for (taught gestures by their name), or null. */
export function gestureIds(text: string, customs: { id: string; name: string }[] = []): string[] | null {
  const t = norm(text);
  const cands = [t, strip(t), strip(strip(t))];
  for (const c of customs) if (cands.includes(norm(c.name))) return [`sign:custom:${c.id}`];
  for (const [ids, names] of NAMES) if (names.some((n) => cands.includes(n))) return ids.split(" ");
  return null;
}

/** All gesture names, longest first, for splitting "<gesture> <action>". */
function allNames(customs: { id: string; name: string }[]): string[] {
  const out = [...NAMES.flatMap(([, n]) => n), ...customs.map((c) => norm(c.name))];
  const withArticles = out.flatMap((n) => [n, `the ${n}`, `my ${n}`, `${n} gesture`, `the ${n} gesture`, `my ${n} gesture`]);
  return [...new Set(withArticles)].filter(Boolean).sort((a, b) => b.length - a.length);
}

const ACTS: [RegExp, string][] = [
  [/^(pause|play|play pause|pause or play|pause and play|play or pause)( the| my)?( music| song| songs| media| video)?$/, "pauseMedia"],
  [/^(pause the music|pause music|stop the music)$/, "pauseMedia"],
  [/^(next song|next track|skip( the| this)? (song|track)|skip|play the next song|the next song)$/, "nextSong"],
  [/^(previous song|previous track|last song|go back a song|the previous song|back a song)$/, "previousSong"],
  [/^(stop talking|stop omnex talking|stop you talking|be quiet|shush|quiet)$/, "stopTalking"],
  [/^(wake( omnex| you| you up| up)?|listen|start listening|make you listen|wake word)$/, "wake"],
  [/^(yes|confirm|say yes|agree|accept)$/, "yes"],
  [/^(no|say no|decline)$/, "no"],
  [/^(like|like (the|this|that) (song|answer|one)|like songs|like it)$/, "like"],
  [/^(dislike|dislike (the|this|that) (song|answer|one)|dislike it)$/, "dislike"],
  [/^((toggle |turn )?(the )?mouse mode( on and off| on or off)?|(start|stop) the mouse)$/, "mouseMode"],
  [/^(next slide|the next slide|advance( the)? slides?|forward a slide)$/, "slideNext"],
  [/^(previous slide|the previous slide|last slide|back a slide|go back a slide)$/, "slidePrev"],
  [/^((the )?next (lesson )?step|next lesson step)$/, "lessonNext"],
  [/^((the )?previous (lesson )?step|back a step|go back a step|step back)$/, "lessonBack"],
  [/^(switch windows?|next window|change windows?|alt tab)$/, "nextWindow"],
  [/^(show( the)? desktop)$/, "showDesktop"],
  [/^(minimize( the| this)?( window)?)$/, "minimize"],
  [/^(maximize( the| this)?( window)?)$/, "maximize"],
  [/^((turn )?(the )?volume up|louder|turn it up|raise the volume)$/, "volumeUp"],
  [/^((turn )?(the )?volume down|quieter|softer|turn it down|lower the volume)$/, "volumeDown"],
  [/^(mute|unmute|mute( the)? (sound|volume|audio)|mute or unmute)$/, "mute"],
  [/^((move|send) )?argus (over )?to (the )?(monitor|screen) (i look at|im looking at|i am looking at)$/, "argusLook"],
  [/^((move|send) )?argus (one )?((monitor|screen) )?(to the )?left$/, "argusLeft"],
  [/^((move|send) )?argus (one )?((monitor|screen) )?(to the )?right$/, "argusRight"],
  ...[1, 2, 3, 4].map((n): [RegExp, string] => [new RegExp(`^((move|send) )?argus to (monitor|screen) (${n}|${["one", "two", "three", "four"][n - 1]})$`), `argusMon${n}`]),
  [/^(nothing|do nothing|none)$/, "none"],
  [/^((the |its |his )?default|what it did before|the usual|normal)$/, ""],
];
const KEYWORD: Record<string, string> = { control: "ctrl", ctl: "ctrl", option: "alt", windows: "win", "page down": "pagedown", "page up": "pageup", esc: "escape", return: "enter", spacebar: "space", "space bar": "space", arrow: "", key: "", keys: "" };

/** An action from words ("pause the music" → "pauseMedia", "press control s" → "key:ctrl+s", "say open music" →
 *  "say:open music"), or null. */
export function actionOf(text: string): string | null {
  let t = norm(text).replace(/^(also |instead )/, "");
  t = t.replace(/^(to |do |go to |be |into |mean )/, "").replace(/^(the )/, (m) => (/^the (next|previous|default)/.test(t) ? m : ""));
  if (/^(say|run) .+/.test(t)) return `say:${t.replace(/^(say|run) /, "").slice(0, 200)}`;
  const pk = t.match(/^press (.+)$/);
  if (pk) {
    let k = ` ${pk[1]} `;
    for (const [w, r] of Object.entries(KEYWORD)) k = k.replace(new RegExp(` ${w} `, "g"), r ? ` ${r} ` : " ");
    const combo = k.trim().replace(/\s*(\+|plus|and|then)\s*/g, " ").split(" ").filter(Boolean).join("+");
    return validKeys(combo) ? `key:${combo}` : null;
  }
  for (const [re, a] of ACTS) if (re.test(t)) return a;
  return null;
}

const CTX_RE = /(?:^| )(?:when|while|during|in|for|with|on)(?: the| a| my)? (music(?: is)?(?: playing| plays| on)?|songs?(?: are| is)? playing|songs|lessons?|quiz(?:zes)?|presenting|presentations?|(?:a )?slide ?shows?|slides|(?:a )?games?|gaming|i(?:m| am) (?:gaming|presenting|playing games)|desktop|normally|otherwise)$/;
/** A context from words ("music is playing" → music, "presenting" → present), or null. */
export function ctxOf(text: string): GCtx | null {
  const t = norm(text);
  if (/^(music|songs|song)/.test(t)) return "music";
  if (/^(lesson|lessons|quiz|quizzes)/.test(t)) return "lesson";
  if (/presenting|presentation|slide/.test(t)) return "present";
  if (/game|gaming/.test(t)) return "game";
  if (/^(desktop|normally|otherwise)/.test(t)) return "desktop";
  return null;
}
/** A group from words ("windows" → pc), or null. */
export function groupOf(text: string): Group | null {
  const t = norm(text).replace(/^(the|my) /, "");
  if (/^(windows?|pc|computer|apps?|the desktop|keys|keyboard)$/.test(t)) return "pc";
  if (/^(the )?mouse$/.test(t)) return "mouse";
  if (/^(companion|argus|omnex|you|answers|questions)$/.test(t)) return "companion";
  return null;
}

const GERUND: Record<string, string> = { liking: "like", disliking: "dislike", pausing: "pause", playing: "play", skipping: "skip", waking: "wake", muting: "mute", switching: "switch", showing: "show", minimizing: "minimize", maximizing: "maximize", confirming: "confirm", saying: "say", running: "run", pressing: "press", going: "go", turning: "turn", changing: "change", raising: "raise", lowering: "lower" };
/** "liking songs" → "like songs". */
const unGerund = (t: string) => norm(t).replace(/^(\w+)/, (w) => GERUND[w] ?? w);

/** Splits "<gesture> <rest>" (the longest gesture name that starts the text). */
function lead(t: string, customs: { id: string; name: string }[]): { ids: string[]; rest: string } | null {
  for (const n of allNames(customs)) {
    if (t === n || t.startsWith(`${n} `)) {
      const ids = gestureIds(n, customs);
      if (ids) return { ids, rest: t.slice(n.length).trim() };
    }
  }
  return null;
}
/** "…when presenting" off the end. */
function tail(t: string): { body: string; when?: GCtx } {
  const m = t.match(CTX_RE);
  if (!m) return { body: t };
  const when = ctxOf(m[1]);
  return when ? { body: t.slice(0, m.index).trim(), when } : { body: t };
}

/** The 8 hand gestures (the gesture doctor learns these). */
const HAND = new Set(["wave", "thumbsUp", "thumbsDown", "stop", "pointLeft", "pointRight", "swipeLeft", "swipeRight"]);
const MISS_RE = [
  /^(?:that was|that was supposed to be|that was meant to be|i did|i just did|i made|i was doing|missed|you missed|it missed|you didnt see|you didnt catch|you did not see) (?:a |an |the |my )?(.+?)(?: gesture)?$/,
  /^(?:the |my )?(.+?)(?: gesture)? (?:didnt work|did not work|was missed|got missed)$/,
];
/** Gesture doctor: "open the gesture doctor"; "that was a swipe left", "I did a thumbs up", "missed: point right". */
export function parseDoctor(t: string): HubCmd | null {
  if (/^((open|start|show|run|launch|bring up|pull up)( up)? )?(the |my )?gestures? doctor$/.test(t) || /^(fix|tune up|doctor) (my |the )?gestures$/.test(t)) return { op: "doctor" };
  // An idiom, not a gesture.
  if (/^(you |it )?missed the point$/.test(t)) return null;
  for (const re of MISS_RE) {
    const m = t.match(re);
    if (!m) continue;
    const ids = gestureIds(m[1]);
    return ids && ids.every((id) => HAND.has(id)) ? { op: "miss", ids } : null;
  }
  return null;
}

/** A gestures-hub command from what was said, or null when it isn't one. */
export function parseHub(said: string, customs: { id: string; name: string }[] = []): HubCmd | null {
  const t = norm(said).replace(/^(hey )?(argus|omnex|companion|crt bot|bot) /, "").replace(/^(please|can you|could you) /, "").replace(/ please$/, "");
  if (!t) return null;
  // Gesture doctor.
  const doc = parseDoctor(t);
  if (doc) return doc;
  // The quick menu.
  if (/^((open|show|bring up|pull up)( me)? (the |my )?)?(quick )?gestures? (quick )?menu$/.test(t) || /^quick gestures?$/.test(t) || /^(open|show) (the |my )?quick gestures?$/.test(t)) return { op: "menu" };
  // Profiles.
  let m = t.match(/^(?:switch|change|set|put) (?:my |the )?gestures? (?:profile )?(?:to|for) (.+)$/) ?? t.match(/^(?:use|load|switch to) (?:the |my )?(.+?) gestures?(?: profile)?$/) ?? t.match(/^gestures? (?:profile|set|mode) (.+)$/) ?? t.match(/^(?:switch|change) to (?:the |my )?(.+?) (?:gesture )?profile$/);
  if (m) return { op: "profile", name: m[1].replace(/ (mode|profile|set)$/, "").trim() };
  m = t.match(/^save (?:my |these |the |this )?(?:gestures?|gesture profile|gesture set|profile) as (.+)$/);
  if (m) return { op: "save", name: m[1].trim() };
  // Practice.
  m = t.match(/^(?:lets |let me |i want to )?practi[cs]e (?:my |the )?(.+)$/);
  if (m) {
    if (/^(gestures?|hand gestures|camera gestures)$/.test(m[1])) return { op: "practice", ids: [] };
    const ids = gestureIds(m[1], customs);
    return ids ? { op: "practice", ids } : null;
  }
  // What a gesture does.
  m = t.match(/^what (?:does|do) (?:the |my |a )?(.+?) (?:gesture )?do(?: now)?$/);
  if (m) {
    const ids = gestureIds(m[1], customs);
    return ids ? { op: "what", ids } : null;
  }
  // On / off, and "turn off <gesture> for <windows | music | an action>".
  m = t.match(/^(?:turn|switch) (on|off) (.+)$/) ?? t.match(/^(enable|disable) (.+)$/) ?? t.match(/^(?:turn|switch) (.+) (on|off)$/);
  if (m) {
    const on = m[1] === "on" || m[1] === "enable" || m[2] === "on";
    const what = m[2] === "on" || m[2] === "off" ? m[1] : m[2];
    const l = lead(what, customs);
    if (!l) return null;
    if (!l.rest) return { op: on ? "on" : "off", ids: l.ids };
    const f = l.rest.match(/^(?:for|in|when|while|during|on) (.+)$/);
    if (on || !f) return null;
    const when = ctxOf(f[1]);
    const group = groupOf(f[1]);
    const a = actionOf(f[1]);
    if (group) return { op: "drop", ids: l.ids, group };
    if (when) return { op: "drop", ids: l.ids, when };
    if (a !== null) return { op: "drop", ids: l.ids, a };
    return null;
  }
  // "stop <gesture> from <action>", "don't let <gesture> <action>".
  m = t.match(/^stop (.+?) from (.+)$/);
  if (m) {
    const ids = gestureIds(m[1], customs);
    const a = actionOf(unGerund(m[2]));
    return ids && a !== null ? { op: "drop", ids, a } : null;
  }
  // "add <action> to <gesture>".
  m = t.match(/^add (.+) to (?:the |my )?(.+?)(?: gesture)?$/);
  if (m) {
    const ids = gestureIds(m[2], customs);
    const { body, when } = tail(m[1]);
    const a = actionOf(body);
    return ids && a !== null ? { op: "add", ids, a, ...(when ? { when } : {}) } : null;
  }
  // "make / set / change <gesture> [to|also] <action> [when <context>]", "<gesture> should <action>".
  const also = /^also /.test(t);
  m = t.replace(/^also /, "").match(/^(?:make|set|change|have|let) (.+)$/) ?? t.match(/^(.+) should (?:also )?(.+)$/);
  if (!m) return null;
  const body0 = m.length > 2 ? `${m[1]} ${m[2]}` : m[1];
  const l = lead(body0, customs);
  if (!l || !l.rest) return null;
  const add = also || /(^| )also /.test(l.rest) || / should also /.test(t);
  const { body, when } = tail(l.rest.replace(/^(to|also|instead)( |$)/, "").replace(/^also /, ""));
  const a = actionOf(body);
  if (a === null) return null;
  return { op: add ? "add" : "set", ids: l.ids, a, ...(when ? { when } : {}) };
}
