// Argus gentle screen watching (owner's answer 8, 2026-12-27; spec 2026-12-27-jarvis-next.md): errors, crashes and
// finished tasks noticed from cheap local signals only (no picture, no vision model per frame):
//   title   the window in front's title ("(Not Responding)", error dialogs, "Export complete");
//   text    a terminal's visible text (UI Automation), only the lines that are new since last time;
//   build   a build tool ending (its exit code), from Rust;
//   crash   Windows' own crash and hang records.
// "That build just failed, sir. Want me to look?": only when the owner asks does the local vision model look at
// the screen. Each signal is said once (Seen) and screen lines are spaced out. Pure: tests in
// tests/ui/argusAware.test.mjs.
import type { Priority } from "../talk/gate.ts";

export type ScreenKind = "failed" | "error" | "crash" | "hang" | "finished";
export interface ScreenSignal {
  key: string;
  kind: ScreenKind;
  /** What it was about ("the build", "the tests", "Stalker 2"). */
  what: string;
  /** The line that gave it away (a compiler error, the window title). */
  line: string;
  source: "title" | "text" | "build" | "crash";
  /** The program it came from (file name without .exe). */
  exe: string;
  /** How long a build ran (s), when known. */
  secs?: number;
}

const BROWSERS = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc|iexplore|librewolf|zen)$/;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 60);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Game-Win64-Shipping.exe" → "Game"; "notepad" → "Notepad". */
export function appLabel(exe: string): string {
  const stem = exe.replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").replace(/-(win64|win32|wingdk)?-?shipping$/i, "").replace(/[-_](x64|win64|dx12|dx11)$/i, "");
  const known: Record<string, string> = { code: "Visual Studio Code", devenv: "Visual Studio", windowsterminal: "Windows Terminal", explorer: "File Explorer", msedge: "Edge", chrome: "Chrome", omnex: "Omnex" };
  return known[stem.toLowerCase()] ?? cap(stem);
}

// ---------------------------------------------------------------- titles

const ERROR_TITLE = /^(error|fatal error|application error|runtime error|unhandled exception|microsoft visual c\+\+ runtime library|.{1,40} crash reporter|crash reporter|bugsplat|.{1,40} has (stopped working|crashed))\b/i;
const DONE_TITLE = /\b(download|export|render(ing)?|install(ation)?|setup|upload|backup|scan|encod(e|ing)|conversion)\s+(is\s+)?(complete|completed|finished|done|successful)\b/i;

export function fromTitle(exe: string, title: string): ScreenSignal | null {
  const t = title.trim();
  if (!t) return null;
  const hung = t.match(/^(.*?)\s*\(Not Responding\)\s*$/i);
  if (hung) {
    const what = hung[1].split(" - ").pop()?.trim() || appLabel(exe);
    return { key: `title:hang:${exe}`, kind: "hang", what, line: t, source: "title", exe };
  }
  if (BROWSERS.test(exe)) return null; // web page titles say anything
  if (ERROR_TITLE.test(t)) return { key: `title:error:${exe}:${squash(t)}`, kind: "error", what: appLabel(exe), line: t, source: "title", exe };
  if (DONE_TITLE.test(t)) return { key: `title:done:${exe}:${squash(t)}`, kind: "finished", what: t.match(DONE_TITLE)![1].toLowerCase(), line: t, source: "title", exe };
  return null;
}

// ---------------------------------------------------------------- terminal text

/** The lines of `cur` that came after what `prev` already showed (all of them when nothing overlaps; none the
 *  first time a window is read, so old errors don't count as new). */
export function newLines(prev: string | undefined, cur: string): string[] {
  const lines = cur.split(/\r?\n/).map((l) => l.trimEnd());
  if (prev === undefined) return [];
  const old = prev.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  // The last few old lines as an anchor; find where they end in the new text.
  for (let n = Math.min(3, old.length); n >= 1; n--) {
    const anchor = old.slice(-n);
    for (let i = lines.length - n; i >= 0; i--) {
      if (anchor.every((a, j) => lines[i + j] === a)) return lines.slice(i + n).filter((l) => l.trim());
    }
  }
  return lines.filter((l) => l.trim());
}

