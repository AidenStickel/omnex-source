// The companion's What's New tour (main window): narrates each item of the newest release (or the one asked
// for), opens its page, spotlights the feature with the guided tour's look (tour.ts targets) and has the
// companion fly over and point at it; waits for next / back / skip / later / tell me more (by voice or the
// small card's buttons). Also the start-up offer after an update (newsOffer.ts) and "what's new?" any time.
import { invoke } from "@tauri-apps/api/core";
import { NAVIGATE } from "../api";
import { CHANGELOG } from "../changelog";
import { WHATS_NEW_TOUR } from "../tour";
import { COMPANION_TOUR } from "./tourSteps";
import type { RunResult } from "../voice/registry";
import { bubble, loadCompanion, refreshFollow, tell, voiceCtl } from "./cmdKit";
import { live } from "./live";
import { moveTour, releaseFor, tourItems, type TourItem, type TourMove } from "./whatsNew";
import "../../companion/tour.css";

let items: TourItem[] = [];
let at = 0;
let version = "";
/** Where "later" stopped (version → item), so "what's new" picks up there. */
const resume = new Map<string, number>();
let box: HTMLDivElement | null = null;

const say = async (text: string) => {
  bubble(text);
  live.lastSaid = text;
  await (await voiceCtl()).speak(text).catch(() => {});
};

/** "What's new?", "what was new in 5.11?", the offer's yes / no, and the tour moves. */
export async function tourCommand(op: string, arg: string): Promise<RunResult> {
  if (op === "offerno") {
    live.offerUntil = 0;
    live.newsPending = true;
    await refreshFollow();
    return { say: "Okay! Say “what's new” any time." };
  }
  if (op === "offeryes") {
    live.offerUntil = 0;
    live.newsPending = false;
    return { say: await start(CHANGELOG[0].version) };
  }
  if (op === "whatsnew") {
    const note = arg ? releaseFor(arg, CHANGELOG) : CHANGELOG[0];
    if (!note) return { say: `I don't know a version ${arg}. The oldest I know is ${CHANGELOG[CHANGELOG.length - 1].version}.` };
    live.newsPending = false;
    return { say: await start(note.version) };
  }
  if (!live.tour) return { say: "No tour is running. Say “what's new”." };
  return { say: await move(arg as TourMove) };
}

/** Starts (or resumes) the tour for a version; returns the first line to say. */
export async function start(ver: string): Promise<string> {
  const note = CHANGELOG.find((r) => r.version === ver) ?? CHANGELOG[0];
  items = tourItems(note, [...COMPANION_TOUR, ...WHATS_NEW_TOUR]);
  version = note.version;
  at = Math.min(resume.get(version) ?? 0, items.length - 1);
  live.tour = true;
  await refreshFollow();
  tell("wave");
  void show(at);
  const first = items[at].say;
  bubble(first);
  live.lastSaid = first;
  return at > 0 ? `Picking up where we left off. ${first}` : first;
}

async function move(m: TourMove): Promise<string> {
  const r = moveTour(at, items, m);
  if (r.done) {
    if (m === "later") resume.set(version, at);
    else resume.delete(version);
    await end();
    return r.say;
  }
  at = r.i;
  if (r.point) void show(at);
  bubble(r.say);
  live.lastSaid = r.say;
  return r.say;
}

async function end() {
  live.tour = false;
  box?.remove();
  box = null;
  tell("pointoff");
  await refreshFollow();
}

/** Opens the item's page, spotlights its element and points the companion at it. */
async function show(i: number) {
  const it = items[i];
  card(i);
  const spot = box?.querySelector<HTMLDivElement>(".tour-spot");
  if (spot) spot.style.display = "none";
  if (!it?.page && !it?.target) return void tell("pointoff");
  if (it.page) {
    await invoke("app_show_main", { page: it.page }).catch(() => {});
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: it.page }));
  }
  let el: HTMLElement | null = null;
  for (let n = 0; n < 12 && !el; n++) {
    await new Promise((r) => window.setTimeout(r, 90));
    const e = it.target ? (document.querySelector(it.target) as HTMLElement | null) : null;
    if (e && e.offsetParent !== null) el = e;
  }
  if (i !== at || !live.tour) return;
  if (!el) return void tell("pointoff");
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  const r = el.getBoundingClientRect();
  if (spot) Object.assign(spot.style, { display: "block", top: `${r.top - 6}px`, left: `${r.left - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    const pos = await w.innerPosition();
    const sf = await w.scaleFactor();
    tell("point", `${Math.round(pos.x + (r.left + r.width / 2) * sf)},${Math.round(pos.y + (r.top + r.height / 2) * sf)}`);
  } catch {
    tell("play", "pointing");
  }
}

/** The small card with the item and Back / Next / More / Later buttons (for the mouse). */
function card(i: number) {
  if (!box) {
    box = document.createElement("div");
    box.className = "cmp-tour";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Companion's what's new tour");
    box.innerHTML = `<div class="tour-spot" style="display:none"></div><div class="tour-card cmp-tour-card"><div class="muted small" data-n></div><p data-t></p><div class="row"><button class="btn btn-ghost btn-sm" data-m="later">Later</button><span class="grow"></span><button class="btn btn-sm" data-m="back">Back</button><button class="btn btn-sm" data-m="more">Tell me more</button><button class="btn btn-primary btn-sm" data-m="next">Next</button></div></div>`;
    box.addEventListener("click", (e) => {
      const m = (e.target as HTMLElement).closest<HTMLElement>("[data-m]")?.dataset.m as TourMove | undefined;
      if (m) void move(m).then(say);
    });
    document.body.appendChild(box);
  }
  const n = box.querySelector<HTMLElement>("[data-n]");
  const t = box.querySelector<HTMLElement>("[data-t]");
  if (n) n.textContent = `What's new in ${version} · ${i + 1} of ${items.length}`;
  if (t) t.textContent = items[i]?.say ?? "";
}

/** The start-up offer after an update: wave, ask, and listen for yes / no without the wake word. */
export async function offer(auto: boolean) {
  tell("wave");
  if (auto) return void say(await start(CHANGELOG[0].version));
  live.offerUntil = Date.now() + 60000;
  const s = await loadCompanion();
  await refreshFollow(s);
  const q = s.userName ? `Hi ${s.userName}! Omnex just updated. Want me to show you what's new?` : "Omnex just updated. Want me to show you what's new?";
  await say(q);
  const ctl = await voiceCtl();
  if (ctl.ui.phase === "wake" || ctl.ui.phase === "asleep") void ctl.idle(true, "Yes or no?");
}
