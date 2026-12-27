// Guided lessons, the runner (main window): opens the step's page (and Camera tab), rings the element, sends CRT Bot
// over to point at it, says the step out loud and in his bubble, and waits for what the step asks: your click, the
// element showing, a setting changing, the camera seeing your gesture or stretch, a game starting, or "next". A
// hint comes once if you seem stuck; Back / Repeat / Next / Stop work by voice ("next", "repeat", "stop the
// lesson") and on the card. Camera steps turn the camera on for the step when "camera checks steps" is on.
import { api } from "../../api";
import { loadCompanion, refreshFollow, tell } from "../cmdKit";
import { live } from "../live";
import { memNote, onMem } from "../memBus";
import { findEl, openPage, pointAt, waitEl } from "../spot";
import { lessonCard, lessonPrepare, lessonSay, lessonUnprepare, listenOn, type Btn, type LessonCard } from "./card";
import { START_WAIT_MS } from "./prepare";
import { backG, findGuided, needsHint, signalG, startG, validateGuided, waitOf, type GState, type Guided, type Sig, type Wait } from "./guided";
import { readProgress, writeProgress } from "./progress";
import DATA from "./guided.json";

/** The shipped lessons (checked once; a broken one is left out rather than breaking the list). */
export const GUIDED: Guided[] = (DATA as Guided[]).filter((g) => validateGuided([g]).length === 0);

let st: GState | null = null;
let card: LessonCard | null = null;
let captions = true;
let camCheck = true;
let hinted = false;
let cleanups: (() => void)[] = [];
let tickT = 0;
let token = 0;

const WAIT_TEXT: Record<Wait["kind"], string> = {
  next: "Say “next” or press Next.",
  click: "Click the ringed button (or say “next”).",
  see: "Waiting for it to show (or say “next”).",
  setting: "Change the ringed setting (or say “next”).",
  cam: "The camera is watching for it (or say “next”).",
  signal: "Waiting for you (or say “next”).",
  time: "One moment…",
};

const sig = (s: Sig) => {
  if (!st) return;
  const r = signalG(st, s, Date.now());
  if (!r.moved) return;
  st = r.st;
  void show();
};

function clearWaits() {
  cleanups.forEach((f) => f());
  cleanups = [];
}

/** Starts a guided lesson by id or by words ("calibrate the camera"). Returns the first line, or why it can't. */
const endLine = (title: string) => `That's the end of “${title}”. Nice work!`;

export async function startGuided(idOrWords: string): Promise<string> {
  const g = GUIDED.find((x) => x.id === idOrWords) ?? findGuided(GUIDED, idOrWords);
  if (!g) return `I don't have a lesson for that yet. I can show you: ${GUIDED.map((x) => x.title.toLowerCase()).join(", ")}.`;
  // Setting up (voice made ahead) runs on its own so the voice command answers at once (voice control's watchdog).
  void guidedRun(g).catch(() => {});
  return "";
}

async function guidedRun(g: (typeof GUIDED)[number]): Promise<void> {
  await stopGuided(true);
  const { stopWiki } = await import("./wiki");
  await stopWiki(true);
  const s = await loadCompanion();
  captions = s.bubbleCaptions;
  camCheck = s.lessonCam;
  st = startG(g, Date.now());
  live.lesson = "guided";
  await refreshFollow(s);
  card = lessonCard(`Lesson: ${g.title}`, (b) => void button(b));
  // Each step's line is made ahead so he speaks it whole at a normal pace; start once the first is ready.
  card.set({ head: `Lesson: ${g.title}`, text: "Getting my voice ready…", buttons: ["stop"] });
  const my = token;
  await lessonPrepare([...g.steps.map((x) => x.say), endLine(g.title)], 1, START_WAIT_MS);
  if (my !== token || !st) return;
  tickT = window.setInterval(onTick, 500);
  tell("wave");
  void show();
}

async function button(b: Btn) {
  if (b === "stop") return void stopGuided();
  if (b === "next") return sig({ kind: "next" });
  if (b === "back") return guidedMove("back");
  return guidedMove("repeat");
}

/** Back / repeat from voice or the card. */
export async function guidedMove(m: "back" | "repeat" | "next"): Promise<void> {
  if (!st) return;
  if (m === "next") return sig({ kind: "next" });
  if (m === "back") st = backG(st, Date.now());
  else st = { ...st, stepAt: Date.now() };
  await show();
}

