// System Health (Pill Tabs phase 2, P2-E): the example's four stat tiles and the low-disk line, built from what
// Omnex already reads (hw_now for the GPU, graphics memory and RAM; drives for the disks).
import type { Hw } from "../../lib/pillHome";
import type { DriveInfo } from "../../lib/stats";

export interface Tile { key: string; icon: string; label: string; value: string; pct: number; sub: string; warn: boolean }

/** Below this much free space the system disk warns and the clean-up line shows. */
export const LOW_DISK_BYTES = 20 * 1024 ** 3;
const GB = 1024 ** 3;
const clamp = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));
export const gb = (bytes: number) => `${Math.round(bytes / GB)} GB`;
/** "C:\\" → "C:", "/" stays "/". */
export const driveName = (d: Pick<DriveInfo, "mountPoint">) => d.mountPoint.replace(/[\\/]+$/, "") || "/";

/** The disk Windows (or macOS) runs from: C:, else /, else the first one. */
export function systemDrive(drives: DriveInfo[]): DriveInfo | null {
  return drives.find((d) => /^c:/i.test(d.mountPoint)) ?? drives.find((d) => d.mountPoint === "/") ?? drives[0] ?? null;
}

/** GPU, graphics memory, RAM and the system disk; CPU stands in when the graphics card can't be read. */
export function healthTiles(hw: Hw | null, drives: DriveInfo[]): Tile[] {
  const out: Tile[] = [];
  const gpu = hw?.gpus?.[0];
  if (gpu && (gpu.heatC != null || gpu.load != null)) {
    const heat = gpu.heatC;
    out.push({ key: "gpu", icon: "temp", label: "GPU", value: heat != null ? `${Math.round(heat)} °C` : `${Math.round(gpu.load ?? 0)}%`, pct: clamp(heat ?? gpu.load ?? 0), sub: gpu.name, warn: (heat ?? 0) > 85 || (gpu.load ?? 0) > 95 });
  } else if (hw) {
    out.push({ key: "cpu", icon: "cpu", label: "CPU", value: hw.cpuTempC != null ? `${Math.round(hw.cpuTempC)} °C` : `${Math.round(hw.cpu)}%`, pct: clamp(hw.cpu), sub: hw.cpuTempC != null ? `${Math.round(hw.cpu)}% busy` : "busy", warn: hw.cpu > 90 });
  }
  if (gpu?.usedMb != null && gpu.totalMb) {
    const pct = (gpu.usedMb / gpu.totalMb) * 100;
    out.push({ key: "vram", icon: "cpu", label: "VRAM", value: `${(gpu.usedMb / 1024).toFixed(1)} / ${Math.round(gpu.totalMb / 1024)} GB`, pct: clamp(pct), sub: "Graphics memory", warn: pct > 90 });
  }
  if (hw && hw.memTotal > 0) {
    const pct = (hw.memUsed / hw.memTotal) * 100;
    out.push({ key: "ram", icon: "layers", label: "RAM", value: `${Math.round(hw.memUsed / GB)} / ${Math.round(hw.memTotal / GB)} GB`, pct: clamp(pct), sub: pct > 90 ? "Almost full" : "fine", warn: pct > 90 });
  }
  const d = systemDrive(drives);
  if (d && d.totalBytes > 0) {
    const pct = (d.usedBytes / d.totalBytes) * 100;
    const low = d.availableBytes < LOW_DISK_BYTES || pct > 95;
    out.push({ key: "disk", icon: "disk", label: `Disk ${driveName(d)}`, value: `${gb(d.availableBytes)} free`, pct: clamp(pct), sub: low ? "Clean up" : `of ${gb(d.totalBytes)}`, warn: low });
  }
  return out;
}

/** The clean-up line: the system disk is low on space. */
export function lowDisk(drives: DriveInfo[]): { drive: string; free: string } | null {
  const d = systemDrive(drives);
  if (!d || d.totalBytes <= 0 || d.availableBytes >= LOW_DISK_BYTES) return null;
  return { drive: driveName(d), free: gb(d.availableBytes) };
}
