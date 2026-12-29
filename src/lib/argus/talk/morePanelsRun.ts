// The more HUD panels at run time (morePanels.ts builds them): gathers the data, shows a panel only while Argus is the
// companion, his HUD panels are on and that panel is on (Companion → Argus: talk), and gives the highlight to say.
// They pop up when asked ("show PC details"), with "what's new" and "wake up, daddy's home", with answers that have
// facts, and when something happens (a download finished, graphics memory over 90%, the song changed, a reminder
// came due). Lazy: loaded with Argus's cards (cardsRt.ts).
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../api";
import { DOWNLOAD_DONE_EVENT, type DlSnapshot } from "../../downloads";
import { answersPanel, cameraPanel, messagesHighlight, messagesPanel, MORE_TITLES, musicHighlight, musicPanel, omnexHighlight, omnexPanel, parseOff, PANELS_OFF_KEY, pcHighlight, pcPanel, remindersHighlight, remindersPanel, type MoreId, type MusicIn, type PcIn, type RemindersIn } from "./morePanels";
import type { Panel } from "./hud";
import { hidePanel, showPanel } from "./panels";
import { talk } from "./state";

const offNow = async () => parseOff((await api.settingsAll().catch(() => ({}) as Record<string, string>))[PANELS_OFF_KEY]);
const allowed = async (id: MoreId) => talk.argus && talk.s.panels && !(await offNow()).has(id);

async function reminders(): Promise<RemindersIn> {
  const { voiceController } = await import("../../../components/VoiceControl");
  const timers = voiceController().store.brain.timers ?? [];
  return { items: timers.map((t) => ({ label: t.text || t.label, endsAt: t.endsAt, reminder: !!t.text })), routine: [] };
}

async function pc(): Promise<PcIn | null> {
  const [{ guardianApi }, watch, { stats }] = await Promise.all([import("../guardian/api"), import("../guardian/watch"), import("../../stats")]);
  const last = watch.guardianHealth();
  const h = last && Date.now() - last.at < 60_000 ? last : await guardianApi.health().catch(() => last);
  if (!h) return null;
  const [sys, dl] = await Promise.all([stats.system().catch(() => null), invoke<DlSnapshot>("downloads_list").catch(() => null)]);
  const top = [...h.cpuProcs.slice(0, 2).map((p) => ({ name: p.name, what: `${Math.round(p.pct)}% CPU` })), ...h.gpuProcs.slice(0, 1).map((p) => ({ name: p.name, what: `${(p.mb / 1024).toFixed(1)} GB graphics` })), ...h.ramProcs.slice(0, 1).map((p) => ({ name: p.name, what: `${(p.mb / 1024).toFixed(1)} GB memory` }))];
  return { cpu: h.cpuLoad, cpuC: h.cpuC, ramUsedMb: h.ramUsedMb, ramTotalMb: h.ramTotalMb, gpu: h.gpu, top, uptimeSecs: sys?.uptimeSecs ?? null, netMbps: dl && dl.net > 0 ? dl.net / 1_048_576 : null };
}

async function music(): Promise<MusicIn | null> {
  const sp = await import("../../spotify/runtime");
  const t = sp.spLive.track;
  if (!t?.title) return null;
  const d = await sp.fetchDetails().catch(() => null);
  const same = d && d.title.trim().toLowerCase() === t.title.trim().toLowerCase();
  return { title: t.title, artist: t.artist, playing: t.playing, ...(same && d.art ? { art: d.art } : {}) };
}

async function camera(): Promise<Panel | null> {
  const s = await import("../../camera/stream");
  if (!s.cameraState().on) return null;
  const f = await import("../../camera/frame");
  const c = await f.snapPicture("argus-panel", 160).catch(() => null);
  s.release("argus-panel");
  return cameraPanel(c ? c.toDataURL("image/jpeg", 0.7) : null, true);
}

