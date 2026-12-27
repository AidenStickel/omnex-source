// Argus Guardian: running the spoken commands (voiceActions.ts loads this a moment after start, in its own chunk)
// and starting the background watch. Closing a program needs a spoken or clicked yes ("close the hog …" always
// asks first) unless the owner put it on the allow-to-close list; Windows, the home AI and Omnex are never closed.
import { EXTRA, type Handler, type RunResult } from "../../voice/registry";
import { api } from "../../api";
import { guardianApi } from "./api";
import { findHogs, gb, isProtected, shown } from "./rules";
import { decodeGuardian, progKey } from "./settings";
import { briefNow, setGuard, startGuardian, summaryNow } from "./watch";
import type { Health } from "./types";

const squash = (s: string) => progKey(s).replace(/[^a-z0-9]/g, "");
const cfgNow = async () => decodeGuardian(await api.settingsAll().catch(() => ({})));
const fresh = () => guardianApi.health().catch(() => null as Health | null);

/** The running program a spoken name means (graphics memory users first). */
export function findProgram(h: Health, said: string): { pid: number; name: string; mb: number } | null {
  const want = squash(said);
  if (!want) return null;
  const all = [...h.gpuProcs, ...h.ramProcs, ...h.cpuProcs.map((p) => ({ pid: p.pid, name: p.name, mb: 0 }))];
  return all.find((p) => squash(p.name) === want) ?? all.find((p) => squash(p.name).startsWith(want) || (want.length >= 4 && squash(p.name).includes(want))) ?? null;
}

async function closeOne(pid: number, name: string): Promise<string> {
  return guardianApi.close(pid, name, true).catch((e) => `I couldn't close ${shown(name)}: ${String(e)}`);
}

const HANDLERS: Record<string, Handler> = {
  async guardian_status(): Promise<RunResult> {
    const lines = await summaryNow();
    return { say: lines.slice(0, 5).join(" ") || "No readings yet." };
  },
  async guardian_hogs(): Promise<RunResult> {
    const [h, cfg] = await Promise.all([fresh(), cfgNow()]);
    if (!h) return { say: "I can't read the graphics card right now." };
    const hogs = findHogs(h, cfg);
    if (!hogs.length) return { say: "Nothing is hogging the graphics card. The home AI and your game don't count." };
    const said: string[] = [];
    for (const p of hogs.filter((x) => x.allowed)) said.push(`${await closeOne(p.pid, p.name)} It held ${gb(p.mb)} GB.`);
    const ask = hogs.filter((x) => !x.allowed);
    if (ask.length) said.push(`${ask.map((p) => `${shown(p.name)} holds ${gb(p.mb)} GB`).join(", ")}. Say “close the hog ${shown(ask[0].name)}” to close it.`);
    return { say: said.join(" ") };
  },
  async guardian_close(a, ctx): Promise<RunResult> {
    const [h, cfg] = await Promise.all([fresh(), cfgNow()]);
    const p = h ? findProgram(h, String(a.name ?? "")) : null;
    if (!p) return { say: `I don't see ${String(a.name ?? "that")} running.` };
    if (isProtected(p.name)) return { say: `${shown(p.name)} is part of Windows, the home AI or Omnex, so I won't close it.` };
    if (!ctx.confirmed && !cfg.allowClose.includes(progKey(p.name))) return { say: "That needs a yes first." };
    return { say: await closeOne(p.pid, p.name) };
  },
  async guardian_away(a): Promise<RunResult> {
    return { say: await setGuard(a.on === "1") };
  },
  async guardian_brief(): Promise<RunResult> {
    return { say: await briefNow() };
  },
  async guardian_security(): Promise<RunResult> {
    const [s, n, si] = await Promise.all([guardianApi.startup().catch(() => null), guardianApi.newPrograms().catch(() => []), guardianApi.signins(24).catch(() => null)]);
    const out: string[] = [];
    if (!s) out.push("I couldn't read the startup items.");
    else if (s.first) out.push(`I saved your ${s.total} startup items as the baseline. I'll tell you when something new appears.`);
    else out.push(s.pending.length ? `${s.pending.length} startup item${s.pending.length === 1 ? " is" : "s are"} new since the baseline; check them on the Companion page's Guardian card.` : `No new startup items (${s.total} checked).`);
    if (n.length) out.push(`${n.length} program${n.length === 1 ? "" : "s"} that isn't signed started for the first time.`);
    if (si?.access === "ok") out.push(si.failed.length ? `${si.failed.length} failed Windows sign-in${si.failed.length === 1 ? "" : "s"} in the last day.` : "No failed sign-ins in the last day.");
    else if (si?.access === "denied") out.push("Sign-ins can only be checked when Omnex runs as administrator.");
    return { say: out.join(" ") };
  },
};
Object.assign(EXTRA, HANDLERS);

void new Promise((r) => window.setTimeout(r, 20_000)).then(() => startGuardian()).catch(() => {});
