// Argus Guardian, security (answer 7b): the words for what the Rust side found. New startup items (Run keys, the
// Startup folders, services, scheduled tasks) compared with the baseline, programs that aren't signed starting for
// the first time, and failed Windows sign-ins (the Security log; needs Omnex run as administrator). The first look
// only saves the baseline. Pure: tests/ui/argusGuardian.test.mjs.
import { clock } from "./away.ts";
import type { GAlert, NewProgram, Signins, StartupItem, StartupReport } from "./types.ts";

const KIND: Record<string, string> = { run: "startup program", runonce: "run-once program", folder: "Startup folder item", service: "service", task: "scheduled task" };
const WHERE: Record<string, string> = { run: " (Run key)", runonce: " (RunOnce key)", folder: "", service: "", task: "" };

export const sigText = (sig: string, signer: string) => (sig === "signed" ? (signer ? `signed by ${signer}` : "signed") : sig === "unsigned" ? "not signed" : "signature unknown");
export const itemLine = (i: StartupItem) => `New ${KIND[i.kind] ?? "startup item"}: ${i.name}${WHERE[i.kind] ?? ""}, ${sigText(i.sig, i.signer)}.`;

export function startupAlerts(r: StartupReport): GAlert[] {
  if (r.first) return [];
  return r.fresh.map((i) => ({ key: `startup:${i.key}`, level: i.sig === "signed" ? "info" : "warn", text: itemLine(i) }));
}

export function newProgramAlerts(list: NewProgram[]): GAlert[] {
  return list.map((p) => ({ key: `prog:${p.path.toLowerCase()}`, level: "warn", text: `A program that isn't signed started for the first time: ${p.name} (${p.path}).` }));
}

/** Failed sign-ins newer than `since`: three or more within 10 minutes is urgent. */
export function signinAlerts(s: Signins, since: number): GAlert[] {
  if (s.access !== "ok") return [];
  const fresh = s.failed.filter((f) => f.at > since).sort((a, b) => a.at - b.at);
  if (!fresh.length) return [];
  const last = fresh[fresh.length - 1];
  const burst = fresh.filter((f) => last.at - f.at <= 10 * 60_000).length;
  const users = [...new Set(fresh.map((f) => f.user).filter(Boolean))].slice(0, 2).join(", ");
  const n = fresh.length;
  return [{ key: `signin:${last.at}`, level: burst >= 3 ? "urgent" : "warn", text: `${n} failed sign-in${n === 1 ? "" : "s"} to Windows, the last at ${clock(last.at)}${users ? ` (account ${users})` : ""}.` }];
}
