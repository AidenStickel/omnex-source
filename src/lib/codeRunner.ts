// 5.9: runs AI-written code in the sealed runner frame (artifact://localhost/runner/, see
// src/sandbox/runner.ts and src-tauri/src/artifacts.rs). Each run gets a fresh frame, removed
// afterwards or when the time limit passes.
import { invoke } from "@tauri-apps/api/core";

export interface RunTable { title: string; columns: string[]; rows: unknown[][]; total: number }
export interface RawRun { stdout: string; tables: RunTable[]; charts: ArrayBuffer[]; files: { name: string; mime: string; bytes: ArrayBuffer }[]; error: string | null; ms: number }
export interface StoredRun {
  code: string; stdout: string; tables: RunTable[]; error: string | null; ms: number; charts: string[];
  files: { name: string; mime: string; path: string; size: number }[]; at: number;
}
export interface RunFile { name: string; mime: string; bytes: ArrayBuffer }

const runnerUrl = () => (navigator.userAgent.includes("Windows") ? "http://artifact.localhost/runner/" : "artifact://localhost/runner/");

/** The last ```omnex-run block of an answer, if any. */
export function runBlock(text: string): string | null {
  const re = /```omnex-run[^\n]*\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  let last: string | null = null;
  while ((m = re.exec(text))) last = m[1];
  return last;
}

export function runCode(code: string, files: RunFile[], timeoutMs = 90_000): Promise<RawRun> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:1px;height:1px;left:-9999px;top:-9999px;border:0;opacity:0";
    const id = Math.random().toString(36).slice(2);
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMsg);
      frame.remove();
      fn();
    };
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const d = e.data as { type?: string; id?: string } & Partial<RawRun>;
      if (d?.type === "ready") {
        const copies = files.map((f) => ({ name: f.name, mime: f.mime, bytes: f.bytes.slice(0) }));
        frame.contentWindow?.postMessage({ type: "run", id, code, files: copies }, "*", copies.map((f) => f.bytes));
      } else if (d?.type === "missing") {
        finish(() => reject(new Error("The code runner isn't installed in this build. Run npm run build.")));
      } else if (d?.type === "result" && d.id === id) {
        finish(() => resolve({ stdout: d.stdout ?? "", tables: (d.tables as RunTable[]) ?? [], charts: d.charts ?? [], files: d.files ?? [], error: d.error ?? null, ms: d.ms ?? 0 }));
      }
    };
    const timer = window.setTimeout(() => finish(() => reject(new Error(`The code ran longer than ${Math.round(timeoutMs / 1000)} seconds and was stopped.`))), timeoutMs);
    window.addEventListener("message", onMsg);
    frame.src = runnerUrl();
    document.body.appendChild(frame);
  });
}

function b64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function unb64(s: string): ArrayBuffer {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** Loads the given attachments (by id) for the runner. */
export async function loadFiles(ids: string[]): Promise<RunFile[]> {
  const out: RunFile[] = [];
  for (const id of ids) {
    try {
      const f = await invoke<{ name: string; mime: string; base64: string }>("attachment_bytes", { id });
      out.push({ name: f.name, mime: f.mime, bytes: unb64(f.base64) });
    } catch {
      /* a file that's gone is skipped */
    }
  }
  return out;
}

/** Runs and stores the result under the answer. */
export async function runAndStore(messageId: string, code: string, files: RunFile[]): Promise<StoredRun> {
  let raw: RawRun;
  try {
    raw = await runCode(code, files);
  } catch (e) {
    raw = { stdout: "", tables: [], charts: [], files: [], error: e instanceof Error ? e.message : String(e), ms: 0 };
  }
  return invoke<StoredRun>("run_store", {
    messageId,
    run: {
      code,
      stdout: raw.stdout,
      tables: raw.tables,
      error: raw.error,
      ms: raw.ms,
      charts: raw.charts.map(b64),
      files: raw.files.map((f) => ({ name: f.name, mime: f.mime, base64: b64(f.bytes) })),
    },
  });
}

/** Turns Code & files on or off for a chat (every AI in it gets the runner guide). */
export const setRunnerOn = (conversationId: string, on: boolean) => invoke("settings_set", { key: `runner.on.${conversationId}`, value: on ? "1" : "0" });
