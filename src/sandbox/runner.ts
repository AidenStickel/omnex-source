// 5.9: Omnex code runner. Runs code an AI wrote, on files you attached, inside a sealed frame:
// served from artifact:// with a policy that blocks all network access, no same-origin rights
// (so no Omnex data or commands), and a time limit enforced by the app (it removes the frame).
//
// Built on its own into public/runner.js by scripts/build-runner.mjs.
// The page talks to Omnex only through postMessage:
//   in:  { type: "run", id, code, files: [{ name, mime, bytes: ArrayBuffer }] }
//   out: { type: "ready" } and { type: "result", id, stdout, tables, charts, files, error, ms }
import * as docx from "docx";
import ExcelJS from "exceljs";
import PptxGenJS from "pptxgenjs";
import { jsPDF } from "jspdf";
import Papa from "papaparse";
import { Chart, registerables } from "chart.js";

Chart.register(...registerables);
Chart.defaults.animation = false;
Chart.defaults.responsive = false;

type InFile = { name: string; mime: string; bytes: ArrayBuffer };
type OutFile = { name: string; mime: string; bytes: ArrayBuffer };
type Table = { title: string; columns: string[]; rows: unknown[][]; total: number };

const MAX_STDOUT = 200_000;
const MAX_FILES = 20;
const MAX_CHARTS = 12;
const MAX_TABLE_ROWS = 200;

const MIME: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pdf: "application/pdf",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  html: "text/html",
  svg: "image/svg+xml",
  png: "image/png",
};

function mimeOf(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return MIME[ext] ?? "application/octet-stream";
}

function show(v: unknown): string {
  if (typeof v === "string") return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try {
    return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);
  } catch {
    return String(v);
  }
}

async function toBytes(data: unknown): Promise<ArrayBuffer> {
  if (typeof data === "string") return new TextEncoder().encode(data).buffer as ArrayBuffer;
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  if (data instanceof Blob) return await data.arrayBuffer();
  if (data && typeof data === "object") return new TextEncoder().encode(show(data)).buffer as ArrayBuffer;
  throw new Error("save(name, data): data must be text, bytes, a Blob or an object.");
}

/** Wraps an attached file with easy readers. */
function wrap(f: InFile) {
  const bytes = new Uint8Array(f.bytes);
  return {
    name: f.name,
    mime: f.mime,
    size: bytes.length,
    bytes,
    text: () => new TextDecoder().decode(bytes),
    /** CSV/TSV rows as objects (first row = headers), numbers converted. */
    csv: () => Papa.parse(new TextDecoder().decode(bytes), { header: true, dynamicTyping: true, skipEmptyLines: true }).data as Record<string, unknown>[],
    json: () => JSON.parse(new TextDecoder().decode(bytes)),
    /** An ExcelJS workbook (xlsx). */
    excel: async () => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(f.bytes);
      return wb;
    },
    /** Rows of the first (or named) sheet as objects, first row = headers. */
    sheet: async (name?: string) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(f.bytes);
      const ws = name ? wb.getWorksheet(name) : wb.worksheets[0];
      if (!ws) throw new Error(`No sheet ${name ?? ""} in ${f.name}`);
      const rows: Record<string, unknown>[] = [];
      let headers: string[] = [];
      ws.eachRow((row, i) => {
        const vals = (row.values as unknown[]).slice(1).map((v) => (v && typeof v === "object" && "result" in (v as object) ? (v as { result: unknown }).result : v));
        if (i === 1) headers = vals.map((v, j) => String(v ?? `col${j + 1}`));
        else rows.push(Object.fromEntries(headers.map((h, j) => [h, vals[j] ?? null])));
      });
      return rows;
    },
  };
}

function lockDown() {
  // The frame's policy already blocks the network; these make the intent plain to the code too.
  const no = () => {
    throw new Error("The Omnex code runner has no internet access.");
  };
  for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "Worker", "SharedWorker"]) {
    try {
      Object.defineProperty(window, k, { value: no, configurable: false, writable: false });
    } catch {
      /* already locked */
    }
  }
  try {
    Object.defineProperty(navigator, "sendBeacon", { value: no });
  } catch {
    /* not present */
  }
}

