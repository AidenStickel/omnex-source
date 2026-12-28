// Ready on open + Close (owner, 2026-12-27): the page side's pure model. The settings (this computer only, so
// `device.*`), the JARVIS-style boot checklist beside Argus ("Systems coming online": Voice, Brain, Camera, Sync,
// Lights, each ✓ or ✗ with a one-line reason) built from the Rust start plan's rows (src-tauri/src/ready), and the
// line Argus says at the end ("All systems ready, sir."). No imports: tests in tests/ui/startupReady.test.mjs.

/** One row of the Rust start plan (ready_status / omnex://ready). */
export type RowState = "off" | "waiting" | "starting" | "running" | "started" | "loaded" | "failed" | "missing";
export type Group = "voice" | "brain" | "camera" | "sync" | "lights";
export interface Row { key: string; group: Group; name: string; state: RowState; detail: string }
export interface Status { running: boolean; rows: Row[] }

export const READY_EVENT = "omnex://ready";
export const CLOSE_CHECK_EVENT = "omnex://close-check";
export const CLOSING_EVENT = "omnex://closing";

// ---------- settings ----------

export interface Switch { key: string; label: string; hint: string; def: boolean }
export interface CmdField { key: string; label: string; example: string }

const O = "device.startup.";
const C = "device.shutdown.";

/** When Omnex opens (owner's answers: everything on). */
export const OPEN_SWITCHES: Switch[] = [
  { key: `${O}on`, label: "Start everything when Omnex opens", hint: "The master switch for this list.", def: true },
  { key: `${O}speech`, label: "Speech to text", hint: "The speech server on port 8081.", def: true },
  { key: `${O}orpheus`, label: "Argus's voice", hint: "The voice lab's Orpheus model (8094) and its voice API (8095).", def: true },
  { key: `${O}ollama`, label: "Ollama", hint: "The home AI.", def: true },
  { key: `${O}preload`, label: "Load the quick and smart brains", hint: "Both of Argus's models, kept in memory while Omnex runs.", def: true },
  { key: `${O}argus`, label: "Argus out", hint: "The companion on, as Argus.", def: true },
  { key: `${O}listen`, label: "Voice control listening", hint: "Listens for the wake word.", def: true },
  { key: `${O}camera`, label: "Camera tracking", hint: "Movement, gestures and expressions (not when the camera is forced off).", def: true },
  { key: `${O}docker`, label: "Docker (sync server)", hint: "The private sync server runs in Docker.", def: true },
  { key: `${O}tailscale`, label: "Tailscale", hint: "Links this PC, the Mac and the phone.", def: true },
  { key: `${O}lights`, label: "SignalRGB in low graphics-memory mode", hint: "Lights drawn on the processor, so the graphics card stays free for AI.", def: true },
  { key: `${O}checklist`, label: "Boot checklist beside Argus", hint: "\u201cSystems coming online\u201d, then \u201cAll systems ready\u201d.", def: true },
];

/** When Omnex closes (owner's answers: brains, voice, sync, camera, test copy, jobs; SignalRGB keeps running). */
export const CLOSE_SWITCHES: Switch[] = [
  { key: `${C}on`, label: "Shut things down when Omnex closes", hint: "The master switch for this list.", def: true },
  { key: `${C}quitOnClose`, label: "The window's X quits Omnex", hint: "Fully quits instead of only closing the window.", def: true },
  { key: `${C}askBusy`, label: "Ask once when something is busy", hint: "A download, a build or a song: Close or Keep running.", def: true },
  { key: `${C}ollama`, label: "Unload every model and quit Ollama", hint: "Frees the graphics card for games.", def: true },
  { key: `${C}lmstudio`, label: "Unload LM Studio and stop its server", hint: "Only when LM Studio is open.", def: true },
  { key: `${C}voice`, label: "Stop the voice servers", hint: "Speech to text, Orpheus and Chatterbox.", def: true },
  { key: `${C}docker`, label: "Stop Docker (sync server)", hint: "Docker Desktop's own stop.", def: true },
  { key: `${C}tailscale`, label: "Take Tailscale down", hint: "Back up the next time Omnex opens.", def: true },
  { key: `${C}camera`, label: "Camera off at once", hint: "Before anything else shuts down.", def: true },
  { key: `${C}testCopy`, label: "Close the test copy too", hint: "Another Omnex (a test copy or a development build).", def: true },
  { key: `${C}jobs`, label: "Pause downloads until next open", hint: "Builds and scheduled tasks pick up again when Omnex opens.", def: true },
];

/** Start commands: empty = found automatically. Full paths; a script runs with its own program. */
export const COMMANDS: CmdField[] = [
  { key: `${O}speechCmd`, label: "Speech server", example: "C:\\Tools\\start-speech-server.cmd" },
  { key: `${O}orpheusModelCmd`, label: "Orpheus voice model (8094)", example: "C:\\Voicelab\\start-orpheus-clone-llama-gpu.cmd" },
  { key: `${O}orpheusApiCmd`, label: "Orpheus voice API (8095)", example: "C:\\Voicelab\\start-orpheus-clone-api.cmd" },
  { key: `${O}ollamaCmd`, label: "Ollama", example: "C:\\Ollama\\start-ollama-fast.cmd" },
  { key: `${O}lightsCmd`, label: "SignalRGB", example: "wscript.exe C:\\SignalRGB\\start-signalrgb-lowvram.vbs" },
];

