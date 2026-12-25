// N176: Code, Images or Game: one button decides who gets the graphics card. The switch itself
// (unload, free, pause, wait while busy) runs in src-tauri/src/modes.rs; these helpers only shape
// what the card on AI & Setup and the tray popover show.

export type GpuMode = "code" | "images" | "game";
export type StepTone = "ok" | "warn" | "muted";
export interface GpuStep { text: string; tone: StepTone }
export interface GpuReport { from: GpuMode; mode: GpuMode; steps: GpuStep[]; ms: number; freeMb: number | null; totalMb: number | null }
export interface GpuModeState {
  mode: GpuMode;
  autoGame: boolean;
  screen: "normal" | "fullscreen" | "game";
  backTo: GpuMode | null;
  freeMb: number | null;
  totalMb: number | null;
  last: GpuReport | null;
}

export const GPU_MODES: GpuMode[] = ["code", "images", "game"];
export const GPU_MODE_LABEL: Record<GpuMode, string> = { code: "Code", images: "Images", game: "Game" };
export const GPU_MODE_HINT: Record<GpuMode, string> = {
  code: "The home AI's text model gets the card.",
  images: "ComfyUI gets the card for pictures.",
  game: "Both unload, and the queue and Improve pause.",
};

const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;

/** "7.5 GB free of 8.0 GB", or a plain note when the card can't be read. */
export function memoryLine(freeMb: number | null | undefined, totalMb: number | null | undefined): string {
  if (freeMb == null || totalMb == null || !(totalMb > 0)) return "Card memory can't be read on this computer.";
  return `${gb(Math.max(0, Math.min(freeMb, totalMb)))} free of ${gb(totalMb)}`;
}

/** One line about the last switch: where it went and how long it took. */
export function reportLine(r: GpuReport | null | undefined): string {
  if (!r) return "";
  const s = (r.ms / 1000).toFixed(1);
  return r.from === r.mode ? `${GPU_MODE_LABEL[r.mode]} mode checked again in ${s} s.` : `Switched to ${GPU_MODE_LABEL[r.mode]} in ${s} s.`;
}

/** A full-screen program is running and the card isn't in Game mode yet: offer Game. */
export function offerGame(s: Pick<GpuModeState, "screen" | "mode"> | null | undefined): boolean {
  return !!s && s.screen !== "normal" && s.mode !== "game";
}

/** The status text beside the card's name. */
export function statusLine(s: GpuModeState | null | undefined): string {
  if (!s) return "Checking…";
  const mode = `${GPU_MODE_LABEL[s.mode]} mode`;
  return s.mode === "game" && s.freeMb != null && s.totalMb != null ? `${mode} · ${memoryLine(s.freeMb, s.totalMb)}` : mode;
}
