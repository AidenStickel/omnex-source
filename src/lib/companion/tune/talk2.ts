// Tune everything: lyrics and captions (lrc.ts, lyricsPlan.ts, src/companion/lyrics.ts), comments (comments.ts) and
// check-in timings (statusAlerts.ts). Defaults are the values the code used before.
import { tuneDefs } from "../tuneKit.ts";

const lyrics = tuneDefs("Lyrics and captions");
const talk = tuneDefs("Talking");

export const DEFS = [
  // Lyrics timing and look
  lyrics.ms("lyrics.singLeadMs", "Sing lead", "He mouths each word this much ahead of its time stamp, the way people do. Minus makes him sing behind.", 120, -1000, 1000, 10),
  lyrics.ms("lyrics.wordMs", "Longest sung word", "The longest a word lasts when the lyrics have no word times. Higher = slower karaoke on long lines.", 420, 100, 2000, 10),
  lyrics.num("lyrics.mouthScale", "Singing mouth size", "How wide he opens his mouth while singing along. Lower = subtler, higher = bigger.", 1, 0, 2, 0.05, "×"),
  lyrics.num("lyrics.scrollLines", "Scrolling lyric lines", "How many lyric lines the scrolling style shows at once.", 3, 1, 8, 1),
  lyrics.secs("lyrics.idleSecs", "Asked-for lyrics end after", "Lyrics or captions you asked for end after this long with nothing playing or heard.", 180, 15, 1800, 15),

  // Captions
  lyrics.ms("lyrics.captionFadeMs", "Captions fade after", "Captions disappear after this long with no new words. Higher = they stay up longer.", 8000, 1000, 60000, 500),
  lyrics.num("lyrics.captionChars", "Caption line length", "The most characters on one caption line. Lower = shorter, narrower lines.", 34, 12, 100, 1),
  lyrics.num("lyrics.captionLinesScroll", "Caption lines (scrolling)", "How many caption lines show in the scrolling style.", 3, 1, 8, 1),
  lyrics.num("lyrics.captionLinesKaraoke", "Caption lines (karaoke)", "How many caption lines show in the karaoke style (the newest line is the lit one).", 2, 1, 8, 1),
  lyrics.ms("lyrics.resumeMs", "Captions resume after talking", "With Voice first, captions pick up this long after you and he stop talking.", 1200, 0, 10000, 100),
  lyrics.ms("lyrics.listeningMs", "“Listening…” shows for", "How long the “Listening…” note shows when captions start.", 4000, 0, 20000, 250),
  lyrics.ms("lyrics.errorMs", "Caption problem shows for", "How long a caption problem note stays up.", 8000, 1000, 60000, 500),

  // Notes shown in the bubble
  lyrics.text("lyrics.note.instrumental", "Instrumental note", "Shown instead of words when the song is instrumental.", "♪ Instrumental ♪", 80),
  lyrics.text("lyrics.note.break", "Break note", "Shown in the karaoke style between sung lines.", "♪ ♪ ♪", 80),
  lyrics.text("lyrics.note.listening", "Listening note", "Shown when captions start, before any words arrive.", "Listening…", 80),
  lyrics.text("lyrics.note.paused", "Captions paused note", "Shown while captions wait for you and him to finish talking.", "Captions paused while we talk", 80),
  lyrics.text("lyrics.note.needServer", "Speech server note", "Shown when captions can't reach the local speech server.", "Captions need the local speech server (Voice page).", 120),

  // What he says about lyrics
  lyrics.lines("lyrics.line.stop", "Captions off reply", "What he says to “stop captions”.", ["Okay, captions off."]),
  lyrics.lines("lyrics.line.off", "Lyrics turned off reply", "What he says when you ask for lyrics but they are turned off.", ["Lyrics and captions are turned off. Turn them on on the Companion page."]),
  lyrics.lines("lyrics.line.captions", "Captions on reply", "What he says to “caption this”.", ["Captions on."]),
  lyrics.lines("lyrics.line.show", "Lyrics on reply", "What he says to “show the lyrics”.", ["Here come the lyrics."]),
  lyrics.lines("lyrics.line.songBy", "Song and artist reply", "His answer to “What song is this?” when he knows the artist. {song} and {artist} are filled in.", ["This is {song} by {artist}."]),
  lyrics.lines("lyrics.line.song", "Song only reply", "His answer to “What song is this?” without an artist. {song} is filled in.", ["This is {song}."]),
  lyrics.lines("lyrics.line.heard", "Heard words reply", "His answer to “What song is this?” with no title, only words he hears. {heard} is filled in.", ["I can't see a title, but I hear: “{heard}”."]),

  // Comments on what you're doing
  talk.secs("comment.gapRarely", "Comments “rarely”: at most every", "The least time between two comments at the Rarely setting.", 1800, 60, 14400, 30),
  talk.secs("comment.gapSometimes", "Comments “sometimes”: at most every", "The least time between two comments at the Sometimes setting.", 720, 60, 14400, 30),
  talk.secs("comment.gapOften", "Comments “often”: at most every", "The least time between two comments at the Often setting.", 300, 30, 14400, 30),
  talk.secs("comment.repeatSecs", "Same comment again after", "One kind of comment (say, “Nice tune!”) repeats only after this long.", 7200, 300, 86400, 300),
  talk.secs("comment.backAfterSecs", "“Welcome back” after a break of", "How long you must be away before he welcomes you back.", 600, 60, 14400, 30),
  talk.secs("comment.stretchSecs", "Stretch reminder after coding", "How long a coding session lasts before he suggests a stretch.", 3000, 300, 14400, 60),
  talk.secs("comment.browseSecs", "Break reminder after browsing", "How long you browse before he suggests a break.", 2700, 300, 14400, 60),
  talk.num("comment.lateFrom", "“Getting late” from hour", "The hour (0–23) from which he reminds you to sleep.", 23, 0, 23, 1),
  talk.num("comment.lateUntil", "“Getting late” until hour", "The hour (0–23) at which the sleep reminders stop.", 4, 0, 23, 1),
  talk.lines("comment.line.buildFail", "Build failed comment", "What he says when a build or tests fail.", ["Build failed? You've got this."]),
  talk.lines("comment.line.buildPass", "Build passed comment", "What he says when a build or tests pass.", ["Build passed! Nice work!"]),
  talk.lines("comment.line.back", "Welcome back comment", "What he says when you come back after a break.", ["Welcome back!"]),
  talk.lines("comment.line.stretch", "Stretch comment", "What he says after a long coding session.", ["Long coding session! Time to stretch?"]),
  talk.lines("comment.line.late", "Late night comment", "What he says late at night.", ["It's getting late. Don't forget to sleep!"]),
  talk.lines("comment.line.music", "Music comment", "What he says when music is playing.", ["Nice tune!"]),
  talk.lines("comment.line.browse", "Browsing comment", "What he says after a lot of browsing.", ["That's a lot of browsing. Need a break?"]),

  // Check-ins (statusAlerts.ts)
  talk.secs("talk.checkInEverySecs", "Hourly check-in every", "With hourly check-ins, how long between them.", 3600, 300, 86400, 60),
  talk.secs("talk.checkInAwaySecs", "Check in when back after", "With “when I come back” check-ins, how long you must be away first.", 600, 60, 14400, 30),
  talk.secs("talk.checkInGapSecs", "Back check-ins at most every", "The least time between two “welcome back” check-ins.", 300, 0, 14400, 30),
  talk.secs("talk.jobRecentSecs", "New failed job within", "A failed or waiting job he sees for the first time is announced only if it changed this recently.", 120, 10, 3600, 10),
  talk.lines("talk.line.fileFailed", "Couldn't file it line", "What he says when a dropped file can't go to the Library. {error} is the reason.", ["I couldn't file it: {error}"]),
];