export const switchOn = (raw: Record<string, string | undefined>, s: Switch): boolean => {
  const v = (raw[s.key] ?? "").trim();
  return v === "1" || v === "true" ? true : v === "0" || v === "false" ? false : s.def;
};

const sw = (key: string) => [...OPEN_SWITCHES, ...CLOSE_SWITCHES].find((s) => s.key === key)!;

/** The parts the page switches on itself (the rest start in Rust). */
export interface Front { on: boolean; argus: boolean; listen: boolean; camera: boolean; checklist: boolean; closeCamera: boolean }

export function decodeFront(raw: Record<string, string | undefined>): Front {
  const on = switchOn(raw, sw(`${O}on`));
  const get = (k: string) => on && switchOn(raw, sw(`${O}${k}`));
  return { on, argus: get("argus"), listen: get("listen"), camera: get("camera"), checklist: get("checklist"), closeCamera: switchOn(raw, sw(`${C}camera`)) };
}

/** Settings writes that switch on the page's parts: Argus as the companion, voice control on the wake word. */
export function frontWrites(f: Front, raw: Record<string, string | undefined>): [string, string][] {
  const w: [string, string][] = [];
  const want = (k: string, v: string) => raw[k] !== v && w.push([k, v]);
  if (f.argus) {
    want("companion.on", "1");
    want("companion.character", "hologram");
  }
  if (f.listen) {
    want("device.voice.enabled", "1");
    want("device.voice.start", "wake");
  }
  return w;
}

// ---------- the checklist ----------

export const GROUPS: { id: Group; label: string }[] = [
  { id: "voice", label: "Voice" },
  { id: "brain", label: "Brain" },
  { id: "camera", label: "Camera" },
  { id: "sync", label: "Sync" },
  { id: "lights", label: "Lights" },
];

export type GroupState = "off" | "pending" | "ok" | "fail";
export interface Line { group: Group; label: string; state: GroupState; why: string }

const PENDING: RowState[] = ["waiting", "starting"];
const BAD: RowState[] = ["failed", "missing"];

/** The camera row from the page: on (tracking), off (switch), forced off, or the reason it failed. */
export function cameraRow(f: Front, forced: boolean, error = ""): Row {
  const base = { key: "camera", group: "camera" as Group, name: "Argus + camera" };
  if (!f.on || (!f.argus && !f.listen && !f.camera)) return { ...base, state: "off", detail: "" };
  if (error) return { ...base, state: "failed", detail: error };
  if (f.camera && forced) return { ...base, state: "running", detail: "Camera forced off; Argus and voice are on." };
  return { ...base, state: "started", detail: "" };
}

/** One line per group: ✓ when everything in it runs, ✗ plus the first reason, … while starting. */
export function lines(rows: Row[]): Line[] {
  return GROUPS.flatMap(({ id, label }) => {
    const mine = rows.filter((r) => r.group === id);
    const on = mine.filter((r) => r.state !== "off");
    if (!on.length) return [];
    const bad = on.find((r) => BAD.includes(r.state));
    if (on.some((r) => PENDING.includes(r.state))) return [{ group: id, label, state: "pending" as GroupState, why: "" }];
    if (bad) return [{ group: id, label, state: "fail" as GroupState, why: short(`${bad.name}: ${bad.detail}`) }];
    return [{ group: id, label, state: "ok" as GroupState, why: "" }];
  });
}

const short = (s: string) => (s.length > 74 ? `${s.slice(0, 73)}…` : s);

export const MARK: Record<GroupState, string> = { off: "–", pending: "…", ok: "✓", fail: "✗" };

/** The panel's lines: "Voice ✓", "Lights ✗ SignalRGB: SignalRGB isn't installed." */
export const panelLines = (ls: Line[]): string[] => ls.map((l) => `${l.label} ${MARK[l.state]}${l.why ? ` ${l.why}` : ""}`);

export const allDone = (ls: Line[]) => ls.every((l) => l.state !== "pending");

/** ", sir" / ", Sam" / "" (the form-of-address setting, argus.address + call name). */
export function addressOf(address: string | undefined, name: string): string {
  const first = (name ?? "").trim().split(/\s+/)[0]?.slice(0, 30) ?? "";
  if ((address ?? "sir") === "sir") return ", sir";
  if (address === "name" && first) return `, ${first}`;
  return "";
}

/** What Argus says at the end: "All systems ready, sir." or "Systems ready, sir, except Voice and Lights." */
export function finalLine(ls: Line[], addr: string): string {
  const bad = ls.filter((l) => l.state !== "ok").map((l) => l.label);
  if (!bad.length) return `All systems ready${addr}.`;
  const list = bad.length === 1 ? bad[0] : `${bad.slice(0, -1).join(", ")} and ${bad[bad.length - 1]}`;
  return `Systems ready${addr}, except ${list}.`;
}

/** The page's part of "what's busy" when closing (Rust counts downloads itself). */
export function busyReply(improveRunning: boolean, selfbuildRunning: boolean, song: boolean): { downloads: number; builds: number; song: boolean } {
  return { downloads: 0, builds: (improveRunning ? 1 : 0) + (selfbuildRunning ? 1 : 0), song };
}
