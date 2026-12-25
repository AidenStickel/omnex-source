// Voice extras: the benchmarks' real calls (the Models board, the hearing benchmark, the home AI) and what
// happens with a winner: a note in the Inbox, or (autopilot on) a switch through the model-slot test with a
// note saying how to put it back. Loaded only when a benchmark runs.
import { invoke } from "@tauri-apps/api/core";
import { modelSlots, announceChange } from "../../modelSlotsApi.ts";
import { notifications } from "../../notify.ts";
import type { Board, SlotKey } from "../modelSlots";
import { pickWinner, runBench, winnerNote, type BenchDeps, type BenchKind, type BenchModel, type BenchRow } from "./bench.ts";
import type { Brain } from "./learning";
import type { Example } from "./meaning";

export const BENCH_SLOT: Record<BenchKind, SlotKey> = { hearing: "hearing", thinking: "thinking", voice: "speaking" };

const installed = (b: Board, slot: SlotKey, ok: (src: string) => boolean = () => true): BenchModel[] =>
  (b.slots.find((s) => s.slot === slot)?.recs ?? []).filter((r) => r.model.installed && ok(r.model.source)).map((r) => ({ id: r.model.id, name: r.model.name, current: r.current, key: `${r.model.source}::${r.model.reference}` }));

export function realBench(brain: Brain, quiz: Example[], gate?: () => Promise<void>): BenchDeps {
  let board: Promise<Board> | null = null;
  const getBoard = () => (board ??= modelSlots.board());
  return {
    brain, quiz, gate,
    hearing: (cases) => invoke<BenchRow[]>("voice_bench_hearing", { cases }),
    thinkingModels: async () => installed(await getBoard(), "thinking", (s) => s === "lmstudio" || s === "ollama"),
    understand: (modelKey, system, text) => invoke<string>("voice_understand", { modelKey, engine: "local", system, text }),
    voiceModels: async () => installed(await getBoard(), "speaking"),
    voiceBench: async (id) => {
      const r = await modelSlots.benchmark("speaking", id);
      return r.needsServer ? { passed: 0, total: 0, ms: 0, error: `needs ${r.needsServer} running`, skipped: true } : r;
    },
  };
}

export interface BenchOutcome { rows: BenchRow[]; note: string | null; switched: boolean }

export interface BenchIo {
  switchTo: (slot: SlotKey, model: string) => Promise<{ report?: { applied: boolean; message: string } } | null>;
  note: (text: string) => void;
  changed: () => void;
}
const realIo: BenchIo = {
  switchTo: (slot, model) => modelSlots.switchTo(slot, model),
  note: (text) => void notifications.add("info", "Voice benchmark", text).catch(() => {}),
  changed: announceChange,
};

/** Runs one benchmark; a clear winner gets a note, and with `auto` a switch (only if its slot test passes). */
export async function benchAndRecommend(kind: BenchKind, d: BenchDeps, auto: boolean, io: BenchIo = realIo): Promise<BenchOutcome> {
  const rows = await runBench(kind, d);
  const w = pickWinner(rows);
  let note = winnerNote(kind, w);
  let switched = false;
  if (w && auto) {
    const r = await io.switchTo(BENCH_SLOT[kind], w.row.model).catch(() => null);
    switched = !!r?.report?.applied;
    note = switched
      ? `Autopilot switched ${BENCH_SLOT[kind]} to ${w.row.name}: it did better on your own commands and passed its test. Put it back any time: Voice → Models → Put back.`
      : `${note} The autopilot didn't switch: ${r?.report?.message ?? "the model's test didn't pass"}.`;
    if (switched) io.changed();
  }
  if (note) io.note(note);
  return { rows, note, switched };
}