async function run(code: string, inFiles: InFile[]) {
  const started = performance.now();
  let stdout = "";
  const tables: Table[] = [];
  const charts: ArrayBuffer[] = [];
  const outFiles: OutFile[] = [];
  const print = (...a: unknown[]) => {
    if (stdout.length < MAX_STDOUT) stdout += a.map(show).join(" ") + "\n";
  };
  const api = {
    files: inFiles.map(wrap),
    print,
    console: { log: print, info: print, warn: print, error: print },
    /** Shows rows (objects or arrays) as a table in the chat. */
    table: (rows: unknown[], title = "") => {
      const list = Array.isArray(rows) ? rows : [];
      const first = list[0];
      const columns = first && typeof first === "object" && !Array.isArray(first) ? Object.keys(first as object) : Array.isArray(first) ? (first as unknown[]).map((_, i) => `${i + 1}`) : ["value"];
      const asRow = (r: unknown) => (Array.isArray(r) ? r : r && typeof r === "object" ? columns.map((c) => (r as Record<string, unknown>)[c]) : [r]);
      tables.push({ title, columns, rows: list.slice(0, MAX_TABLE_ROWS).map(asRow), total: list.length });
    },
    /** Draws a Chart.js chart (same config as `new Chart`) and shows it in the chat. Returns PNG bytes. */
    chart: async (config: Record<string, unknown>, size: { width?: number; height?: number } = {}) => {
      if (charts.length >= MAX_CHARTS) throw new Error(`At most ${MAX_CHARTS} charts per run.`);
      const canvas = document.createElement("canvas");
      canvas.width = size.width ?? 900;
      canvas.height = size.height ?? 500;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const c = new Chart(ctx, { ...(config as object), options: { ...((config.options as object) ?? {}), animation: false, responsive: false, devicePixelRatio: 1 } } as never);
      c.draw();
      const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Chart could not be drawn."))), "image/png"));
      c.destroy();
      const bytes = await blob.arrayBuffer();
      charts.push(bytes);
      return new Uint8Array(bytes.slice(0));
    },
    /** Saves a file for you to download (Word, Excel, PowerPoint, PDF, CSV, images...). */
    save: async (name: string, data: unknown) => {
      if (outFiles.length >= MAX_FILES) throw new Error(`At most ${MAX_FILES} files per run.`);
      const clean = String(name || "file").replace(/[\\/:*?"<>|]/g, "_").slice(0, 120);
      outFiles.push({ name: clean, mime: mimeOf(clean), bytes: await toBytes(data) });
      return clean;
    },
    docx,
    ExcelJS,
    PptxGenJS,
    jsPDF,
    Papa,
    Chart,
  };
  const names = Object.keys(api);
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (...a: string[]) => (...v: unknown[]) => Promise<unknown>;
  let error: string | null = null;
  try {
    const fn = new AsyncFunction(...names, `"use strict";\n${code}`);
    const ret = await fn(...names.map((n) => (api as Record<string, unknown>)[n]));
    if (ret !== undefined) print(ret);
  } catch (e) {
    error = e instanceof Error ? `${e.name}: ${e.message}` : show(e);
  }
  return { stdout, tables, charts, files: outFiles, error, ms: Math.round(performance.now() - started) };
}

lockDown();
window.addEventListener("message", (e: MessageEvent) => {
  const d = e.data as { type?: string; id?: string; code?: string; files?: InFile[] };
  if (d?.type !== "run" || typeof d.code !== "string") return;
  void run(d.code, Array.isArray(d.files) ? d.files : []).then((r) => {
    const transfer = [...r.charts, ...r.files.map((f) => f.bytes)];
    (e.source as Window | null)?.postMessage({ type: "result", id: d.id, ...r }, { targetOrigin: "*", transfer });
  });
});
window.parent.postMessage({ type: "ready" }, "*");
