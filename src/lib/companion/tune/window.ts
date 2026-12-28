// Tune everything: the companion window itself: its loop, the bubble, the type box, the lyrics box layout and the
// window's room (runtime.ts, CompanionWindow.tsx, LyricsBox.tsx, lyricsSize.ts, CameraDot.tsx, PlayLayer.tsx).
// Defaults are the values the code used before, so nothing changes until the owner tunes it.
import { tuneDefs } from "../tuneKit.ts";

const mv = tuneDefs("Movement");
const vb = tuneDefs("Voice and bubble");
const dw = tuneDefs("Desk and windows");
const br = tuneDefs("Brain");
const tp = tuneDefs("Toys and play");
const ly = tuneDefs("Lyrics and captions");
const cam = tuneDefs("Camera reactions");

export const DEFS = [
  // ---- Movement ----
  mv.num("win.dragStartPx", "Drag starts after", "How far you must move the mouse while holding him before it counts as a drag. Raise it if clicks turn into drags.", 5, 1, 40, 1, "px"),
  mv.odds("win.dizzyOdds", "Dizzy after a hard landing", "The chance he gets dizzy after a hard throw or drop lands. Raise it for more dizzy spells.", 0.35),
  mv.ms("win.dizzyDelayMs", "Dizzy starts after", "How long after landing the dizzy spell starts.", 800, 0, 5000, 50),
  mv.num("win.dropSoundHit", "Thud sound from", "How hard he must hit the floor before the thud plays. Lower it to hear the thud more often.", 900, 0, 5000, 50, "px/s"),
  mv.num("win.dropVolume", "Thud loudness", "How loud the landing thud is, as a share of the companion volume.", 0.6, 0, 1, 0.05, "×"),
  mv.num("win.lookRangePx", "Eye range", "How far the mouse must be for his eyes to turn all the way. Lower makes his eyes follow the mouse more eagerly.", 300, 50, 2000, 10, "px"),
  mv.ms("win.landSurpriseMs", "Woken by a throw: surprised after", "When you grab or throw him while he sleeps, how long after landing he looks surprised.", 750, 0, 10000, 50),
  mv.ms("win.landWakeMs", "Woken by a throw: stretches after", "How long after landing he does his wake-up stretch.", 1950, 0, 10000, 50),
  mv.ms("win.landListenMs", "Woken by a throw: listens after", "How long after landing he starts listening (when a click calls him).", 2300, 0, 10000, 50),

  // ---- Voice and bubble ----
  vb.num("bubble.roomPx", "Bubble room", "Space above him in the window for the speech bubble. Raise it if long lines get cut off at the top.", 170, 80, 600, 5, "px"),
  vb.ms("bubble.perCharMs", "Extra bubble time per letter", "Longer lines stay up longer: this much extra time for each letter, on top of the bubble seconds.", 45, 0, 300, 5),
  vb.ms("bubble.replyMaxMs", "Most extra time for a reply", "The longest a voice reply's bubble may stay beyond the bubble seconds.", 20000, 0, 120000, 1000),
  vb.ms("bubble.lineMaxMs", "Most extra time for his own lines", "The longest one of his own lines may stay beyond the bubble seconds.", 15000, 0, 120000, 1000),
  vb.secs("bubble.lineSecs", "His lines when the bubble never hides", "When the bubble setting is set to never hide, his own lines still go away after this long.", 10, 1, 300, 1),
  vb.num("bubble.longChars", "Long reply from", "Replies longer than this many letters are cut short in the bubble with an Open in Omnex button.", 260, 40, 2000, 10, ""),
  vb.num("bubble.cutChars", "Letters shown of a long reply", "How many letters of a long reply the bubble shows before the “…”. Keep it at or below Long reply from.", 250, 20, 2000, 10, ""),
  vb.num("bubble.gapPx", "Bubble gap", "Space between the top of his head and the speech bubble.", 6, 0, 80, 1, "px"),
  vb.num("bubble.stackMaxPx", "Bubble height over lyrics", "The tallest the bubble may be when it sits on top of the lyrics box (captions first).", 150, 60, 600, 5, "px"),
  vb.text("bubble.placeholder", "Type box hint", "The grey hint in the little type box before you type.", "Ask me anything…", 80),
  vb.ms("win.talkHoldMs", "Talking face lingers", "How long his talking face stays after the voice pauses. Raise it if his mouth flickers between words.", 500, 0, 5000, 50),
  vb.num("win.cueCharsPerSec", "Gesture timing", "How many letters a second he assumes the voice speaks, to time his gestures to the words. Raise it if gestures come late.", 14, 4, 40, 1, ""),
  vb.ms("win.clickListenGapMs", "Click to listen gap", "A click starts listening only if the last click was at least this long ago (so poking him doesn't).", 1500, 0, 10000, 50),
  vb.ms("win.activeMs", "Stays shown after the wake word", "With Show set to after the wake word, how long he stays on screen after you talk to him.", 30000, 1000, 600000, 1000),

  // ---- Brain ----
  br.ms("win.brainTickMs", "Thinks every", "How often he decides what to do next. Lower makes him react faster.", 250, 50, 2000, 10),
  br.num("win.wakeNear", "Mouse wakes him within", "How close the mouse must come to wake him, as a share of his size. 0 turns mouse waking off.", 0.9, 0, 5, 0.05, "×"),
  br.ms("win.mouseWakeMs", "Awake after the mouse wakes him", "How long he stays awake after the mouse wakes him.", 120000, 0, 1800000, 5000),
  br.ms("win.grabWakeMs", "Awake after a grab wakes him", "How long he stays awake after you grab or throw him awake.", 120000, 0, 1800000, 5000),
  br.ms("win.wakeCmdMs", "Awake after “wake up”", "How long he stays awake after you tell him to wake up or press Reset.", 300000, 0, 3600000, 5000),
  br.ms("win.voiceWakeMs", "Awake after talking", "How long he stays awake after you stop talking with him, even in quiet hours. Stops him dozing off and booting up again between sentences.", 30000, 0, 600000, 1000),

  // ---- Toys and play ----
  tp.ms("win.petHoverMs", "Pet after hovering", "How long the mouse must rest on him before it counts as petting.", 700, 100, 10000, 50),
  tp.num("win.petsMax", "Pets per visit", "How many pets in a row he reacts to before you move the mouse away. 0 turns petting off.", 3, 0, 20, 1, ""),
  tp.ms("win.petGapMs", "Gap between pets", "How long he waits before the next pet counts.", 900, 0, 10000, 50),
  tp.num("toys.menuRadiusPx", "Menu size", "How far the right-click menu's buttons sit from him.", 62, 30, 300, 1, "px"),
  tp.num("toys.gamesRadiusPx", "Games menu size", "How far the games ring's buttons sit from him.", 84, 30, 300, 1, "px"),

  // ---- Desk and windows ----
  dw.num("win.minWidthPx", "Window width", "The least width of his window, which also limits how far toys and the ball can go. Raise it for more play room.", 300, 200, 1200, 10, "px"),
  dw.num("win.cardRoomPx", "Status card room", "Space above the bubble for the status card while it shows.", 236, 100, 800, 2, "px"),
  dw.ms("win.cardAutoMs", "Status card hides after", "With Card time on auto, the status card closes by itself after this long unless pinned.", 20000, 2000, 300000, 1000),
  dw.ms("win.cardRefreshMs", "Status card refreshes every", "How often the open status card asks for fresh numbers.", 10000, 1000, 120000, 500),
  dw.num("win.signLift", "Sign height", "How high the countdown and progress sign sits, as a share of his size.", 0.72, 0, 2, 0.01, "×"),
  dw.ms("win.cursorPollMs", "Mouse check every", "How often he checks where the mouse is (petting, click-through, waking). Lower is snappier but busier.", 50, 15, 500, 5),
  dw.ms("win.sensePollMs", "Screen check every", "How often he checks for full screen, games, the app you use and how long you've been idle.", 1500, 250, 10000, 50),
  dw.ms("win.edgesPollMs", "Window edges check every", "How often he looks for window edges he can stand on.", 1500, 250, 10000, 50),
  dw.ms("win.mediaPollMs", "Music check every", "How often he checks whether music or video is playing.", 4000, 500, 30000, 250),

  // ---- Lyrics and captions ----
  ly.num("bubble.lyricsClear", "Lyrics box lift", "How high above him the lyrics box sits, in his own pixels (48 is his full height). Raise it if he covers the words.", 43, 30, 120, 1, ""),
  ly.num("bubble.lyricsGapPx", "Lyrics box gap", "Extra space under the lyrics box.", 6, 0, 80, 1, "px"),
  ly.num("bubble.lyricsFontPx", "Lyrics text size", "Text size of the lyrics at 100% box size (the Text box size slider scales it).", 12, 6, 40, 0.5, "px"),
  ly.num("bubble.lyricsBoxPx", "Lyrics box height", "Height of the lyrics box at 100% box size (the Text box size slider scales it).", 66, 20, 400, 1, "px"),
  ly.num("bubble.lyricsPadPx", "Lyrics box padding", "Extra room added to the lyrics box height at any size.", 10, 0, 80, 1, "px"),

  // ---- Camera reactions ----
  cam.ms("win.camLookMs", "Looks at you for", "After the camera last saw you, how long he keeps looking at you before following the mouse again.", 1500, 100, 10000, 50),
];
