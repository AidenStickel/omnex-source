// Answers a running skill's questions in the window. Yes/no questions (scripts, files outside the work folder,
// plans, camera, downloads, installs) use askYes; questions with choices are shown as a card by RunCard.
import { invoke } from "@tauri-apps/api/core";
import { askYes } from "../../lib/ask";
import { NAVIGATE } from "../../lib/api";
import { INSTALLS_OPEN_KEY } from "../../lib/voice/events";
import { claim, installItem, ls, onRunEvent } from "../../lib/localSkills";

type Ask = { askId: string; kind: string; text: string; extra: Record<string, unknown> };

/** One still frame from the default camera as base64 PNG (the camera is closed right after). */
async function frame(): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: true });
  try {
    const v = document.createElement("video");
    v.srcObject = stream;
    v.muted = true;
    await v.play();
    await new Promise((r) => setTimeout(r, 600));
    const c = document.createElement("canvas");
    c.width = v.videoWidth || 640;
    c.height = v.videoHeight || 480;
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/png").split(",")[1] ?? "";
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** Handles a yes/no question end to end and sends the answer back. */
export async function answerYesNo(a: Ask): Promise<void> {
  const yes = await askYes(a.text);
  if (!yes) return void ls.answer(a.askId, "no").catch(() => {});
  let reply = "yes";
  try {
    if (a.kind === "camera") {
      const action = String(a.extra.action ?? "photo").toLowerCase();
      const b64 = await frame();
      if (action === "photo") reply = `photo:${b64}`;
      else {
        const question = action === "qr" ? "Read the QR code or barcode in this picture exactly." : action === "scan" ? "Read all the text in this picture exactly." : "Describe what is in this picture.";
        const r = await invoke<{ answer: string }>("senses_look", { question, imageBase64: b64, mediaType: "image/png", modelKey: null });
        reply = r.answer;
      }
    } else if (a.kind === "install") {
      const item = installItem(String(a.extra.program ?? "").toLowerCase());
      if (item) sessionStorage.setItem(INSTALLS_OPEN_KEY, item);
      window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "installs" }));
      reply = item ? `Opened the Installs page for ${item}. The user installs it there; then the skill can run again.` : "Opened the Installs page. That program has no one-click install, so the user installs it themselves.";
    }
  } catch (e) {
    reply = `It didn't work: ${e instanceof Error ? e.message : String(e)}`;
  }
  await ls.answer(a.askId, reply).catch(() => {});
}

export const isYesNo = (kind: string) => kind !== "question";

/** A question nobody's card took (Automation runs, "Jobs only"): yes/no as usual, choices as OK = first. */
export async function answerUnclaimed(a: Ask & { choices: string[] }): Promise<void> {
  if (isYesNo(a.kind)) return answerYesNo(a);
  const first = a.choices[0] ?? "yes";
  const yes = await askYes(`${a.text}\n\nOK = ${first}, Cancel = no`);
  await ls.answer(a.askId, yes ? first : "no").catch(() => {});
}

// Loaded with every skill screen: a question no card took within 2 s gets a plain dialog, so a run never
// waits for an answer nobody can give.
void onRunEvent((ev) => {
  if (ev.t === "ask") setTimeout(() => { if (claim(ev.askId)) void answerUnclaimed(ev); }, 2000);
});
