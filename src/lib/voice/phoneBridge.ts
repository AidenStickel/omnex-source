// Phone voice update: the window side of POST /v1/voice. Rust (phone_voice.rs) sends each phone
// command here as an event; the same voice pipeline as the desktop runs it (phone.ts) and the answer
// goes back with phone_voice_answer. Works while voice control on the PC is off or the window hidden.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../api";
import { isEmbeddingModel, loadModels, refreshProviders } from "../providers";
import { buildUnderstandSystem, buildUnderstandUser } from "./commands.ts";
import { decodePrefs } from "./engines.ts";
import { PhoneVoice, phoneCtx, type PhoneTurn } from "./phone.ts";
import { runStep, type RunCtx } from "./registry.ts";
import type { Macro } from "./smart.ts";

const LOCAL_ORDER = ["lmstudio", "llamacpp", "ollama", "jan", "gpt4all", "local-openai"];

async function autoLocalModel(): Promise<string | null> {
  const list = await refreshProviders().catch(() => []);
  const local = list.filter((s) => s.kind === "local" && s.available).sort((a, b) => (LOCAL_ORDER.indexOf(a.id) + 1 || 99) - (LOCAL_ORDER.indexOf(b.id) + 1 || 99));
  for (const p of local) {
    const models = await loadModels(p.id).catch(() => []);
    const m = models.find((x) => !x.cloud && !isEmbeddingModel(x.id));
    if (m) return `${p.id}::${m.id}`;
  }
  return null;
}

interface PhoneEvent {
  id: string;
  text: string;
  confirmId?: string | null;
  yes?: boolean | null;
}

/** Starts answering phone voice commands. `host` gives the page and settings; returns a stop function. */
export function startPhoneVoice(host: () => Pick<RunCtx, "page" | "settings" | "setSetting"> | null, macros: () => Macro[]): () => void {
  let prefs = decodePrefs({});
  const pv = new PhoneVoice({
    get wakePhrase() {
      return prefs.wakePhrase;
    },
    get macros() {
      return macros();
    },
    run: (st, confirmed, side) => {
      const h = host();
      if (!h) return Promise.resolve({ say: "Omnex on the PC isn't ready yet." });
      return runStep(st, phoneCtx(h, macros(), confirmed, side));
    },
    get ai() {
      if (prefs.understanding === "off") return null;
      const cloud = prefs.understanding === "cloud" && !!prefs.cloudModel;
      return async (text: string) => {
        const modelKey = cloud ? prefs.cloudModel : prefs.localModel || (await autoLocalModel());
        if (!modelKey) throw new Error("No local AI is running. Start a model in LM Studio or Ollama.");
        return invoke<string>("voice_understand", {
          modelKey,
          engine: cloud ? "cloud" : "local",
          system: buildUnderstandSystem(),
          text: buildUnderstandUser(text, { page: host()?.page ?? "", labels: [] }),
        });
      };
    },
  } as ConstructorParameters<typeof PhoneVoice>[0]);
  const un = listen<PhoneEvent>("omnex://phone-voice", async (e) => {
    const { id, text, confirmId, yes } = e.payload;
    let turn: PhoneTurn;
    try {
      prefs = decodePrefs(await api.settingsAll());
      turn = await pv.turn({ text, confirmId, yes });
    } catch (err) {
      turn = { status: "error", reply: err instanceof Error ? err.message : String(err), actions: [], phoneActions: [], via: "" };
    }
    void invoke("phone_voice_answer", { id, turn }).catch(() => {});
  });
  return () => void un.then((f) => f());
}
