// Webcam scanning: a held-up page → a straightened PDF in the camera folder, its text into Notes (read by the
// local vision model in the Eyes slot: Omnex has no separate OCR engine), and QR codes / barcodes (the browser's
// BarcodeDetector where Windows has it, else the bundled ZXing decoder). The math is in scan.ts.
import { invoke } from "@tauri-apps/api/core";
import { canvasBytes, jpegBase64, saveBytes, snapPicture } from "./frame";
import { fileName } from "./files";
import { findPage, orderCorners, pageSize, scaleCorners, toGray, warp, type XY } from "./scan";

export interface Scanned {
  /** The picture as taken. */
  photo: HTMLCanvasElement;
  /** The straightened page (the whole picture when no page was found). */
  page: HTMLCanvasElement;
  found: boolean;
  corners: [XY, XY, XY, XY] | null;
}

/** Finds the page in a picture and straightens it. */
export function straighten(photo: HTMLCanvasElement): Scanned {
  const sw = 240;
  const k = photo.width / sw;
  const sh = Math.max(1, Math.round(photo.height / k));
  const small = document.createElement("canvas");
  small.width = sw;
  small.height = sh;
  const sctx = small.getContext("2d");
  if (!sctx) return { photo, page: photo, found: false, corners: null };
  sctx.drawImage(photo, 0, 0, sw, sh);
  const c = findPage(toGray(sctx.getImageData(0, 0, sw, sh).data, sw, sh), sw, sh);
  if (!c) return { photo, page: photo, found: false, corners: null };
  const corners = orderCorners(scaleCorners(c, k));
  const { w, h } = pageSize(corners, 1600);
  const src = photo.getContext("2d")?.getImageData(0, 0, photo.width, photo.height);
  if (!src) return { photo, page: photo, found: false, corners: null };
  const px = warp(src.data, photo.width, photo.height, corners, w, h);
  const page = document.createElement("canvas");
  page.width = w;
  page.height = h;
  page.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  return { photo, page, found: true, corners };
}

/** Takes a picture and straightens the page in it. */
export async function scanPage(): Promise<Scanned> {
  return straighten(await snapPicture("scan", 1920));
}

/** Saves the page as a one-page PDF in the camera folder. Returns the path. */
export async function savePdf(page: HTMLCanvasElement): Promise<string> {
  const { jsPDF } = await import("jspdf");
  const portrait = page.height >= page.width;
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: portrait ? "portrait" : "landscape" });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const k = Math.min(pw / page.width, ph / page.height);
  const w = page.width * k;
  const h = page.height * k;
  doc.addImage(page.toDataURL("image/jpeg", 0.88), "JPEG", (pw - w) / 2, (ph - h) / 2, w, h);
  return saveBytes(fileName("scan", new Date()), new Uint8Array(doc.output("arraybuffer")));
}

/** Saves the page as a picture (PNG) too, for "Save picture". */
export const savePicture = async (page: HTMLCanvasElement) => saveBytes(fileName("photo", new Date()), await canvasBytes(page));

/** Reads the page's text with the local vision model and saves it as a new note. Returns the text. */
export async function toNotes(page: HTMLCanvasElement, askCloud = false): Promise<{ text: string; error?: string; cloudOffer?: boolean }> {
  const r = await (await import("./showAsk")).askCamera("read", { picture: jpegBase64(page, 0.92), feature: "scan", askCloud });
  if (r.error) return { text: "", error: r.error, cloudOffer: r.cloudOffer };
  const d = new Date();
  const title = `Scan ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  await invoke("note_save", { note: { id: null, title, body: r.answer, items: [], pinned: false } });
  return { text: r.answer };
}

export interface Code {
  format: string;
  text: string;
}

/** Every QR code and barcode in the picture (gap 5: not just the first one). */
export async function readCodes(c: HTMLCanvasElement): Promise<Code[]> {
  const BD = (globalThis as unknown as { BarcodeDetector?: new () => { detect: (s: CanvasImageSource) => Promise<{ format: string; rawValue: string }[]> } }).BarcodeDetector;
  if (BD) {
    try {
      const found = await new BD().detect(c);
      if (found.length) return found.map((f) => ({ format: f.format, text: f.rawValue }));
    } catch {
      // Not on this system: use ZXing below.
    }
  }
  const z = await import("@zxing/library");
  const ctx = c.getContext("2d");
  if (!ctx) return [];
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  const lum = new Uint8ClampedArray(width * height);
  for (let i = 0; i < width * height; i++) lum[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  const hints = new Map();
  hints.set(z.DecodeHintType.TRY_HARDER, true);
  const reader = new z.MultiFormatReader();
  reader.setHints(hints);
  const { decodeAll } = await import("./multiCode");
  // Each region is cut out of the picture and decoded on its own; the reader then looks again around each code.
  const found = decodeAll(width, height, (r) => {
    const sub = new Uint8ClampedArray(r.w * r.h);
    for (let y = 0; y < r.h; y++) sub.set(lum.subarray((r.y + y) * width + r.x, (r.y + y) * width + r.x + r.w), y * r.w);
    try {
      const res = reader.decode(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(sub, r.w, r.h))), hints);
      return { format: z.BarcodeFormat[res.getBarcodeFormat()] ?? "code", text: res.getText(), points: (res.getResultPoints() ?? []).map((p) => ({ x: p.getX(), y: p.getY() })) };
    } catch {
      return null;
    } finally {
      reader.reset();
    }
  });
  return found.map((f) => ({ format: f.format, text: f.text }));
}

/** A link from a QR code may open in the browser; anything else is just text. */
export const isLink = (t: string) => /^https?:\/\/\S+$/i.test(t.trim());
