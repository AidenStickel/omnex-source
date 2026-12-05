// 5.9: pictures of a scanned PDF's first pages, so AIs that read images can read it.
// pdf.js renders on this PC (no network); it is loaded only when a scanned PDF is attached.
import { invoke } from "@tauri-apps/api/core";
import type { AttachmentInfo } from "./api";

const MAX_PAGES = 6;

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Renders the first pages of a PDF to PNG bytes. */
export async function renderPdfPages(data: Uint8Array, maxPages = MAX_PAGES, scale = 1.6): Promise<Uint8Array[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  // 5.12 (AUTO-02): pdfjs 6 (no eval-based fonts); no XFA forms, no background fetching.
  const doc = await pdfjs.getDocument({ data, enableXfa: false, disableAutoFetch: true }).promise;
  const out: Uint8Array[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
    const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Page could not be drawn."))), "image/png"));
    out.push(new Uint8Array(await blob.arrayBuffer()));
  }
  await doc.loadingTask.destroy();
  return out;
}

/** For a scanned PDF attachment: adds pictures of its first pages as image attachments. */
export async function scannedPdfPictures(a: AttachmentInfo): Promise<AttachmentInfo[]> {
  if (a.mime !== "application/pdf") return [];
  const info = await invoke<{ scanned: boolean }>("attachment_doc_info", { id: a.id }).catch(() => ({ scanned: false }));
  if (!info.scanned) return [];
  const f = await invoke<{ base64: string }>("attachment_bytes", { id: a.id });
  const bin = atob(f.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const pages = await renderPdfPages(bytes);
  const stem = a.name.replace(/\.pdf$/i, "");
  const added: AttachmentInfo[] = [];
  for (let i = 0; i < pages.length; i++) {
    added.push(await invoke<AttachmentInfo>("attachment_from_bytes", { name: `${stem}-page-${i + 1}.png`, base64: toBase64(pages[i]) }));
  }
  return added;
}