export const guidedOn = () => !!st;

async function show() {
  const my = ++token;
  clearWaits();
  hinted = false;
  if (!st || !card) return;
  if (st.done) return finish();
  const g = st.lesson;
  const step = g.steps[st.at];
  const w = waitOf(step);
  card.set({ head: `${g.title} · step ${st.at + 1} of ${g.steps.length}`, text: step.say, wait: WAIT_TEXT[w.kind], buttons: ["stop", "back", "repeat", "next"] });
  card.ringAt(null);
  await openPage(step.page, step.tab);
  const el = step.target ? await waitEl(step.target, step.text, () => my === token, 15) : null;
  if (my !== token) return;
  card.ringAt(el);
  if (el) void pointAt(el);
  else tell("pointoff");
  await armWait(w, step.target, step.text, my);
  void lessonSay(step.say, captions).then(() => {
    if (my === token) void listenOn("Say “next” when you're ready");
  });
}

async function armWait(w: Wait, target: string | undefined, text: string | undefined, my: number) {
  if (w.kind === "click") {
    const on = (e: MouseEvent) => {
      const el = target ? findEl(target, text) : null;
      sig({ kind: "click", inTarget: !!el && el.contains(e.target as Node) });
    };
    document.addEventListener("click", on, true);
    cleanups.push(() => document.removeEventListener("click", on, true));
  } else if (w.kind === "see") {
    const t = window.setInterval(() => findEl(w.target, w.text) && sig({ kind: "see" }), 400);
    cleanups.push(() => window.clearInterval(t));
  } else if (w.kind === "setting") {
    const before = (await api.settingsAll().catch(() => ({}) as Record<string, string>))[w.key] ?? "";
    if (my !== token || !st) return;
    st = { ...st, before };
    const t = window.setInterval(() => void api.settingsAll().then((r) => sig({ kind: "setting", key: w.key, value: r[w.key] ?? "" })).catch(() => {}), 1000);
    cleanups.push(() => window.clearInterval(t));
  } else if (w.kind === "signal") {
    cleanups.push(onMem((e) => sig({ kind: "signal", name: e.kind })));
  } else if (w.kind === "cam") {
    const { camId, onCam } = await import("../../camera/camEvents");
    cleanups.push(onCam((e) => sig({ kind: "cam", id: camId(e) })));
    if (camCheck) {
      const [loop, stream] = await Promise.all([import("../../camera/loop"), import("../../camera/stream")]);
      if (stream.forcedOff()) {
        if (card && st) card.set({ head: `${st.lesson.title} · step ${st.at + 1} of ${st.lesson.steps.length}`, text: st.lesson.steps[st.at].say, wait: "The camera is off, so say “next” when you've done it.", buttons: ["stop", "back", "repeat", "next"] });
      } else {
        await loop.want("lesson", true, { presence: true, hands: w.ids.some((i) => /^(gesture|sign|count):/.test(i)), pose: w.ids.some((i) => i.startsWith("pose:")) });
        cleanups.push(() => void loop.want("lesson", false));
      }
    }
  }
}

function onTick() {
  if (!st) return;
  const now = Date.now();
  sig({ kind: "tick" });
  if (st && needsHint(st, now, hinted)) {
    hinted = true;
    const h = st.lesson.steps[st.at].hint ?? "";
    if (h) void lessonSay(h, captions).then(() => listenOn());
  }
}

async function finish() {
  const g = st?.lesson;
  if (!g) return;
  const p = readProgress();
  writeProgress({ ...p, guided: { ...p.guided, [g.id]: Date.now() } });
  memNote({ kind: "lesson", topic: g.id, title: g.title, guided: true, at: Date.now() });
  await stopGuided(true);
  tell("play", "happy");
  await lessonSay(endLine(g.title), captions);
}

/** Ends the lesson (Stop, "stop the lesson", another lesson). */
export async function stopGuided(quiet = false): Promise<void> {
  if (!st) return;
  st = null;
  token++;
  clearWaits();
  window.clearInterval(tickT);
  card?.remove();
  card = null;
  void lessonUnprepare().catch(() => {});
  tell("pointoff");
  if (live.lesson === "guided") live.lesson = "";
  await refreshFollow().catch(() => {});
  if (!quiet) await lessonSay("Okay, lesson stopped. Say “show me how to…” any time.", captions);
}
