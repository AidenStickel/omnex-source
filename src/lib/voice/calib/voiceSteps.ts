// Voice & command calibration: the seven sections and their steps (spec "Voice & command calibration
// sections"). Levels: 1 = Quick (about 5 minutes, every section), 2 = Normal, 3 = Thorough. CRT Bot says each
// instruction (`say`) and shows it (`anim`); the step body (components/calibrate/voice) reads `kind` and `data`.
// Pure. Tests: tests/ui/voiceCalibrate.test.mjs.
import type { CalSection, CalStep } from "../../calibrate/types.ts";

export const VOICE_SECTIONS: CalSection[] = [
  { id: "mic", title: "Mic check", icon: "🎙", blurb: "The room's noise, your voice level, the best microphone and the mic boost." },
  { id: "wake", title: "Wake word", icon: "👋", blurb: "Your wake word at different distances and volumes (and the companion's names), so it wakes for you and not for videos." },
  { id: "speech", title: "Speech accuracy", icon: "📝", blurb: "Read short sentences with your app and project names; Omnex learns the words it should expect and how you say them." },
  { id: "commands", title: "Commands in your words", icon: "💬", blurb: "Ask for common things however you like; it learns your phrasings and fixes “Did you mean” mistakes on the spot." },
  { id: "companion", title: "Companion, games and camera", icon: "🤖", blurb: "CRT Bot commands, game starts and camera commands in your words." },
  { id: "reply", title: "Voice reply", icon: "🔊", blurb: "How fast Omnex talks back, how much CRT Bot talks, and the voice." },
  { id: "test", title: "Quick test", icon: "🏁", blurb: "A 1-minute scorecard (command accuracy and speed) compared with before." },
];

export interface VoiceCalCtx {
  wakePhrase: string;
  /** The companion's names ("CRT Bot", its custom name): each is also a wake word ("Hey CRT Bot"). */
  companionNames: string[];
  /** The owner's app and project names (most used first). */
  names: string[];
}

/** Common commands to say in your own words: [goal phrase, what the card shows, level]. All resolve to a built-in. */
export const COMMAND_GOALS: [string, string, number][] = [
  ["open settings", "Open Settings", 1], ["volume up", "Turn the volume up", 1], ["pause the music", "Pause the music", 1],
  ["what time is it", "Ask the time", 1], ["take a screenshot", "Take a screenshot", 1], ["open ai chat", "Open AI Chat", 1],
  ["next song", "Skip to the next song", 2], ["switch to dark mode", "Switch to dark mode", 2], ["show desktop", "Show the desktop", 2],
  ["set a timer for 5 minutes", "Start a 5-minute timer", 2], ["open my downloads", "Open your Downloads folder", 3], ["mute", "Mute the sound", 3],
  ["read the last answer", "Have the last answer read out", 3], ["flip a coin", "Flip a coin", 3],
];

/** Companion, game and camera commands (they resolve once the companion's commands are installed). */
export const COMPANION_GOALS: [string, string, number][] = [
  ["come here", "Call CRT Bot over", 1], ["dance", "Ask CRT Bot to dance", 1], ["play rock paper scissors", "Start rock paper scissors", 1],
  ["show the lyrics", "Show the song's lyrics", 2], ["turn on the camera", "Turn the camera on", 2], ["go to sleep", "Send CRT Bot to sleep", 3],
  ["play simon says", "Start Simon says", 3], ["what do you see", "Ask what the camera sees", 3],
];

/** The 1-minute scorecard's commands (a slice of the 2-minute test's list). */
export const QUICK_TEST: [string, number][] = [
  ["open notepad", 1], ["volume up", 1], ["next song", 1], ["what time is it", 1], ["take a screenshot", 1], ["open settings", 1],
  ["set a timer for 5 minutes", 2], ["switch to dark mode", 2], ["flip a coin", 3], ["show desktop", 3], ["mute", 3], ["open youtube", 3],
];

