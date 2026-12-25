// Runs the model_slots voice action (registry.ts hands it here). Switching always tests first; a model that
// isn't on this PC opens the Models section, where downloading asks first (size and destination).
import { announceChange, MODEL_SLOTS_OPEN, modelSlots } from "../modelSlotsApi";
import type { ArgValue } from "./commands";
import { betterModel, beforeAfter, fasterModel, ms, resolveModel, slotLabel, type Rec, type SlotKey } from "./modelSlots";

const str = (v: ArgValue | undefined) => (typeof v === "string" ? v.trim() : "");

function open(slot?: SlotKey) {
  sessionStorage.setItem("omnex.modelSlotsFocus", slot ?? "");
  window.dispatchEvent(new CustomEvent("omnex:navigate", { detail: "voice" }));
  window.setTimeout(() => window.dispatchEvent(new CustomEvent(MODEL_SLOTS_OPEN, { detail: { slot } })), 400);
}

async function switchTo(slot: SlotKey, r: Rec | null, what: string): Promise<{ say: string }> {
  if (!r) return { say: `I don't have a ${what} ${slotLabel(slot)} model for this PC.` };
  if (r.current) return { say: `${r.model.name} is already your ${slotLabel(slot)} model.` };
  if (!r.model.installed) {
    open(slot);
    return { say: `${r.model.name} isn't on this PC yet. I opened the models so you can download it.` };
  }
  const a = await modelSlots.switchTo(slot, r.model.id);
  if (a.needsServer) {
    open(slot);
    return { say: `${a.needsServer === "ollama" ? "Ollama" : "LM Studio"} isn't running. Start it from the models section first.` };
  }
  const rep = a.report;
  if (!rep) return { say: "That didn't work." };
  if (rep.applied) announceChange();
  return { say: `${rep.message} ${beforeAfter(rep)}.` };
}

export async function runModelSlots(a: Record<string, ArgValue>): Promise<{ say: string }> {
  const op = str(a.op);
  if (op === "open") {
    open();
    return { say: "Here are your voice models." };
  }
  if (op === "preset") {
    const r = await modelSlots.preset(str(a.name));
    announceChange();
    const miss = r.missing.length ? ` Not on this PC yet: ${r.missing.slice(0, 3).join(", ")}.` : "";
    return { say: `Using the ${r.preset} preset: ${r.changed} model${r.changed === 1 ? "" : "s"} changed, testing them now.${miss}` };
  }
  const board = await modelSlots.board();
  const slot = str(a.slot) as SlotKey;
  if (op === "status") {
    const views = slot ? board.slots.filter((v) => v.slot === slot) : board.slots.filter((v) => ["thinking", "hearing", "speaking"].includes(v.slot));
    return { say: views.map((v) => `${v.label}: ${v.main?.name ?? "none"}${v.onBackup ? ` (using backup ${v.backup?.name})` : ""}`).join(". ") + "." };
  }
  const view = board.slots.find((v) => v.slot === slot);
  if (!view) return { say: "Which task? Thinking, hearing, speaking, wake word, live words, fast voice or eyes." };
  if (op === "rollback") {
    if (!view.previous) return { say: `There's no earlier ${view.label} model to go back to.` };
    await modelSlots.rollback(slot);
    announceChange();
    return { say: `${view.label} is back on ${view.previous.name}.` };
  }
  if (op === "faster") {
    const r = fasterModel(view.recs);
    return switchTo(slot, r, `faster (${r ? ms(r.estMs) : ""})`);
  }
  if (op === "better") return switchTo(slot, betterModel(view.recs), "better");
  const want = str(a.model);
  const r = resolveModel(want, view.recs);
  return r ? switchTo(slot, r, "") : { say: `I couldn't find a ${view.label} model called “${want}”.` };
}
