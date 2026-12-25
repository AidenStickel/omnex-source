// N207: local eyes and voice (src-tauri/src/senses.rs). Pure helpers for the "Talk to your home AI" card,
// tested in tests/ui/senses.test.mjs. The microphone is on only while the card says so.

export interface SensesStatus {
  hearing: boolean;
  model: string | null;
  modelError: string | null;
  vision: boolean | null;
  voice: "server" | "natural" | null;
  freeMemory: boolean;
}

export interface SpokenAnswer {
  heard: string;
  answer: string;
  audio: string;
  model: string;
  hearMs: number;
  thinkMs: number;
  speakMs: number;
  freed: boolean;
}

export interface LookAnswer {
  answer: string;
  model: string;
  ms: number;
  freed: boolean;
}

export type Phase = "idle" | "listening" | "thinking" | "speaking" | "looking";

/** What the card says. "listening" is the only phase with the microphone on, and says so plainly. */
export function phaseLabel(p: Phase): string {
  switch (p) {
    case "listening":
      return "Microphone on: listening. Press Stop when you're done.";
    case "thinking":
      return "Microphone off. Your home AI is thinking…";
    case "speaking":
      return "Microphone off. Speaking the answer…";
    case "looking":
      return "Your home AI is looking at the picture…";
    default:
      return "Microphone off.";
  }
}

export const micOn = (p: Phase) => p === "listening";

/** Missing pieces, in the order to fix them. Empty when a spoken question can get a spoken answer. */
export function missing(s: SensesStatus | null): string[] {
  if (!s) return [];
  const out: string[] = [];
  if (!s.hearing) out.push("Start the whisper.cpp speech server on this computer (Settings → General → Push-to-talk).");
  if (!s.model) out.push(s.modelError ?? "Pick a home model in Voice control (Local AI).");
  if (!s.voice) out.push("Start the local speech server or get the natural voice in Installs.");
  return out;
}

/** "Heard in 0.8 s, answered in 2.1 s, spoken in 1.5 s". */
export function timingLine(a: Pick<SpokenAnswer, "hearMs" | "thinkMs" | "speakMs">): string {
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return [a.hearMs > 0 ? `heard in ${s(a.hearMs)}` : "", `answered in ${s(a.thinkMs)}`, `spoken in ${s(a.speakMs)}`].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase());
}

/** Whether the picked home model can look at pictures, in words. */
export function visionLine(s: SensesStatus | null): string {
  if (!s?.model) return "";
  if (s.vision === true) return "This model can see pictures.";
  if (s.vision === false) return "This model can't see pictures. Pick a vision model (Qwen VL, Gemma 3, LLaVA) to ask about screenshots.";
  return "The server doesn't say whether this model can see pictures; Omnex will try.";
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** 20 MB, the same limit as chat attachments. */
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024;

/** Checks a picked file before it is read. Returns an error message, or null when it can be sent. */
export function pictureProblem(f: { type: string; size: number }): string | null {
  if (!IMAGE_TYPES.includes(f.type)) return "Pick a PNG, JPEG, WebP or GIF picture.";
  if (f.size > MAX_PICTURE_BYTES) return "That picture is larger than 20 MB.";
  return null;
}
