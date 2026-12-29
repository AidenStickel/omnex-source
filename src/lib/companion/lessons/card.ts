// The lesson card and ring (main window), shared by guided lessons (run.ts) and wiki lessons (wiki.ts): the card
// bottom-right with the step, what it waits for and Back / Repeat / Next / Stop for the mouse; the ring around the
// element to use. Lesson lines are said out loud (unless "How much it talks" is Silent) and shown in his bubble
// (with "Show lesson captions" on).
import { bubble, voiceCtl } from "../cmdKit";
import { live } from "../live";
import { answersAloud } from "../talk";
import { frame } from "../spot";
import "../../../companion/tour.css";
import "../../../companion/lessons.css";

export type Btn = "back" | "repeat" | "next" | "stop";
const LABEL: Record<Btn, string> = { back: "Back", repeat: "Repeat", next: "Next", stop: "Stop" };

export interface CardView {
  head: string;
  text: string;
  wait?: string;
  choices?: string[];
  buttons: Btn[];
}

export interface LessonCard {
  set(v: CardView): void;
  ringAt(el: HTMLElement | null): void;
  remove(): void;
}

let current: LessonCard | null = null;

export function lessonCard(label: string, onBtn: (b: Btn) => void): LessonCard {
  current?.remove();
  const box = document.createElement("div");
  box.className = "lsn";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", label);
  box.innerHTML = `<div class="lsn-ring" style="display:none"></div><div class="tour-card cmp-tour-card"><div class="muted small" data-h></div><p data-t></p><ol class="lsn-choices" data-c hidden></ol><div class="lsn-wait" data-w></div><div class="row" data-b></div></div>`;
  box.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-m]")?.dataset.m as Btn | undefined;
    if (b) onBtn(b);
  });
  document.body.appendChild(box);
  const ring = box.querySelector<HTMLDivElement>(".lsn-ring") as HTMLDivElement;
  let ringed: HTMLElement | null = null;
  // Keep the ring on its element while the page scrolls or resizes.
  const follow = window.setInterval(() => ringed && ringed.isConnected && frame(ring, ringed), 500);
  const card: LessonCard = {
    set(v) {
      const q = (s: string) => box.querySelector<HTMLElement>(s) as HTMLElement;
      q("[data-h]").textContent = v.head;
      q("[data-t]").textContent = v.text;
      q("[data-w]").textContent = v.wait ?? "";
      const c = q("[data-c]");
      c.hidden = !v.choices?.length;
      c.replaceChildren(...(v.choices ?? []).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
      q("[data-b]").replaceChildren(
        ...v.buttons.flatMap((b, i) => {
          const el = Object.assign(document.createElement("button"), { textContent: LABEL[b], className: `btn btn-sm${b === "next" ? " btn-primary" : b === "stop" ? " btn-ghost" : ""}` });
          el.dataset.m = b;
          return b === "stop" && i === 0 ? [el, Object.assign(document.createElement("span"), { className: "grow" })] : [el];
        }),
      );
    },
    ringAt(el) {
      ringed = el;
      if (el) frame(ring, el);
      else ring.style.display = "none";
    },
    remove() {
      window.clearInterval(follow);
      box.remove();
      if (current === card) current = null;
    },
  };
  current = card;
  return card;
}

/** Says a lesson line: his bubble (with lesson captions on) and out loud (unless Silent). */
export async function lessonSay(text: string, captions: boolean) {
  if (captions) bubble(text);
  live.lastSaid = text;
  void import("../../argus/talk/panels").then((m) => m.lessonPanel(text)).catch(() => {}); // Argus: the step as a HUD panel
  // The main voice (made ahead by lessonPrepare, so it plays whole at a normal pace).
  if (answersAloud()) await (await voiceCtl()).speak(text, false, undefined, true).catch(() => {});
}

/** Makes a lesson's lines ahead so each plays whole at a normal pace (see prepare.ts). Resolves when the first
 *  `need` lines are ready, or after `maxMs`; the rest keep being made in order in the background. */
export async function lessonPrepare(lines: string[], need: number, maxMs: number): Promise<void> {
  if (!answersAloud() || !lines.length) return;
  const ctl = await voiceCtl();
  const ready = lines.map((l) => ctl.prepareSpeech(l, true).catch(() => false));
  await Promise.race([Promise.all(ready.slice(0, need)), new Promise((r) => window.setTimeout(r, maxMs))]);
}

/** Forgets the lines made ahead (the lesson ended). */
export async function lessonUnprepare(): Promise<void> {
  (await voiceCtl()).clearPrepared();
}

/** Keeps listening for an answer without the wake word (after a question or a step). */
export async function listenOn(status = "Listening…") {
  const ctl = await voiceCtl();
  if (ctl.ui.phase === "wake" || ctl.ui.phase === "asleep") void ctl.idle(true, status);
}
