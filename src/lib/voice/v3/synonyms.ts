// Voice meaning ladder, rung 2: a big built-in list of everyday wordings, each rewritten to a command the
// built-in rules already know ("unpause" → "play", "kill notepad" → "close notepad", "crank it up" →
// "volume up"). Plain data, works offline, and only used when the built-in rules missed (resolve.ts).
// Order matters: the first pattern that matches the whole phrase wins, so narrow ones come first
// ("kill the sound" is mute, "kill the timer" cancels timers, "kill notepad" closes Notepad).
// Risky words are never invented: nothing here turns into shut down, restart, delete or send.
// Tests: tests/ui/voiceLadder.test.mjs.
import { normalize } from "../text.ts";

type Rule = [RegExp, string];

const MEDIA = "(?:the |my |this |some )?(?:music|song|track|video|playback|audio|tunes?|media|podcast|movie|show|album|playlist|stream)";
const THING = "(?:it|the sound|the audio|the volume|the music|sound|audio|volume|music)";
const TIMER = "(?:the |my |that |this |all |all my |all the )?(?:timers?|alarms?|reminders?|countdowns?)";

/** Pattern (whole phrase, after normalize) → a phrase the built-in rules know. `$1`… are kept words. */
export const SYNONYMS: Rule[] = [
  // ----- media: play / resume -----
  [new RegExp(`^(?:un ?pause|unpause|unfreeze)(?: it| that)?(?: ${MEDIA})?(?: again| please)?$`), "play"],
  [new RegExp(`^(?:keep|continue|carry on|go on|resume|restart) (?:playing|going)(?: ${MEDIA})?$`), "play"],
  [new RegExp(`^(?:continue|resume|carry on with|go on with|keep|restart|start|put on|turn on|bring back)(?: playing)? ${MEDIA}(?: again)?$`), "play"],
  [/^(?:continue|carry on|go on|keep going|resume playing|keep it going)$/, "play"],
  [/^(?:hit|press|push|click) play$/, "play"],
  [new RegExp(`^(?:play|start) ${MEDIA} again$`), "play"],
  [/^(?:play|start) (?:it )?again$/, "play"],
  // ----- media: pause / next / previous -----
  [new RegExp(`^(?:hold|freeze|halt|pause|stop|wait)(?: on)? ${MEDIA}(?: for a (?:sec|second|moment|bit))?$`), "pause the music"],
  [/^(?:hit|press|push|click) pause$/, "pause the music"],
  [/^(?:hold on|hold it|wait a (?:sec|second|moment)|freeze)$/, "pause the music"],
  [/^(?:skip|next)(?: this| the| that)? (?:one|song|track|tune|video|it)(?: please)?$|^change (?:the |this )?(?:song|track|tune)$/, "next song"],
  [/^(?:skip ahead|skip forward|play the next (?:one|song|track)|go to the next (?:one|song|track)|another (?:song|track)|different song)$/, "next song"],
  [/^(?:go back|back up|rewind)(?: a| one| to the last| to the previous)? (?:song|track|tune|one)$/, "previous song"],
  [/^(?:last|prior|previous|the last|the previous) (?:song|track|tune|one)(?: again)?$/, "previous song"],
  [/^play the (?:last|previous) (?:song|track|one)(?: again)?$/, "previous song"],
  // "kill the music" stops the music (pauses it), not the whole sound.
  [/^(?:kill|stop|cut|end|turn off) (?:the |this |that )?(?:music|song|tunes?|track|video)$/, "pause the music"],
  // ----- volume -----
  [new RegExp(`^(?:kill|silence|cut|shush|hush|quiet|turn off) ${THING}$`), "mute"],
  [/^(?:silence|hush|shush|go silent|no sound|sound off)$/, "mute"],
  [/^(?:sound|audio|volume) (?:back )?on$|^bring (?:back )?the (?:sound|audio|volume)(?: back)?$/, "unmute"],
  [/^crank (?:it|that|this|the volume|the sound|the music)(?: up)?$|^crank up (?:the )?(?:volume|sound|music)$/, "volume up"],
  [/^(?:pump|turn|bump|jack|bring|push) (?:it|that|the volume|the sound|the music|the audio) up$|^(?:pump|turn|bump|jack|bring|push) up (?:the )?(?:volume|sound|music|audio)$/, "volume up"],
  [/^(?:make|get) (?:it|that|the music|the sound) louder$|^(?:raise|increase|boost|up|more) (?:the )?(?:volume|sound|audio)$|^(?:a bit |a little )?louder please$|^i cant hear (?:it|that|anything)$/, "volume up"],
  [/^(?:turn|bring|take|knock|push) (?:it|that|the volume|the sound|the music|the audio) down$|^(?:turn|bring|take|knock|push) down (?:the )?(?:volume|sound|music|audio)$/, "volume down"],
  [/^(?:make|get) (?:it|that|the music|the sound) (?:quieter|softer|less loud)$|^(?:lower|decrease|reduce|less|drop) (?:the )?(?:volume|sound|audio)$|^(?:quieter|softer|too loud|its too loud)(?: please)?$/, "volume down"],
  // ----- timers (before "kill/end X" closes an app) -----
  [new RegExp(`^(?:stop|end|kill|clear|cancel|drop|delete|remove|turn off|shut off|silence|dismiss) ${TIMER}$`), "cancel my timers"],
  [/^(?:how much )?time (?:is )?(?:left|remaining)(?: on (?:the |my )?(?:timer|countdown))?$|^how long (?:is )?(?:left|remaining)(?: on (?:the |my )?(?:timer|countdown))?$/, "how much time is left"],
  [/^(?:start|make|create|put on|begin|run) a (.+?) (?:timer|countdown)$/, "set a timer for $1"],
  [/^(?:timer|countdown) (?:for )?(\d.+)$/, "set a timer for $1"],
  // ----- windows and apps -----
  [/^(?:kill|stop|end|halt|cancel|abort) (?:all|every|all the|all my|the) (?:agents?|tasks?|automations?|jobs|workflows?)(?: now)?$/, "emergency stop"],
  [/^(?:kill|quit|exit|end|terminate|get rid of|shut|close out|close down|x out of|x out) (?:it|that|this)$/, "close it"],
  // "shut the computer down" is never "close computer down": the computer itself is left to the power commands (which ask first).
  [/^(?:kill|quit|exit|end|terminate|get rid of|close out|close down|x out of|x out|shut) (?!down$|off$|up$)(?!(?:the |my |this )?(?:computer|pc|laptop|machine)\b)(.+)$/, "close $1"],
  [/^(?:hide|shrink|tuck away|put away|send away) (.+)$/, "minimize $1"],
  [/^(?:blow up|enlarge|expand|make bigger) (.+)$|^make (.+?) (?:bigger|full size|full screen|fill the screen|huge)$/, "maximize $1$2"],
  [/^(?:bring back|unhide|un minimize|unminimize|show me|show) (?!(?:me |the )?(?:desktop|my desktop)$)(.+?) again$|^(?:bring back|unhide|un minimize|unminimize) (.+)$/, "restore $1$2"],
  [/^(?:fire up|boot up|boot|start up|spin up|load up|bring up|pull up) (?!(?:the |my )?(?:volume|sound|music)$)(.+)$/, "open $1"],
  [/^(?:minimize|hide) (?:everything|all|all windows|all the windows|every window)$|^(?:clear the screen|go to the desktop|take me to the desktop)$/, "show desktop"],
  // ----- Omnex pages -----
  [/^(?:head|navigate|jump|hop|switch|flip|skip) (?:over |back )?to (?:the )?(.+?) (page|tab|screen)$/, "go to the $1 page"],
  [/^(?:head|navigate|jump|hop|flip) (?:over |back )?to (.+)$/, "go to $1"],
  [/^(?:show me|take me to|bring up|pull up) (?:the |my )?(.+?) (?:page|tab|screen)$/, "go to the $1 page"],
  // ----- theme -----
  [/^(?:lights? (?:off|out)|night mode|go dark|make it dark|dark theme|dim (?:the )?(?:screen|lights?)|switch to dark|turn (?:the )?lights? off)$/, "dark mode"],
  [/^(?:lights? on|day mode|go light|make it light|bright mode|light theme|switch to light|turn (?:the )?lights? on)$/, "light mode"],
  // ----- screenshots, chat, undo, repeat, help -----
  [/^(?:grab|snap|capture|get|save|make) (?:a |the )?(?:screenshot|screen shot|screen grab|screengrab|screen|picture of (?:the|my) screen|pic of (?:the|my) screen)$/, "take a screenshot"],
  [/^(?:start|open|begin|make) (?:a )?(?:new|fresh|blank) (?:chat|conversation|thread)$|^(?:fresh|blank) (?:chat|conversation)$|^new conversation$/, "new chat"],
  [/^(?:take that back|take it back|revert that|revert it|undo it|reverse that|reverse it|put it back)$/, "undo that"],
  [/^(?:again|one more time|do it again|same again|repeat that|repeat it|once more)$/, "do that again"],
  [/^(?:what can you do|what do you do|what can i say|list (?:the |your )?commands|show (?:me )?(?:the |your )?commands|commands|what are (?:the |your )?commands)$/, "help"],
  // ----- search and notes -----
  [/^(?:google|look up|search up|bing) (.+)$/, "search the web for $1"],
  [/^(?:jot down|write down|note down|make a note of|make a note|note that|note) (.+)$/, "take a note $1"],
];

/** A known-command wording for `text`, or null when no everyday wording fits. */
export function rewriteSynonyms(text: string): string | null {
  const n = normalize(text);
  if (!n) return null;
  for (const [re, to] of SYNONYMS) {
    const m = n.match(re);
    if (!m) continue;
    const out = to.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? "").replace(/\s+/g, " ").trim();
    if (out && out !== n) return out;
  }
  return null;
}
