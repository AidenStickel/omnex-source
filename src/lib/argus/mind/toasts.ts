// Argus Mind messages (answer 10): Discord messages and phone texts as Windows shows them (notifications; texts
// arrive through Phone Link). Rust reads a copy of Windows' notification list (argus_toasts); this keeps the two
// apps' entries and says them. Replies are approve-first and never automated: after your OK Argus copies the
// reply and opens the app so you press Enter yourself (Discord's terms forbid automating a personal account, and
// Phone Link has no public send API). Tests: tests/ui/argusMindInbox.test.mjs.

export interface Toast { id: number; app: string; at: number; texts: string[] }
export interface Msg { id: number; app: "discord" | "phone"; at: number; who: string; text: string }

/** Which app a notification came from (Windows' app id). */
export function appOf(id: string): Msg["app"] | null {
  const a = id.toLowerCase();
  if (a.includes("discord")) return "discord";
  if (a.includes("yourphone") || a.includes("phonelink") || a.includes("phoneexperiencehost")) return "phone";
  return null;
}

/** Discord and Phone Link notifications as messages, newest first, since `since` (ms). */
export function messages(toasts: Toast[], since = 0): Msg[] {
  const out: Msg[] = [];
  for (const t of toasts) {
    const app = appOf(t.app);
    if (!app || t.at < since || !t.texts.length) continue;
    const [first, ...rest] = t.texts;
    const who = rest.length ? first.replace(/^#?\s*/, "") : app === "discord" ? "Discord" : "a text";
    const text = (rest.length ? rest.join(" ") : first).trim();
    if (!out.some((m) => m.who === who && m.text === text)) out.push({ id: t.id, app, at: t.at, who, text });
  }
  return out.sort((a, b) => b.at - a.at);
}

const appWord = (a: Msg["app"]) => (a === "discord" ? "on Discord" : "by text");

export function messagesLine(ms: Msg[], which: "discord" | "phone" | "all"): string {
  const list = ms.filter((m) => which === "all" || m.app === which);
  const what = which === "discord" ? "Discord messages" : which === "phone" ? "texts" : "messages";
  if (!list.length) return `No new ${what}.`;
  const parts = list.slice(0, 3).map((m) => `${m.who} ${appWord(m.app)}: “${m.text.length > 120 ? `${m.text.slice(0, 119)}…` : m.text}”`);
  return `${list.length} new ${list.length === 1 ? what.replace(/s$/, "") : what}. ${parts.join(". ")}${list.length > 3 ? `. And ${list.length - 3} more` : ""}.`;
}

/** The message "reply to Sam" means (newest first). */
export function pickMsg(ms: Msg[], who: string): Msg | null {
  const w = who.toLowerCase().replace(/^(the |my )/, "").trim();
  if (!w || /^(last|latest|that|it|them|this)( one| message| text)?$/.test(w)) return ms[0] ?? null;
  return ms.find((m) => m.who.toLowerCase().includes(w)) ?? null;
}

/** The app that opens (by name, through Omnex's "open app") with the approved reply on the clipboard. */
export const openTarget = (a: Msg["app"]) => (a === "discord" ? "Discord" : "Phone Link");

export const MSG_DRAFT_SYSTEM = "Write a short, natural chat reply in plain American English for the owner to send. Match the other person's tone. Reply with the message text only, under 40 words.";
export const msgDraftPrompt = (m: Msg, wish: string) => `${m.who} wrote: "${m.text}"${wish ? `\nWhat the owner wants to say: ${wish}` : ""}\nWrite the reply.`;
