// The offline Wikipedia (Library) lookup shared by conversation answers and Argus Mind's quick facts: the best
// article for a question, first paragraphs. No internet. Used when knowledge is offline (end-goal answer 6).
import { invoke } from "@tauri-apps/api/core";
import { lookupQuery } from "./chatBrain";

export const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), ms))]);

export async function wikiFacts(q: string): Promise<string> {
  const r = await within(invoke<{ hits: { kind: string; title: string; refId?: string; ref_id?: string }[] }>("search_everything", { query: lookupQuery(q), kinds: ["library"], limit: 4 }), 2500);
  const hit = (r?.hits ?? []).find((h) => h.kind === "library" && (h.refId ?? h.ref_id ?? "").includes("#"));
  if (!hit) return "";
  const ref = hit.refId ?? hit.ref_id ?? "";
  const cut = ref.indexOf("#");
  const a = await within(invoke<{ title: string; paragraphs: string[] }>("library_article", { file: ref.slice(0, cut), path: ref.slice(cut + 1) }), 2500);
  return a?.paragraphs?.length ? `${a.title}: ${a.paragraphs.filter((p) => p.length > 60).slice(0, 3).join(" ").slice(0, 1600)}` : "";
}
