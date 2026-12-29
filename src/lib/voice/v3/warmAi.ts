// Warms the home AI once, so its prompt is cached before the first hard request (moved out of controller.ts, which is
// at its size cap).
import { invoke } from "@tauri-apps/api/core";
import { homeModel } from "../homeAi";
import { buildUnderstandSystem, buildUnderstandUser } from "../commands";

/** Loads the fast brain now (Fast Brain step 1: Ollama keeps it loaded for good, with an 8192 context). */
export const warmNow = () => void homeModel().then((m) => m && invoke("voice_understand", { modelKey: m, engine: "local", system: buildUnderstandSystem(), text: buildUnderstandUser("hello", { page: "", labels: [] }) })).catch(() => {});

export function warmHomeAi() {
  window.setTimeout(warmNow, 8000);
}
