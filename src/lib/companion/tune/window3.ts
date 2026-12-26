// Tune everything: desk play: windows, the cursor games, screens, the block tower and the focus timer (desk.ts,
// deskPlay.ts, screens.ts, ctimers.ts). Defaults are the values the code used before, so nothing changes until the
// owner tunes it. Lines with {placeholders} keep them: the code fills them in.
import { tuneDefs } from "../tuneKit.ts";

const dw = tuneDefs("Desk and windows");
const gm = tuneDefs("Games");

export const DEFS = [
  // ---- how often it looks around ----
  dw.ms("desk.winPollMs", "Windows check every", "How often he looks at where your windows are (for peeking, climbing and napping).", 2000, 250, 30000, 50),
  dw.ms("desk.screenPollMs", "Screens check every", "How often he checks your screens.", 5000, 500, 60000, 100),
  dw.ms("desk.laserPollMs", "Laser key check every", "How often he checks whether the laser key is held. Lower makes him chase it more smoothly.", 50, 15, 500, 5),

  // ---- idle desk play ----
  dw.secs("desk.firstPlaySecs", "First desk play after", "After he starts, how long before he may peek or climb on his own.", 90, 0, 3600, 5),
  dw.secs("desk.playEverySecs", "Desk play at least every", "The shortest wait between peeks and climbs he starts on his own (livelier shortens it).", 180, 10, 7200, 10),
  dw.secs("desk.playRangeSecs", "Desk play wait varies by", "A random extra wait between peeks and climbs, up to this long.", 240, 0, 7200, 10),
  dw.odds("desk.peekOdds", "Peek or climb", "The chance he peeks from behind a window instead of climbing one.", 0.5),
  dw.num("desk.peekHidden", "How hidden when peeking", "How much of him is behind the window when he peeks.", 0.5, 0.1, 0.95, 0.01, "×"),
  dw.ms("desk.peekMs", "Peeks for", "How long he stays peeking out from behind a window.", 9000, 1000, 120000, 500),
  dw.num("desk.peekSpeed", "Walks to peek at", "How fast he walks to a peeking spot, times his normal speed.", 1.4, 0.2, 6, 0.1, "×"),
  dw.ms("desk.climbMaxMs", "Gives up climbing after", "The longest a climb may take before he gives up.", 30000, 5000, 300000, 1000),
  dw.num("desk.climbWalkSpeed", "Walks to climb at", "How fast he walks to the window side he climbs, times his normal speed.", 1.2, 0.2, 6, 0.1, "×"),
  dw.num("desk.climbSpeed", "Climbing speed", "How fast he climbs up a window's side, times his normal speed.", 0.8, 0.1, 6, 0.1, "×"),
  dw.ms("desk.sitMs", "Sits on a window for", "How long he sits on a title bar after climbing up.", 40000, 2000, 600000, 1000),
  dw.ms("desk.pushFirstMs", "First window push after", "With pushing windows on, the least time after sitting down before his first push.", 8000, 0, 120000, 500),
  dw.ms("desk.pushFirstRangeMs", "First push varies by", "A random extra wait before his first push, up to this long.", 15000, 0, 120000, 500),
  dw.ms("desk.pushEveryMs", "Pushes at least every", "The least time between window pushes.", 20000, 1000, 300000, 1000),
  dw.ms("desk.pushRangeMs", "Push wait varies by", "A random extra wait between window pushes, up to this long.", 25000, 0, 300000, 1000),
  dw.num("desk.pushMinPx", "Push at least", "The smallest nudge he gives a window.", 2, 1, 50, 1, "px"),
  dw.num("desk.pushMaxPx", "Push at most", "The biggest nudge he gives a window. Keep it at or above Push at least.", 5, 1, 100, 1, "px"),
  dw.num("desk.pushMaxW", "Pushes windows up to (width)", "Only windows this wide or narrower get pushed (with the height limit, by area).", 900, 200, 4000, 10, "px"),
  dw.num("desk.pushMaxH", "Pushes windows up to (height)", "Only windows this tall or shorter get pushed (with the width limit, by area).", 700, 100, 3000, 10, "px"),
  dw.secs("desk.napLeadSecs", "Walks to nap before sleep", "How long before he falls asleep he walks to a corner of your window to nap.", 25, 1, 300, 1),
  dw.ms("desk.napMaxMs", "Gives up the nap spot after", "If he doesn't fall asleep there, he leaves the nap spot after this long.", 60000, 5000, 600000, 5000),
  dw.secs("desk.backAfterSecs", "Welcome back after a break of", "He comments that you're back only after you were away at least this long.", 600, 30, 7200, 30),

  // ---- screens ----
  dw.ms("desk.followMs", "Follows you to a screen after", "In follow mode, how long the mouse must stay on another screen before he walks over.", 3000, 0, 60000, 100),
  dw.ms("desk.jumpMs", "Pops to a screen after", "In jump mode, how long the mouse must stay on another screen before he pops over.", 800, 0, 60000, 100),
  dw.num("desk.crossSpeed", "Walks between screens at", "How fast he walks off one screen and onto the next, times his normal speed.", 1.6, 0.2, 6, 0.1, "×"),
  dw.num("desk.crossInPx", "Walks onto a new screen", "How far onto the new screen he walks after crossing.", 160, 0, 1000, 10, "px"),

  // ---- block tower ----
  dw.secs("desk.blockEverySecs", "New block every", "How often he adds a block to his taskbar tower (with toys on).", 1200, 60, 14400, 60),
  dw.num("desk.maxBlocks", "Tower falls at", "How many blocks the tower holds before it falls and he starts again.", 24, 1, 48, 1, ""),
  dw.num("desk.blockSayEvery", "Says the count every", "He says the block count on every this many blocks (and when you ask).", 5, 1, 48, 1, ""),
  dw.lines("desk.blockLines", "A new block", "What he says about a new block. {n} is the block count.", ["Block {n}! My tower is growing."]),
  dw.lines("desk.towerFellLines", "The tower falls", "What he says when the tower falls.", ["Timber! My tower fell. Starting a new one."]),

  // ---- focus timer ----
  dw.secs("desk.pomoWorkSecs", "Focus timer: work", "How long each work round of the focus timer lasts (1500 s is 25 minutes).", 1500, 60, 14400, 60),
  dw.secs("desk.pomoBreakSecs", "Focus timer: break", "How long each break of the focus timer lasts (300 s is 5 minutes).", 300, 60, 3600, 60),
  dw.lines("desk.pomoBreakLines", "Focus timer: break time", "What he says when a break starts. {round} is the round number; change the minutes here if you change the times.", ["Break time! Round {round} done. Stretch and drink some water. Five minutes."]),
  dw.lines("desk.pomoWorkLines", "Focus timer: back to work", "What he says when a work round starts. {round} is the round number; change the minutes here if you change the times.", ["Back to work: round {round}. Twenty-five minutes. I'll guard quietly."]),

  // ---- cursor games ----
  gm.ms("desk.tagGameMs", "Tag lasts", "How long a game of tag lasts.", 90000, 10000, 900000, 5000),
  gm.num("desk.tagReachPx", "Tag reach", "How close he must get to the mouse to tag you.", 46, 10, 300, 1, "px"),
  gm.ms("desk.fleeMs", "Tag: runs away for", "After he tags you, how long he runs before he comes for you again.", 12000, 1000, 120000, 500),
  gm.num("desk.fleePx", "Tag: runs this far", "How far he runs from the mouse each time when you're it.", 260, 40, 1500, 10, "px"),
  gm.num("desk.tagChaseSpeed", "Tag: chase speed", "How fast he chases you, times his normal speed.", 2.2, 0.2, 8, 0.1, "×"),
  gm.num("desk.tagFleeSpeed", "Tag: run speed", "How fast he runs away, times his normal speed.", 2.6, 0.2, 8, 0.1, "×"),
  gm.lines("desk.tagStartLines", "Tag: start", "What he says when tag starts.", ["Tag! I'm it. Run!"]),
  gm.lines("desk.taggedLines", "Tag: he tags you", "What he says when he tags you.", ["Tag! You're it!"]),
  gm.lines("desk.gotMeLines", "Tag: you tag him", "What he says when you touch him while he runs.", ["You got me! Now I'm it!"]),
  gm.lines("desk.tooSlowLines", "Tag: too slow", "What he says when you didn't catch him in time.", ["Too slow! I'm coming for you!"]),
  gm.lines("desk.tagEndLines", "Tag: time's up", "What he says when a game of tag runs out of time.", ["Good game! That was fun."]),
  gm.lines("desk.noFairLines", "Grabbed during tag", "What he says when you grab him during tag.", ["Hey, no fair!"]),
  gm.lines("desk.gameOverLines", "A game stopped", "What he says when you stop tag or hide and seek.", ["Good game!"]),
  gm.num("desk.seekHidden", "Hide and seek: how hidden", "How much of him is behind a window when he hides.", 0.78, 0.1, 0.95, 0.01, "×"),
  gm.ms("desk.seekHideMs", "Hide and seek: hides after", "How long after the countdown line he vanishes and hides.", 2600, 0, 15000, 100),
  gm.ms("desk.seekGiveUpMs", "Hide and seek: comes out after", "If you don't find him, he comes out after this long.", 60000, 5000, 600000, 5000),
  gm.lines("desk.seekStartLines", "Hide and seek: start", "What he says when hide and seek starts.", ["Close your eyes… 3, 2, 1… find me!"]),
  gm.lines("desk.foundLines", "Hide and seek: found", "What he says when you find him. {secs} is how many seconds it took.", ["You found me! {secs} s."]),
  gm.lines("desk.seekGiveUpLines", "Hide and seek: not found", "What he says when he comes out because you didn't find him.", ["Here I am! You didn't find me."]),
  gm.num("desk.laserSpeed", "Laser: chase speed", "How fast he chases the laser dot, times his normal speed.", 3, 0.2, 10, 0.1, "×"),
  gm.ms("desk.laserJumpMs", "Laser: jumps at most every", "The least time between his jumps at the laser dot.", 1300, 100, 10000, 50),
  gm.lines("desk.laserLines", "Laser: spotted", "What he says when the laser dot appears.", ["A laser! I'll get it!"]),
  gm.lines("desk.laserHowLines", "Laser: how to play", "What he says when you ask for the laser game. {key} is the laser key.", ["Hold {key} and I'll chase the laser!"]),
  gm.lines("desk.noLaserKeyLines", "Laser: no key picked", "What he says when you ask for the laser game but no laser key is set.", ["Pick a laser key on the Companion page first."]),
];
