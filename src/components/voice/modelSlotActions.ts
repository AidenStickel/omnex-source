// Picking a model from the Models section or the quick switcher: download asks first (size + destination),
// an LM Studio / Ollama server is started only after a yes, a worse test result asks before switching.
import { errorText } from "../../lib/api";
import { askYes } from "../../lib/ask";
import { announceChange, modelSlots } from "../../lib/modelSlotsApi";
import { beforeAfter, type Rec, type SlotKey } from "../../lib/voice/modelSlots";

const SERVER = { lmstudio: "LM Studio", ollama: "Ollama" } as const;

/** Returns a line for the owner (what happened). */
export async function pickModel(slot: SlotKey, rec: Rec): Promise<string> {
  try {
    if (!rec.model.installed) {
      const o = await modelSlots.offer(slot, rec.model.id);
      if (o.unavailable || !o.offer) return o.unavailable ?? "Omnex can't download this one by itself yet.";
      if (!(await askYes(o.offer.question))) return "Nothing downloaded.";
      await modelSlots.download(slot, rec.model.id);
      return `Downloading ${rec.model.name}… Omnex tests it and switches when it's done.`;
    }
    let a = await modelSlots.switchTo(slot, rec.model.id);
    if (a.needsServer) {
      const name = SERVER[a.needsServer];
      if (!(await askYes(`${name}'s server isn't running. Start it so Omnex can test ${rec.model.name}?`))) return `${name} wasn't started; nothing changed.`;
      await modelSlots.startServer(a.needsServer);
      a = await modelSlots.switchTo(slot, rec.model.id);
    }
    if (a.report?.needsConfirm && (await askYes(`${a.report.message}\n\n${beforeAfter(a.report)}`))) {
      a = await modelSlots.switchTo(slot, rec.model.id, true);
    }
    if (!a.report) return a.needsDownload ? "Download it first." : "Nothing changed.";
    if (a.report.applied) announceChange();
    return `${a.report.message} ${beforeAfter(a.report)}`;
  } catch (e) {
    return errorText(e);
  }
}

export async function goBack(slot: SlotKey): Promise<string> {
  try {
    const r = await modelSlots.rollback(slot);
    announceChange();
    return `Back on ${r.model}.`;
  } catch (e) {
    return errorText(e);
  }
}

export async function usePreset(name: string): Promise<string> {
  try {
    const r = await modelSlots.preset(name);
    announceChange();
    return `Using ${r.preset}: ${r.changed} changed and being tested.${r.missing.length ? ` Not on this PC: ${r.missing.join(", ")}.` : ""}`;
  } catch (e) {
    return errorText(e);
  }
}
