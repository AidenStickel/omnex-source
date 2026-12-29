// N197 Setup wizard: the screen's rules, as pure functions (tested in tests/ui/setupWizard.test.mjs).
// The Rust side (src-tauri/src/setup_wizard.rs) reads the computer, recommends, downloads and starts.

export type StepId = "computer" | "model" | "download" | "test" | "extras";

export interface Hardware {
  gpu: string | null; brand: string; vramMb: number | null; unified: boolean;
  ramBytes: number; cores: number; freeDisk: number | null; folder: string;
}
export interface Choice {
  id: string; name: string; params: string; downloadBytes: number; memoryBytes: number;
  place: "gpu" | "cpu"; speedLow: number; speedHigh: number; fitsMemory: boolean; fitsDisk: boolean;
  license: string; licenseNote: string;
}
export interface Recommendation { pick: Choice | null; choices: Choice[]; notes: string[]; blocked: string | null }
export interface Running { label: string; port: number; models: string[] }
export interface Scan {
  hardware: Hardware; recommendation: Recommendation; running: Running[];
  engineProgram: string | null; engineBytes: number; engineHint: string | null; downloaded: string[];
}
export interface Progress { stage: string; pct: number | null; line: string }
export interface TestResult { reply: string; seconds: number; tokens: number | null }

export const STEPS: { id: StepId; title: string }[] = [
  { id: "computer", title: "Your computer" },
  { id: "model", title: "Your model" },
  { id: "download", title: "Download" },
  { id: "test", title: "Start and test" },
  { id: "extras", title: "Extras" },
];

/** The three extras offered at the end, each opening its own page. */
export const EXTRAS: { id: string; page: string; title: string; about: string }[] = [
  { id: "pictures", page: "images", title: "Pictures", about: "Make images on this PC with ComfyUI or a cloud image model." },
  { id: "library", page: "library", title: "Library", about: "Download Wikipedia and other archives, so the home AI can answer with Wi-Fi off." },
  { id: "phone", page: "server", title: "Phone", about: "Use the home AI from your phone with the Omnex app." },
];

export const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

export function hardwareLines(h: Hardware): { label: string; value: string }[] {
  let card: string;
  if (h.unified) card = `${h.gpu ?? "Built-in graphics"} (shares the RAM)`;
  else if (h.gpu && h.vramMb) card = `${h.gpu}, ${gb(h.vramMb * 1_048_576)}`;
  else if (h.gpu) card = `${h.gpu} (memory unknown)`;
  else card = "None found. The processor runs the model.";
  return [
    { label: "Graphics card", value: card },
    { label: "RAM", value: gb(h.ramBytes) },
    { label: "Free disk", value: h.freeDisk === null ? "Unknown" : `${gb(h.freeDisk)} free in ${h.folder}` },
  ];
}

export function speedLine(c: Choice): string {
  return `About ${c.speedLow}–${c.speedHigh} words a second on the ${c.place === "gpu" ? "graphics card" : "processor"} (estimate)`;
}

export function licenseLine(c: Choice): string {
  return `License: ${c.license}${c.licenseNote ? ` ${c.licenseNote}` : ""}`;
}

export function choiceOf(s: Scan, id: string): Choice | undefined {
  return s.recommendation.choices.find(c => c.id === id);
}

/** Bytes the Download step still fetches: the model (unless it's here) plus the engine (when missing). */
export function downloadBytes(s: Scan, c: Choice): number {
  return (s.downloaded.includes(c.id) ? 0 : c.downloadBytes) + s.engineBytes;
}

export function canDownload(s: Scan, c: Choice | undefined): { ok: true } | { ok: false; reason: string } {
  if (!c) return { ok: false, reason: "Choose a model first." };
  if (c.fitsDisk) return { ok: true };
  return { ok: false, reason: s.recommendation.blocked ?? `Not enough free space for ${c.name}. Choose a smaller model or another folder.` };
}

export function nextStep(step: StepId, o: { useRunning: boolean }): StepId {
  if (step === "model" && o.useRunning) return "test";
  const i = STEPS.findIndex(s => s.id === step);
  return STEPS[Math.min(i + 1, STEPS.length - 1)].id;
}

/** A plain next step for the errors a new user is most likely to see ("" when there's nothing to add). */
export function errorAdvice(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("lost the connection") || m.includes("engine stopped")) return "Make sure the engine is still running on AI & Setup, then press Try again.";
  if (m.includes("not enough free space")) return "Choose another folder on a drive with more room, or pick a smaller model.";
  if (m.includes("stopped at") || m.includes("download stopped")) return "Press Try again. The download picks up where it stopped.";
  if (m.includes("couldn't reach the download") || m.includes("need internet") || m.includes("needs internet")) return "Check the internet connection, then press Try again.";
  return "";
}

export function progressLine(p: Progress | null): string {
  if (!p) return "";
  return p.pct === null || p.pct === undefined ? p.line : `${Math.round(p.pct)}% · ${p.line}`;
}
