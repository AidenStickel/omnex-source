// Argus's built-in briefing sources (owner's answer 2): time, weather (open-meteo, the owner's saved city; asks once
// when there's none), calendar (a placeholder the Mind part replaces by registering "calendar"), the PC (Omnex's
// own status: processor, memory, graphics card, disks, temperature), what Omnex and Argus did (the AI status recap)
// and downloads. Guardian and Mind add theirs with registerBriefingSource.
import { invoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { summaryLine, type DlSnapshot } from "../../downloads";
import { pcItem, registerBriefingSource, timeItem, type BriefCtx, type PcStatus } from "./briefing";
import { line } from "./personality";
import { parsePlace } from "./settings";
import { talk } from "./state";
import { parseWeather, weatherSay } from "./weather";

/** "Which city?" is asked once (this computer). */
const ASKED_KEY = "device.argus.askedPlace";
let installed = false;

export function installSources() {
  if (installed) return;
  installed = true;
  registerBriefingSource("time", ({ now }) => timeItem(now), { order: 0, kinds: ["morning", "status"] });
  registerBriefingSource("weather", weather, { order: 10, kinds: ["morning", "status"] });
  // Mind's calendar and Guardian's notes (wired when the five Argus parts were merged, 2026-12-27).
  registerBriefingSource("calendar", calendar, { order: 20 });
  registerBriefingSource("guardian", guardian, { order: 35, kinds: ["morning", "status"] });
  registerBriefingSource("pc", pc, { order: 30 });
  registerBriefingSource("omnex", omnex, { order: 40 });
  registerBriefingSource("downloads", downloads, { order: 50 });
}

async function weather() {
  if (!talk.s.briefWeather) return null;
  const place = parsePlace(talk.s.location);
  if (!place) {
    const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
    if (raw[ASKED_KEY] === "1") return null;
    void api.settingsSet(ASKED_KEY, "1").catch(() => {});
    return { say: line("askPlace", talk.style), lines: ["Weather: say “my city is …”"] };
  }
  const f = talk.s.units === "f";
  const j = await invoke<unknown>("argus_weather", { lat: place.lat, lon: place.lon, fahrenheit: f }).catch(() => null);
  const w = j ? parseWeather(j, f ? "F" : "C") : null;
  if (!w) return null;
  const s = weatherSay(w, place.name.split(",")[0]);
  return { say: s.say, lines: [s.line] };
}

async function pc() {
  const s = await invoke<PcStatus>("voice3_pc", { op: "pc_status", args: {} }).catch(() => null);
  return s ? pcItem(s) : null;
}

/** What Omnex did: the AI status recap (the queue, Code sessions, usage), from the companion's status part. */
async function omnex({ kind }: { kind: string }) {
  const m = await import("../../companion/ops1c");
  const t = (await m.recapNow(kind === "evening" ? "recap" : "back").catch(() => "")).trim();
  return t ? { say: t, lines: [t.length > 88 ? `${t.slice(0, 87)}…` : t] } : null;
}

async function downloads({ now }: { now: number }) {
  const snap = await invoke<DlSnapshot>("downloads_list").catch(() => null);
  if (!snap) return null;
  const sum = summaryLine(snap, now);
  if (sum === "Nothing downloading") return null;
  return { say: `Downloads: ${sum.replace(/ · /g, ", ")}.`, lines: [`Downloads: ${sum}`] };
}

/** Today's events (tomorrow's in the evening wrap-up) from the Mind part's calendar; nothing when no calendar is set up. */
async function calendar({ kind }: BriefCtx) {
  const m = await import("../mind/inboxOps").catch(() => null);
  const r = m ? await m.agenda(kind === "evening" ? "tomorrow" : "today").catch(() => null) : null;
  if (!r?.say || /set up|connect|no calendar/i.test(r.say)) return null;
  return { say: r.say, lines: [r.say] };
}

/** The Guardian's short lines (PC numbers, hogs, heat, startup items waiting); nothing when all is well. */
async function guardian() {
  const g = await import("../guardian/report").catch(() => null);
  const lines = g ? await g.guardianSummary().catch(() => [] as string[]) : [];
  if (!lines.length) return null;
  return { say: lines.slice(0, 2).join(" "), lines: lines.slice(0, 4) };
}
