// Runs Argus's briefings (owner's answer 2): gathers the sources, opens with a line in the current personality,
// speaks it sentence by sentence and shows it as a HUD panel. Automatic ones (morning, evening) go through the
// proactivity gate; asked-for ones ("status report", "good morning", "good night") don't.
import { api } from "../../api";
import { composeBriefing, gatherBriefing, markDone, type BriefKind } from "./briefing";
import { line } from "./personality";
import { showPanel } from "./panels";
import { argusSay } from "./say";
import { BRIEF_DONE_KEY } from "./settings";
import { installSources } from "./sources";
import { talk } from "./state";
import { speakText } from "./talkAnswer";

async function build(kind: BriefKind) {
  installSources();
  const items = await gatherBriefing(kind);
  const opener = line(kind, talk.style, { name: talk.userName }, Math.random());
  return composeBriefing(kind, opener, items, line("nothingNew", talk.style));
}

function done(kind: BriefKind) {
  if (kind === "status") return;
  talk.briefDone = markDone(talk.briefDone, Date.now(), kind === "morning" ? "m" : "e");
  void api.settingsSet(BRIEF_DONE_KEY, talk.briefDone).catch(() => {});
}

const panelOf = (kind: BriefKind, b: { title: string; lines: string[] }) => ({ id: `brief-${kind}`, title: b.title, lines: b.lines, ttlMs: kind === "status" ? 25000 : 40000 });

/** Asked for: speaks and shows it now. Returns the text (for the bubble and the reply). */
export async function briefNow(kind: BriefKind, tail = ""): Promise<string> {
  const b = await build(kind);
  done(kind);
  if (talk.s.panels) showPanel(panelOf(kind, b));
  const say = `${b.say} ${tail}`.trim();
  void speakText(say).catch(() => {});
  return say;
}

/** By itself (morning after 5 am, evening after 8 pm): through the gate; marked done only when it was given. */
export async function briefAuto(kind: "morning" | "evening"): Promise<boolean> {
  const b = await build(kind);
  const d = await argusSay(b.say, { source: "briefing", priority: "normal", kind: "briefing" }, { panel: panelOf(kind, b) });
  if (d.allow) done(kind);
  return d.allow;
}

/** "Good morning" / "good night" while Argus is out and that briefing is on: the briefing's text, else null. */
export async function routineBriefing(kind: "morning" | "evening", tail = ""): Promise<string | null> {
  if (!talk.argus || !(kind === "morning" ? talk.s.briefMorning : talk.s.briefEvening)) return null;
  return briefNow(kind, tail);
}
