// Companion chat (Part 1d): "Compare with Claude", on demand. The thread is branched just before your last
// question and the branch asks Claude the same thing with the same context, so the two answers sit side by side.
// "Keep Claude's" makes the branch the companion's thread; "Keep this one" deletes the branch. No answer is
// asked for twice. A first question (nothing to branch from) is asked in a new chat.
import { invoke } from "@tauri-apps/api/core";
import { api, errorText, notifyConversationsChanged, workspaces, type Message } from "../../api";
import { pickCloud } from "./route";

export interface Compare {
  status: "running" | "done" | "error";
  /** The conversation holding Claude's answer (a branch, or a new chat for a first question). */
  cid: string | null;
  branch: boolean;
  key: string;
  text: string;
  error: string;
}

/** providers.ts isEmbeddingModel: models that only make embeddings. */
const EMBED = /embed|minilm|\bbge\b|bge-|e5-|gte-|rerank|nomic-bert/i;

/** The plan sign-in or API models that are set up now ("provider::model" for Claude and ChatGPT). */
export async function cloudKeys(): Promise<{ claude: string | null; chatgpt: string | null }> {
  // api's own calls (not providers.ts helpers), so the start-up file exports nothing new for this page.
  const list = await api.providerStatusList().catch(() => []);
  const avail: { provider: string; model: string }[] = [];
  for (const id of ["claude-cli", "anthropic", "codex-cli", "openai"]) {
    if (!list.some((p) => p.id === id && p.available)) continue;
    const m = (await api.providerModels(id, false).catch(() => [])).find((x) => !EMBED.test(x.id));
    if (m) avail.push({ provider: id, model: m.id });
  }
  return { claude: pickCloud("claude", avail), chatgpt: pickCloud("chatgpt", avail) };
}

/** Asks Claude the last question of `thread`; `onChange` gets each update. */
export async function compareWithClaude(thread: string, msgs: Message[], key: string, onChange: (c: Compare) => void): Promise<void> {
  const users = msgs.filter((m) => m.role === "user");
  const ask = users[users.length - 1];
  if (!ask) throw new Error("Ask something first; then Claude can answer it too.");
  const before = msgs[msgs.indexOf(ask) - 1];
  const [pId, model] = key.split("::");
  let c: Compare = { status: "running", cid: null, branch: !!before, key, text: "", error: "" };
  const set = (p: Partial<Compare>) => onChange((c = { ...c, ...p }));
  set({});
  try {
    const cid = before ? await workspaces.branch(thread, before.id) : (await api.conversationCreate(pId, model)).id;
    set({ cid });
    await api.chatSend(cid, pId, model, ask.content, [], "check", (e) => {
      if (e.event === "delta") set({ text: c.text + e.data.text });
    });
    void notifyConversationsChanged();
    set({ status: "done" });
  } catch (e) {
    set({ status: "error", error: errorText(e).replace(/^PRIVACY_CONSENT_REQUIRED: /, "") });
  }
}

/** Keeps Claude's answer: its chat is marked "Companion" (it becomes the companion's thread). */
export async function keepCompare(c: Compare) {
  if (c.cid) await invoke("conversation_organize", { id: c.cid, folder: null, tags: ["Companion"], archived: null }).catch(() => {});
}

/** Throws the other answer away (the branch or the new chat). */
export async function dropCompare(c: Compare) {
  if (c.cid) await api.conversationDelete(c.cid).catch(() => {});
  void notifyConversationsChanged({ deletedIds: c.cid ? [c.cid] : [] });
}