/** The panel for `id` and its highlight (null when there is nothing to show). */
async function build(id: MoreId, answer?: { q: string; a: string }): Promise<{ panel: Panel | null; say: string | null }> {
  switch (id) {
    case "reminders": {
      const r = await reminders();
      return { panel: remindersPanel(r, Date.now()), say: remindersHighlight(r, Date.now()) };
    }
    case "messages": {
      const m = await (await import("../../voice/v3/whatsNewRun")).messagesNow(Date.now() - 86_400_000);
      return { panel: messagesPanel(m), say: messagesHighlight(m) };
    }
    case "omnex": {
      const notes = await (await import("../../newsNotes")).loadNotes();
      return { panel: omnexPanel(notes), say: omnexHighlight(notes) };
    }
    case "pc": {
      const p = await pc();
      return { panel: p && pcPanel(p), say: p && pcHighlight(p) };
    }
    case "music": {
      const m = await music();
      return { panel: musicPanel(m), say: musicHighlight(m) };
    }
    case "camera":
      return { panel: await camera(), say: null };
    case "answers":
      return { panel: answer ? answersPanel(answer.q, answer.a) : null, say: null };
  }
}

/** Shows a panel (when it's allowed) and gives its highlight; `asked`: say why nothing showed. */
export async function showMore(id: MoreId, o: { answer?: { q: string; a: string }; asked?: boolean } = {}): Promise<string | null> {
  if (!(await allowed(id))) return o.asked ? (talk.argus ? `The ${MORE_TITLES[id]} panel is off. Turn it on in Companion, Argus: talk.` : "Panels show beside Argus when he's your companion.") : null;
  const b = await build(id, o.answer).catch(() => ({ panel: null, say: null }));
  if (!b.panel) return o.asked ? `Nothing to show for ${MORE_TITLES[id].toLowerCase()} right now.` : null;
  showPanel(b.panel);
  if (id === "camera") liveCamera();
  return b.say;
}

export const hideMore = (id: MoreId) => hidePanel(`more-${id}`);

/** The camera thumbnail stays live (every 2 s) while its panel shows. */
let camTimer = 0;
function liveCamera() {
  window.clearInterval(camTimer);
  const end = Date.now() + 20_000;
  camTimer = window.setInterval(() => {
    if (Date.now() > end) return void window.clearInterval(camTimer);
    void camera().then((p) => (p ? showPanel(p) : (window.clearInterval(camTimer), hideMore("camera"))));
  }, 2000);
}

/** Several panels at once (wake-up, "what's new"): shown, and their highlights for one narration. */
export async function showMany(ids: MoreId[]): Promise<(string | null)[]> {
  return Promise.all(ids.map((id) => showMore(id).catch(() => null)));
}

let lastPc = 0;
let lastSong = "";
let leftN = 0;
/** When something happens: a download finished, graphics memory over 90%, the song changed, a reminder came due. */
export function watchMore(): () => void {
  const un = listen(DOWNLOAD_DONE_EVENT, () => void showMore("messages"));
  const slow = window.setInterval(async () => {
    if (!talk.argus || Date.now() - lastPc < 10 * 60_000) return;
    const p = await pc().catch(() => null);
    if (p && pcHighlight(p)) (lastPc = Date.now()), void showMore("pc");
  }, 30_000);
  const fast = window.setInterval(async () => {
    if (!talk.argus) return;
    const sp = await import("../../spotify/runtime");
    const t = sp.spLive.track;
    const key = t?.playing ? `${t.title}|${t.artist}` : "";
    if (key && key !== lastSong) void showMore("music");
    lastSong = key;
    // A timer or reminder came due (it leaves the list): the rest show again.
    const n = (await reminders().catch(() => null))?.items.length ?? 0;
    if (n < leftN && n > 0) void showMore("reminders");
    leftN = n;
  }, 5000);
  return () => (void un.then((f) => f()), window.clearInterval(slow), window.clearInterval(fast));
}
