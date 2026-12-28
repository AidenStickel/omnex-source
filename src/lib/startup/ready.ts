// Ready on open + Close at run time (main window, lazy: camera/boot.ts loads it a few seconds after Omnex opens).
// Rust starts the programs (src-tauri/src/ready); this file switches on the page's parts (Argus out as the
// companion, voice control on the wake word, camera tracking unless the camera is forced off), shows the "Systems
// coming online" checklist beside Argus while the rows come in, and has Argus say "All systems ready, sir." at the
// end. A failure is one short line and never blocks anything. It also answers Rust's "what's busy?" when Omnex is
// asked to close (builds, a playing song) and turns the camera off the moment Omnex quits.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../api";
import { VOICE_PREFS_CHANGED } from "../voice/engines";
import { TELL_EVENT } from "../companion/events";
import {
  addressOf, allDone, busyReply, cameraRow, CLOSE_CHECK_EVENT, CLOSING_EVENT, decodeFront, finalLine, frontWrites, lines, panelLines,
  READY_EVENT, type Front, type Line, type Row, type Status,
} from "./plan";

/** How long the checklist waits for the slowest start before it reports what's still starting (ms). */
const GIVE_UP_MS = 240_000;
/** Rust's plan begins 1.5 s after launch; rows that haven't appeared by now mean it isn't running here. */
const NO_ROWS_MS = 20_000;

let booted = false;

export async function bootReady(): Promise<void> {
  if (booted) return;
  booted = true;
  installClose();
  const raw: Record<string, string> = await api.settingsAll().catch(() => ({}));
  const f = decodeFront(raw);
  if (!f.on) return;
  let error = "";
  await applyFront(f, raw).catch((e) => void (error = String(e).slice(0, 60)));
  const forced = await import("../camera/stream").then((m) => m.forcedOff()).catch(() => false);
  if (f.checklist) await checklist(cameraRow(f, forced, error), raw);
}

/** Argus out, voice control listening, camera tracking. */
async function applyFront(f: Front, raw: Record<string, string>) {
  const writes = frontWrites(f, raw);
  for (const [k, v] of writes) await api.settingsSet(k, v);
  if (f.argus) {
    const [{ COMPANION_SETTINGS_EVENT }, kit] = await Promise.all([import("../companion/settings"), import("../companion/cmdKit")]);
    await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
    await kit.openCompanion(await kit.loadCompanion());
  }
  if (writes.some(([k]) => k.startsWith("device.voice."))) window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  if (f.camera) {
    const [stream, power, { CAMERA_SETTINGS_EVENT }] = await Promise.all([import("../camera/stream"), import("../camera/powerPlan"), import("../camera/settings")]);
    if (stream.forcedOff()) return;
    for (const [k, v] of power.cameraOnWrites(await stream.loadCameraSettings())) await api.settingsSet(k, v);
    await emit(CAMERA_SETTINGS_EVENT, {}).catch(() => {});
  }
}

/** The boot checklist panel, updated as Rust's rows change, then the spoken line. */
async function checklist(cam: Row, raw: Record<string, string>) {
  const { showPanel } = await import("../argus/talk/panels");
  const t0 = Date.now();
  let status: Status = await invoke<Status>("ready_status").catch(() => ({ running: false, rows: [] }));
  let finished = false;
  let un: (() => void) | null = null;
  let poll = 0;
  const draw = () => {
    if (finished) return;
    const late = Date.now() - t0 > GIVE_UP_MS;
    let ls = lines([...status.rows, cam]);
    const done = (allDone(ls) && !status.running && (status.rows.length > 0 || Date.now() - t0 > NO_ROWS_MS)) || late;
    if (late) ls = ls.map((l): Line => (l.state === "pending" ? { ...l, state: "fail", why: "Still starting." } : l));
    showPanel({ id: "boot", title: done ? (ls.every((l) => l.state === "ok") ? "All systems ready" : "Systems ready") : "Systems coming online", lines: panelLines(ls), ttlMs: done ? 15000 : 0 });
    if (!done) return;
    finished = true;
    un?.();
    window.clearInterval(poll);
    void finish(ls, raw);
  };
  un = await listen<Status>(READY_EVENT, (e) => {
    status = e.payload;
    draw();
  });
  poll = window.setInterval(() => void invoke<Status>("ready_status").then((s) => ((status = s), draw())).catch(() => draw()), 5000);
  draw();
}

async function finish(ls: Line[], raw: Record<string, string>) {
  const now: Record<string, string> = await api.settingsAll().catch(() => raw);
  const text = finalLine(ls, addressOf(now["argus.address"], now["argus.callName"] || now["companion.userName"] || ""));
  await emit(TELL_EVENT, { op: "say", arg: text }).catch(() => {});
  if (now["companion.on"] === "1" && now["companion.character"] === "hologram") void import("../argus/talk/talkAnswer").then((m) => m.speakText(text)).catch(() => {});
}

/** Rust asks what's busy before it closes; the camera goes off the moment Omnex quits. */
function installClose() {
  void listen(CLOSE_CHECK_EVENT, async () => {
    const [imp, sb, song] = await Promise.all([
      invoke<{ running?: boolean }>("improve_status").catch(() => ({ running: false })),
      invoke<{ running?: boolean }>("selfbuild_status").catch(() => ({ running: false })),
      import("../argus/talk/song").then((m) => m.songPlaying()).catch(() => false),
    ]);
    await invoke("ready_close_reply", { busy: busyReply(!!imp.running, !!sb.running, song) }).catch(() => {});
  });
  void listen<{ camera?: boolean }>(CLOSING_EVENT, (e) => {
    if (e.payload?.camera) void import("../camera/stream").then((m) => m.stopAll()).catch(() => {});
  });
}