const GENERIC_READ: [string, string[], number][] = [
  ["Open Omnex and check my messages.", ["Omnex"], 1],
  ["Play some lo-fi on Spotify.", ["lo-fi", "Spotify"], 2],
  ["Search GitHub for Godot projects.", ["GitHub", "Godot"], 3],
  ["Ask Claude and ChatGPT the same question.", ["Claude", "ChatGPT"], 3],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x";

function wakeSteps(phrase: string, names: string[]): CalStep[] {
  const q = `“${phrase}”`;
  const w = (id: string, title: string, level: number, anim = "waving", extra: Record<string, string> = {}): CalStep => ({ id: `wake.${id}`, section: "wake", kind: "wake", title, level, anim, seconds: 6, data: { phrase, wanted: true, ...extra } });
  const not = (id: string, line: string, level: number): CalStep => ({ id: `wake.${id}`, section: "wake", kind: "wake", title: `Say “${line}” (this should not wake me)`, say: `Now say ${line}. This one should not wake me.`, level, anim: "watch", seconds: 6, data: { phrase, wanted: false, line } });
  const out = [
    w("normal1", `Say ${q} in your normal voice`, 1),
    w("normal2", `Say ${q} again, a little faster`, 1),
    w("far", `Step back about 2 meters (6 feet) and say ${q}`, 1, "pointing"),
    not("not1", "Hey, how are you?", 1),
    w("quiet", `Say ${q} quietly`, 2),
    w("loud", `Say ${q} loudly, as if from across the room`, 2, "excited"),
    not("not2", "Okay, next one.", 2),
    w("away", `Turn your head away from the microphone and say ${q}`, 3, "pointing"),
    w("busy", `Play some music or a video, then say ${q}`, 3, "watch"),
    not("not3", "I'm next in line.", 3),
  ];
  names.slice(0, 3).forEach((n, i) => out.push({ id: `wake.name-${slug(n)}`, section: "wake", kind: "wake", title: `Say “Hey ${n}”`, level: i === 0 ? 1 : 2, anim: "waving", seconds: 6, data: { phrase: `Hey ${n}`, wanted: true } }));
  return out;
}

function readSteps(names: string[]): CalStep[] {
  const out: CalStep[] = [];
  const own = names.filter((n) => n.trim().length >= 3).slice(0, 8);
  own.forEach((n, i) => {
    const text = i % 2 ? `Switch to ${n} for a minute.` : `Open ${n}, please.`;
    out.push({ id: `speech.name-${slug(n)}`, section: "speech", kind: "read", title: `Read: “${text}”`, say: "Read this sentence out loud.", level: i < 2 ? 1 : i < 5 ? 2 : 3, anim: "pointing", seconds: 7, data: { text, words: [n] } });
  });
  GENERIC_READ.forEach(([text, words, level], i) => out.push({ id: `speech.line${i + 1}`, section: "speech", kind: "read", title: `Read: “${text}”`, say: "Read this one out loud.", level: own.length ? level : Math.min(level, i < 2 ? 1 : 2), anim: "pointing", seconds: 7, data: { text, words } }));
  return out;
}

const goalSteps = (section: string, goals: [string, string, number][]): CalStep[] =>
  goals.map(([goal, show, level]) => ({ id: `${section}.${slug(goal)}`, section, kind: "command", title: `${show}, in your own words`, say: `${show}. Say it however you like.`, hint: `For example: “${goal}”`, level, anim: section === "companion" ? "excited" : "happy", seconds: 8, data: { goal } }));

/** Every step of the voice tool for this computer (Quick/Normal/Thorough pick from them by level). */
export function voiceSteps(ctx: VoiceCalCtx): CalStep[] {
  return [
    { id: "mic.quiet", section: "mic", kind: "quiet", title: "Stay quiet for 5 seconds", say: "First, stay quiet for five seconds so I can hear the room.", level: 1, anim: "watch", seconds: 5, data: {} },
    { id: "mic.talk", section: "mic", kind: "talk", title: "Count from one to five in your normal voice", say: "Now count from one to five in your normal voice.", level: 1, anim: "happy", seconds: 6, data: {} },
    { id: "mic.pick", section: "mic", kind: "micpick", title: "Pick the microphone that hears you best", say: "If you have more than one microphone, pick the one that hears you best.", level: 2, anim: "pointing", seconds: 15, data: {} },
    ...wakeSteps(ctx.wakePhrase, ctx.companionNames),
    ...readSteps(ctx.names),
    ...goalSteps("commands", COMMAND_GOALS),
    ...goalSteps("companion", COMPANION_GOALS),
    { id: "reply.speed", section: "reply", kind: "speed", title: "Pick how fast I talk", say: "Listen and pick how fast I should talk.", level: 1, anim: "happy", seconds: 15, data: {} },
    { id: "reply.talk", section: "reply", kind: "talk-level", title: "Pick how much CRT Bot talks", say: "Pick how much I should talk.", level: 1, anim: "waving", seconds: 10, data: {} },
    { id: "reply.voice", section: "reply", kind: "voice", title: "Listen to your voice and change it if you like", say: "This is my voice now. You can pick another one in the voice library.", level: 2, anim: "happy", seconds: 15, data: {} },
    ...QUICK_TEST.map(([said, level], i): CalStep => ({ id: `test.${i + 1}`, section: "test", kind: "test", title: `Say: “${said}”`, say: i ? "" : "Last part: a quick test. Say each command as it shows.", level, anim: "watch", seconds: 5, data: { said } })),
  ];
}