const FAILED: [RegExp, string][] = [
  [/error(\[E\d{4}\])?: could not compile/, "the build"],
  [/^\s*error(\[E\d{4}\])?: /, "the build"],
  [/\berror TS\d{3,5}:/, "the TypeScript build"],
  [/^npm (ERR!|error) /, "npm"],
  [/\bBuild FAILED\.|\bBUILD FAILED\b|\bbuild failed\b/i, "the build"],
  [/test result: FAILED|\b[1-9]\d* (tests? )?(failed|failing)\b|^FAIL\s/, "the tests"],
  [/Traceback \(most recent call last\)/, "the Python script"],
  [/\bpanicked at\b/, "the program"],
  [/Segmentation fault|core dumped/, "the program"],
  [/^ERROR in /, "the webpack build"],
  [/(command|process|script) (failed|exited) with (exit )?code [1-9]/i, "the command"],
  [/^fatal: |\bfatal error\b/i, "the command"],
];
const FINISHED: [RegExp, string][] = [
  [/Finished `?[\w-]+`? profile/, "the build"],
  [/\bBuild succeeded\.|\bBUILD SUCCESSFUL\b/, "the build"],
  [/✓ built in |\bbuilt in \d+(\.\d+)?m?s\b/, "the build"],
  [/test result: ok\./, "the tests"],
  [/\b\d+ passing\b|\ball tests passed\b/i, "the tests"],
  [/\bCompiled successfully\b/, "the build"],
  [/^Done in \d+(\.\d+)?s/, "the script"],
];

/** The most serious thing in the new lines: a failure beats a finish (a run can print both). */
export function fromText(exe: string, lines: string[]): ScreenSignal | null {
  for (const [re, what] of FAILED) {
    const line = lines.find((l) => re.test(l));
    if (line) return { key: `text:failed:${squash(line)}`, kind: "failed", what, line: line.trim().slice(0, 160), source: "text", exe };
  }
  for (const [re, what] of FINISHED) {
    const line = lines.find((l) => re.test(l));
    if (line) return { key: `text:done:${squash(line)}`, kind: "finished", what, line: line.trim().slice(0, 160), source: "text", exe };
  }
  return null;
}

// ---------------------------------------------------------------- build tools and crashes (from Rust)

export interface BuildEnd { tool: string; code: number; secs: number; cmd: string }

/** A finished build tool: failed (any exit code but 0), or finished when it ran at least half a minute. */
export function fromBuild(b: BuildEnd, now: number): ScreenSignal | null {
  const what = /\btest\b/.test(b.cmd) ? "the tests" : "the build";
  if (b.code !== 0) return { key: `build:failed:${b.tool}:${Math.floor(now / 60_000)}`, kind: "failed", what, line: `${b.cmd || b.tool} exited with code ${b.code}`, source: "build", exe: b.tool, secs: b.secs };
  if (b.secs < 30) return null;
  return { key: `build:done:${b.tool}:${Math.floor(now / 60_000)}`, kind: "finished", what, line: b.cmd || b.tool, source: "build", exe: b.tool, secs: b.secs };
}

export function fromCrash(c: { app: string; event: string }, now: number): ScreenSignal {
  const kind = c.event === "hang" ? "hang" : "crash";
  return { key: `crash:${kind}:${c.app.toLowerCase()}:${Math.floor(now / 600_000)}`, kind, what: appLabel(c.app), line: `${c.app} ${kind === "hang" ? "stopped responding" : "crashed"}`, source: "crash", exe: c.app.replace(/\.exe$/i, "").toLowerCase() };
}

// ---------------------------------------------------------------- what Argus says

export function screenLine(s: ScreenSignal, to: string): string {
  const w = s.what;
  switch (s.kind) {
    case "failed":
      return w === "the build" ? `That build just failed${to}. Want me to look?` : w === "the tests" ? `The tests just failed${to}. Want me to look?` : `${cap(w)} just failed${to}. Want me to look?`;
    case "error":
      return `${w} is showing an error${to}. Want me to look?`;
    case "crash":
      return `${w} just crashed${to}. Want me to look into it?`;
    case "hang":
      return `${w} isn't responding${to}. Want me to look?`;
    case "finished":
      return `${cap(w)} finished${to}.`;
  }
}

/** Problems matter; a finish is small news unless it was a long build (two minutes or more). */
export const screenPriority = (s: ScreenSignal): Priority => (s.kind === "finished" ? ((s.secs ?? 0) >= 120 ? "normal" : "low") : "normal");

/** Screen lines at least this far apart (ms), crashes excepted; the same signal never twice in this long. */
export const SCREEN_GAP_MS = 2 * 60_000;
export const SAME_SIGNAL_MS = 30 * 60_000;

/** Whether a screen signal may show now (`lastAt`: when the last screen line showed). */
export const screenRoom = (s: ScreenSignal, lastAt: number, now: number) => s.kind === "crash" || now - lastAt >= SCREEN_GAP_MS;

/** The question for the local vision model when the owner says "what's wrong?" / "take a look". */
export const lookQuestion = (s: ScreenSignal) =>
  `Something just went wrong on this screen (${s.line}). Say in two or three short sentences what the error is and the most likely fix. Plain American English.`;
