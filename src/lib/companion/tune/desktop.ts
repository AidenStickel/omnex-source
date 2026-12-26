// Tune everything: desktop life and screen awareness (owner's answers 4 and 6, 2026-12-26): climbing and riding
// windows (perch.ts, perchMath.ts), walking between screens (screens.ts) and reacting to the app in front
// (appReact.ts, aware.ts). Lines with {placeholders} keep them: the code fills them in.
import { tuneDefs } from "../tuneKit.ts";

const dw = tuneDefs("Desk and windows");
const sa = tuneDefs("Screen awareness");
const anim = tuneDefs("Animation");

export const DEFS = [
  // ---- climbing and riding windows ----
  anim.ms("anim.ms.climb", "Climb length", "How long one round of the climbing animation lasts (it repeats while he climbs). Higher = slower hands and feet.", 1600, 100, 20000, 50),
  dw.secs("desk.climbEverySecs", "Climbs a window at least every", "With Climb on windows on, the shortest wait between climbs he starts on his own (livelier shortens it).", 300, 20, 7200, 10),
  dw.secs("desk.climbRangeSecs", "Climb wait varies by", "A random extra wait between climbs, up to this long.", 300, 0, 7200, 10),
  dw.ms("desk.perchPollMs", "Windows check while on one", "How often he looks at your windows while he climbs or stands on one (about 10 times a second).", 100, 30, 2000, 10),
  dw.ms("desk.rideMs", "Stands on a window for", "How long he stays on a title bar before he climbs down by himself.", 45000, 3000, 900000, 1000),
  dw.num("desk.fallMaxSpeed", "Falls at most", "His top speed when a window under him closes or he climbs down. Lower lands softer.", 900, 150, 4000, 10, "px/s"),
  dw.num("desk.fallGravity", "Fall pull", "How fast a fall speeds up.", 2600, 300, 12000, 50, "px/s²"),
  dw.num("desk.dropAbovePx", "Lands with a bump from", "A fall at least this high ends with the landing animation; shorter ones just land.", 90, 0, 2000, 10, "px"),
  dw.num("desk.climbStepPx", "Steps onto the title bar", "How far onto the title bar he walks after climbing up.", 40, 0, 400, 2, "px"),

  // ---- screens ----
  dw.num("desk.hopMaxPx", "Hops between screens up to", "Walking to a screen next to his whose floor is higher or lower by up to this much, he hops; more and he pops over.", 220, 0, 2000, 10, "px"),
  dw.num("desk.hopHeightPx", "Hop height", "How high the hop between two screens goes.", 36, 0, 300, 2, "px"),
  dw.ms("desk.followIdleMs", "Follows your window after", "In follow me, when the mouse rests this long he goes to the screen of the window you use instead.", 8000, 500, 120000, 500),
  dw.secs("desk.allEverySecs", "Visits another screen every", "In all screens, the shortest wait before he walks or pops over to another screen.", 240, 20, 7200, 10),
  dw.secs("desk.allRangeSecs", "Screen visit wait varies by", "A random extra wait between visits to other screens, up to this long.", 240, 0, 7200, 10),

  // ---- reacting to the app in front ----
  sa.secs("aware.dwellSecs", "Reacts after the app stays", "How long an app must stay in front before he reacts to it (switching quickly doesn't count).", 6, 0, 120, 1),
  sa.secs("aware.gapSecs", "Reacts at most every", "The least time between two app reactions, at Normal talk. More talk halves it, Silent doubles it.", 120, 10, 7200, 10),
  sa.secs("aware.kindSecs", "Same kind of app again after", "He reacts to the same kind of app (a game, a video…) again only after this long.", 900, 30, 86400, 30),
  sa.num("aware.videoSleepMins", "Naps during a video after", "With a video in front this long and no mouse or keys for 2 minutes, he dozes off (0 = never).", 20, 0, 240, 1, "min"),
  sa.lines("aware.line.game", "A game", "What he says when a game comes to the front, before he goes quiet.", ["Game time! Good luck, I'll keep quiet.", "Go get 'em! I'll be quiet."]),
  sa.lines("aware.line.coding", "Code editor", "What he says when you open your code editor.", ["Coding time! I'll keep it down.", "Ooh, code. Want me to stay quiet?"]),
  sa.lines("aware.line.video", "A video", "What he says when a video comes to the front, before he sits and watches.", ["Movie time! I'll watch with you.", "Ooh, what are we watching?"]),
  sa.lines("aware.line.browsing", "A browser", "What he says when a browser comes to the front.", ["Exploring the web? Let me look too.", "What are we looking up?"]),
  sa.lines("aware.line.music", "A music app", "What he says when a music app comes to the front.", ["Music! Pick a good one.", "Ooh, DJ time."]),
  sa.lines("aware.line.chat", "A chat app", "What he says when a chat app comes to the front.", ["Say hi from me!", "Chatting with friends? Tell them I said hi."]),
  sa.lines("aware.line.omnex", "Omnex", "What he says when Omnex itself comes to the front.", ["Hey, that's my home!", "Welcome to Omnex!"]),
  sa.lines("aware.line.videoNap", "Dozes off in a video", "What he says when he dozes off during a long video.", ["So cozy… zzz."]),
];
