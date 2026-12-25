// Installs page, Launcher look (owner's pick: Concept 2 in docs/Omnex_Installs_5_Concepts.pdf).
// Pure logic the page draws from: a small adapter over the catalog (missing fields fall back
// sensibly), purpose categories and their counts, search and filters, Recommended-first sorting,
// bundles, the category sheet's open/close state, the downloads queue, progress text and badges.
// Nothing here touches Tauri, so tests/ui runs it directly in Node.
import type { InstallInfo } from "./installCatalog";

export type Purpose = "ai" | "voice" | "dev" | "media";
export type Kind = "app" | "model" | "service";
export type Platform = "windows" | "mac" | "android";
export type TileId = Purpose | "services" | "updates";

/** What installs_status says about one item (src-tauri/src/installs.rs). `update` is optional: a newer version. */
export type Status = {
  id: string;
  installed: boolean | null;
  running: boolean | null;
  version: string | null;
  path: string | null;
  detail: string | null;
  applies: boolean;
  update?: string | null;
};

/** A catalog item with every field the Launcher needs, filled in when the catalog doesn't say. */
export type Item = {
  id: string;
  name: string;
  icon: string;
  tagline: string;
  category: Purpose;
  kind: Kind;
  forTool: string | null;
  rank: number;
  recommended: boolean;
  free: boolean;
  openSource: boolean;
  needsAccount: boolean;
  costsMoney: boolean;
  platforms: Platform[];
  sizeBytes: number | null;
  license: string;
  service: boolean;
  howTo: boolean;
  raw: InstallInfo;
};

export const TILES: { id: TileId; title: string; icon: string }[] = [
  { id: "ai", title: "AI & models", icon: "🤖" },
  { id: "voice", title: "Voice", icon: "🎙" },
  { id: "dev", title: "Coding & Game dev", icon: "💻" },
  { id: "media", title: "Media, Remote & System", icon: "🖥" },
  { id: "services", title: "Running services", icon: "⏻" },
  { id: "updates", title: "Updates", icon: "⬆" },
];
export const tileTitle = (t: TileId) => TILES.find((x) => x.id === t)?.title ?? t;

// ---------- adapter ----------

type Loose = InstallInfo & Partial<{
  kind: Kind; forTool: string; recommendedRank: number; free: boolean; openSource: boolean; needsAccount: boolean;
  costsMoney: boolean; platforms: Platform[]; sizeBytes: number; license: string; howTo: boolean;
}>;

const PURPOSES: Purpose[] = ["ai", "voice", "dev", "media"];
/** Items that sign in to an account, for catalogs that don't say. */
const ACCOUNT_IDS = ["tailscale", "claude-cli", "codex-cli", "gh", "copilot-cli", "vercel", "roblox-studio", "omnex-mobile"];
const PAID_IDS = ["copilot-cli"];
const OPEN_IDS = ["ollama", "git", "node", "godot", "flutter", "rust", "python", "vscode", "audacity", "ffmpeg", "voice-runtime", "voice-kokoro", "voice-kokoro-small", "voice-asr-parakeet", "voice-asr-live", "codex-cli", "gh"];

/** Purpose category: the catalog's own when it's one of the four, else worked out from the older categories. */
export function purposeOf(i: { id: string; category: string; kind?: string }): Purpose {
  if ((PURPOSES as string[]).includes(i.category)) return i.category as Purpose;
  if (/^(voice|whisper|orpheus|snac|chatterbox|kokoro)/.test(i.id)) return "voice";
  if (i.kind === "model") return "ai";
  switch (i.category) {
    case "local": return "ai";
    case "coding": return i.id === "claude-cli" || i.id === "codex-cli" ? "ai" : "dev";
    case "games":
    case "devtools": return "dev";
    default: return "media";
  }
}

const LEVEL_RANK: Record<string, number> = { required: 10, recommended: 20, optional: 50 };

export function toItem(raw: InstallInfo): Item {
  const r = raw as Loose;
  const rank = typeof r.recommendedRank === "number" ? r.recommendedRank : LEVEL_RANK[r.level] ?? 50;
  const costsMoney = r.costsMoney ?? PAID_IDS.includes(r.id);
  const platforms: Platform[] = r.platforms?.length ? r.platforms : r.id === "xcode" ? ["mac"] : r.id === "webview2" ? ["windows"] : r.id === "omnex-mobile" ? ["windows", "mac", "android"] : ["windows", "mac"];
  return {
    id: r.id,
    name: r.name,
    icon: r.icon,
    tagline: r.tagline,
    category: purposeOf(r),
    kind: r.kind ?? (r.service ? "service" : "app"),
    forTool: r.forTool ?? null,
    rank,
    recommended: r.level !== "optional" || rank <= 20,
    free: r.free ?? !costsMoney,
    openSource: r.openSource ?? OPEN_IDS.includes(r.id),
    needsAccount: r.needsAccount ?? ACCOUNT_IDS.includes(r.id),
    costsMoney,
    platforms,
    sizeBytes: typeof r.sizeBytes === "number" ? r.sizeBytes : null,
    license: r.license ?? "",
    service: !!r.service || r.kind === "service",
    howTo: !!r.howTo,
    raw,
  };
}

export function platformOf(userAgent: string): Platform {
  if (/Android/i.test(userAgent)) return "android";
  if (/Mac/i.test(userAgent)) return "mac";
  return "windows";
}

/** Only items for this computer: the catalog's platforms, and detection saying it applies. */
export function forThisComputer(items: Item[], p: Platform, status: Record<string, Status> = {}): Item[] {
  return items.filter((i) => i.platforms.includes(p) && status[i.id]?.applies !== false);
}

// ---------- state of one item ----------

export type ItemState = "running" | "stopped" | "update" | "installed" | "not" | "unknown" | "checking";

export function stateOf(i: Item, s?: Status): ItemState {
  if (!s) return "checking";
  if (s.installed === null) return "unknown";
  if (!s.installed) return "not";
  if (s.update) return "update";
  if (i.service && s.running !== null) return s.running ? "running" : "stopped";
  return "installed";
}
export const isInstalled = (s?: Status) => s?.installed === true;

// ---------- categories ----------

/** A category's items: its own, plus every model file in AI & models (models also show under their tool). */
export function categoryItems(items: Item[], c: Purpose): Item[] {
  return items.filter((i) => i.category === c || (c === "ai" && i.kind === "model"));
}

/** "Models for this" under a tool. */
export function modelsFor(toolId: string, items: Item[]): Item[] {
  return sortRecommended(items.filter((i) => i.kind === "model" && i.forTool === toolId));
}

export function tileCounts(items: Item[], c: Purpose, status: Record<string, Status>): { n: number; installed: number } {
  const list = categoryItems(items, c);
  return { n: list.length, installed: list.filter((i) => isInstalled(status[i.id])).length };
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function updatesOf(items: Item[], status: Record<string, Status>): Item[] {
  return items.filter((i) => isInstalled(status[i.id]) && !!status[i.id]?.update);
}

// ---------- search, filters, sorting ----------

export type Show = "all" | "installed" | "not";
export type SizeBand = "any" | "small" | "medium" | "large";
export type Filters = { q: string; show: Show; freeOnly: boolean; size: SizeBand };
export const NO_FILTERS: Filters = { q: "", show: "all", freeOnly: false, size: "any" };
export const SIZE_BANDS: { id: SizeBand; label: string }[] = [
  { id: "any", label: "Any size" },
  { id: "small", label: "Under 100 MB" },
  { id: "medium", label: "100 MB – 1 GB" },
  { id: "large", label: "Over 1 GB" },
];

export function sizeBand(bytes: number | null): SizeBand | null {
  if (bytes === null) return null;
  return bytes < 100e6 ? "small" : bytes <= 1e9 ? "medium" : "large";
}

export function matchesQuery(i: Item, q: string): boolean {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [i.name, i.tagline, i.raw.about, ...i.raw.unlocks, i.license, tileTitle(i.category), i.kind === "model" ? "model" : ""].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function applyFilters(items: Item[], f: Filters, status: Record<string, Status>): Item[] {
  return items.filter(
    (i) =>
      matchesQuery(i, f.q) &&
      (f.show === "all" || (f.show === "installed") === isInstalled(status[i.id])) &&
      (!f.freeOnly || (i.free && i.openSource && !i.costsMoney)) &&
      (f.size === "any" || sizeBand(i.sizeBytes) === f.size),
  );
}

export const filtering = (f: Filters) => !!f.q.trim() || f.show !== "all" || f.freeOnly || f.size !== "any";

/** Recommended first (lower rank), then by name. */
export function sortRecommended<T extends Pick<Item, "rank" | "name">>(items: T[]): T[] {
  return [...items].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}

export type Sort = "recommended" | "name" | "size";
export function sortItems(items: Item[], s: Sort): Item[] {
  if (s === "name") return [...items].sort((a, b) => a.name.localeCompare(b.name));
  if (s === "size") return [...items].sort((a, b) => (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1) || a.name.localeCompare(b.name));
  return sortRecommended(items);
}

/** 0 when every search word is in the name, else 1: name matches come first. */
export function nameScore(i: Pick<Item, "name">, q: string): number {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.length && words.every((w) => i.name.toLowerCase().includes(w)) ? 0 : 1;
}

/** Search on the home page: results across every category, grouped; name matches first, then Recommended first. */
export function searchGroups(items: Item[], f: Filters, status: Record<string, Status>): { id: Purpose; items: Item[] }[] {
  const hits = applyFilters(items, f, status);
  const order = (list: Item[]) => sortRecommended(list).sort((a, b) => nameScore(a, f.q) - nameScore(b, f.q));
  return PURPOSES.map((id) => ({ id, items: order(hits.filter((i) => i.category === id)) })).filter((g) => g.items.length);
}

// ---------- badges ----------

export type Badge = { text: string; tone: "acc" | "warn" | "muted" };
export function badgesOf(i: Item): Badge[] {
  const b: Badge[] = [];
  if (i.recommended) b.push({ text: "Recommended", tone: "acc" });
  if (i.costsMoney) b.push({ text: "Costs money", tone: "warn" });
  if (i.needsAccount) b.push({ text: "Needs account", tone: "muted" });
  return b;
}

// ---------- sizes, progress and time left ----------

export function fmtBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} TB`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${Math.max(0, Math.round(n))} B`;
}

export function etaText(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "working out time left";
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return `about ${s} s left`;
  const m = Math.round(s / 60);
  if (m < 60) return `about ${m} min left`;
  const h = Math.floor(m / 60);
  return `about ${h} h${m % 60 ? ` ${m % 60} min` : ""} left`;
}

/** A text progress bar: filled and empty blocks, then the percent. */
export function textBar(pct: number, width = 20): string {
  const p = Math.max(0, Math.min(100, pct));
  const full = Math.round((p / 100) * width);
  return `${"█".repeat(full)}${"░".repeat(width - full)} ${Math.round(p)}%`;
}

/** Bytes in a progress line ("Downloaded 1400 of 2300 MB"), else null. */
export function bytesFromLine(line: string): { done: number; total: number } | null {
  const m = line.match(/(\d+(?:\.\d+)?)\s*(?:of|\/)\s*(\d+(?:\.\d+)?)\s*(KB|MB|GB)/i);
  if (!m) return null;
  const k = { kb: 1e3, mb: 1e6, gb: 1e9 }[m[3].toLowerCase() as "kb" | "mb" | "gb"];
  return { done: Number(m[1]) * k, total: Number(m[2]) * k };
}

/** The card's progress line: "1.4 GB of 2.3 GB · 24 MB/s · about 40 s left". */
export function progressText(j: Pick<Job, "pct" | "doneBytes" | "totalBytes" | "speed" | "state" | "line">): string {
  if (j.state === "queued") return "Waiting in the queue";
  if (j.state === "paused") return `Paused at ${Math.round(j.pct)}%`;
  if (j.state === "verifying") return "Checking the official SHA-256…";
  const parts: string[] = [];
  if (j.totalBytes) parts.push(`${fmtBytes(j.doneBytes)} of ${fmtBytes(j.totalBytes)}`);
  if (j.speed > 0) parts.push(`${fmtBytes(j.speed)}/s`);
  parts.push(etaText(timeLeft(j)));
  return parts.join(" · ");
}

/** Seconds left from bytes and speed, else null. */
export function timeLeft(j: Pick<Job, "doneBytes" | "totalBytes" | "speed">): number | null {
  if (!j.totalBytes || j.speed <= 0) return null;
  return Math.max(0, (j.totalBytes - j.doneBytes) / j.speed);
}

// ---------- downloads queue ----------

export type JobState = "queued" | "running" | "verifying" | "paused" | "done" | "failed" | "cancelled";
export type Job = {
  id: string;
  name: string;
  base: string;
  state: JobState;
  pct: number;
  line: string;
  doneBytes: number;
  totalBytes: number | null;
  /** Bytes per second, smoothed. */
  speed: number;
  /** Last progress sample (ms) and bytes then, for speed. */
  at: number;
  verified: boolean;
  /** The SHA-256 check ran during this install. */
  sawVerify: boolean;
  error: string | null;
  /** Omnex's own verified download: Pause and Cancel can stop it part-way (winget installs can't). */
  stoppable: boolean;
  /** Remember the folder for future installs (the install dialog's checkbox). */
  remember: boolean;
};

export type QueueItem = { id: string; name: string; sizeBytes: number | null; stoppable?: boolean };
export type QueueAction =
  | { t: "add"; items: QueueItem[]; base: string; remember?: boolean }
  | { t: "start"; id: string; now: number }
  | { t: "progress"; id: string; stage: string; pct: number | null; line: string; now: number }
  | { t: "done"; id: string }
  | { t: "fail"; id: string; error: string }
  | { t: "pause"; id: string }
  | { t: "resume"; id: string }
  | { t: "cancel"; id: string }
  | { t: "clear" };

const ACTIVE: JobState[] = ["queued", "running", "verifying", "paused"];
export const isActive = (j: Job) => ACTIVE.includes(j.state);
const verifiedLine = (l: string) => /SHA-256/i.test(l) && /(checked|match|verified|passed)/i.test(l);

export function queueReducer(jobs: Job[], a: QueueAction): Job[] {
  const map = (id: string, f: (j: Job) => Job) => jobs.map((j) => (j.id === id ? f(j) : j));
  switch (a.t) {
    case "add": {
      const fresh = a.items
        .filter((it) => !jobs.some((j) => j.id === it.id && isActive(j)))
        .map<Job>((it) => ({ id: it.id, name: it.name, base: a.base, state: "queued", pct: 0, line: "", doneBytes: 0, totalBytes: it.sizeBytes, speed: 0, at: 0, verified: false, sawVerify: false, error: null, stoppable: !!it.stoppable, remember: !!a.remember }));
      // A finished or cancelled job for the same item is replaced by the new one.
      return [...jobs.filter((j) => !fresh.some((f) => f.id === j.id)), ...fresh];
    }
    case "start":
      return map(a.id, (j) => (j.state === "queued" ? { ...j, state: "running", at: a.now, speed: 0, error: null } : j));
    case "progress":
      return map(a.id, (j) => {
        if (j.state !== "running" && j.state !== "verifying") return j;
        const pct = a.pct ?? j.pct;
        const b = bytesFromLine(a.line);
        const total = b?.total ?? j.totalBytes;
        const done = b?.done ?? (total ? (total * pct) / 100 : 0);
        const dt = (a.now - j.at) / 1000;
        const inst = dt > 0.2 && done >= j.doneBytes ? (done - j.doneBytes) / dt : null;
        const speed = inst === null ? j.speed : j.speed ? j.speed * 0.7 + inst * 0.3 : inst;
        const verify = a.stage === "verify";
        return {
          ...j,
          state: verify ? "verifying" : "running",
          pct: Math.max(j.pct, Math.min(100, pct)),
          line: a.line,
          totalBytes: total,
          doneBytes: Math.max(j.doneBytes, done),
          speed: inst === null ? j.speed : speed,
          at: inst === null ? j.at : a.now,
          sawVerify: j.sawVerify || verify,
          verified: j.verified || verifiedLine(a.line),
        };
      });
    case "done":
      return map(a.id, (j) => ({ ...j, state: "done", pct: 100, doneBytes: j.totalBytes ?? j.doneBytes, verified: j.verified || j.sawVerify }));
    case "fail":
      return map(a.id, (j) => (j.state === "paused" || j.state === "cancelled" ? j : { ...j, state: "failed", error: a.error }));
    case "pause":
      return map(a.id, (j) => (j.state === "running" || j.state === "verifying" || j.state === "queued" ? { ...j, state: "paused", speed: 0 } : j));
    case "resume":
      return map(a.id, (j) => (j.state === "paused" ? { ...j, state: "queued" } : j));
    case "cancel":
      return map(a.id, (j) => (isActive(j) ? { ...j, state: "cancelled", speed: 0 } : j));
    case "clear":
      return jobs.filter(isActive);
  }
}

/** The next job to start: the first waiting one, when nothing is running. */
export function nextToStart(jobs: Job[]): Job | null {
  if (jobs.some((j) => j.state === "running" || j.state === "verifying")) return null;
  return jobs.find((j) => j.state === "queued") ?? null;
}

export function queueSummary(jobs: Job[]): { current: Job | null; waiting: number; paused: number; active: number } {
  const current = jobs.find((j) => j.state === "running" || j.state === "verifying") ?? jobs.find((j) => j.state === "paused") ?? null;
  return {
    current,
    waiting: jobs.filter((j) => j.state === "queued").length,
    paused: jobs.filter((j) => j.state === "paused").length,
    active: jobs.filter(isActive).length,
  };
}

/** One bar for a bundle (or the whole queue): bytes done over bytes total for these jobs. */
export function overallPct(jobs: Job[]): number {
  const list = jobs.filter((j) => j.state !== "cancelled");
  if (!list.length) return 0;
  const sized = list.every((j) => j.totalBytes);
  if (sized) {
    const total = list.reduce((a, j) => a + (j.totalBytes ?? 0), 0);
    const done = list.reduce((a, j) => a + (j.state === "done" ? j.totalBytes ?? 0 : j.doneBytes), 0);
    return total ? Math.min(100, (done / total) * 100) : 0;
  }
  return list.reduce((a, j) => a + (j.state === "done" ? 100 : j.pct), 0) / list.length;
}

export type Toast = { key: string; tone: "ok" | "error"; title: string; sub: string; id: string };
export function toastFor(j: Job, sizeBytes: number | null): Toast | null {
  if (j.state === "done") {
    const size = sizeBytes ? fmtBytes(sizeBytes) : "";
    return { key: `${j.id}-done`, id: j.id, tone: "ok", title: `${j.name} installed`, sub: [j.verified ? "Verified ✓ SHA-256 matches" : "", size].filter(Boolean).join(" · ") || `In ${j.base}` };
  }
  if (j.state === "failed") return { key: `${j.id}-fail`, id: j.id, tone: "error", title: `${j.name} didn't install`, sub: j.error ?? "Something went wrong." };
  return null;
}

// ---------- bundles ----------

export type BundleDef = { id: string; name: string; about: string; items: string[] };

export type BundleRow = { item: Item; installed: boolean; ticked: boolean; oneClick: boolean };
export type BundlePlan = { rows: BundleRow[]; toInstall: Item[]; totalBytes: number; unknownSize: number; have: number };

/**
 * What "Install all" does: items not installed yet, still ticked, and installable in one click
 * (`oneClick` false for items with a how-to page or only a maker's page). Items not for this computer are left out.
 */
export function bundlePlan(b: BundleDef, items: Item[], status: Record<string, Status>, unticked: ReadonlySet<string>, oneClick: (i: Item) => boolean = (i) => !i.howTo): BundlePlan {
  const rows = b.items
    .map((id) => items.find((i) => i.id === id))
    .filter((i): i is Item => !!i)
    .map((item) => {
      const installed = isInstalled(status[item.id]);
      return { item, installed, ticked: !installed && !unticked.has(item.id), oneClick: oneClick(item) };
    });
  const toInstall = rows.filter((r) => r.ticked && r.oneClick).map((r) => r.item);
  return {
    rows,
    toInstall,
    totalBytes: toInstall.reduce((a, i) => a + (i.sizeBytes ?? 0), 0),
    unknownSize: toInstall.filter((i) => i.sizeBytes === null).length,
    have: rows.filter((r) => r.installed).length,
  };
}

export function bundleSize(b: BundleDef, items: Item[]): number {
  return b.items.reduce((a, id) => a + (items.find((i) => i.id === id)?.sizeBytes ?? 0), 0);
}

export function toggle(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

// ---------- the category sheet and what Esc closes ----------

export type Overlay = "confirm" | "bundle" | "queue" | "detail";
export type View = { sheet: TileId | null; overlays: Overlay[] };
export type ViewAction = { t: "open"; tile: TileId } | { t: "back" } | { t: "esc" } | { t: "overlay"; o: Overlay } | { t: "close"; o: Overlay };
export const HOME: View = { sheet: null, overlays: [] };

export function viewReducer(v: View, a: ViewAction): View {
  switch (a.t) {
    case "open":
      return { sheet: a.tile, overlays: [] };
    case "back":
      return { sheet: null, overlays: [] };
    case "overlay":
      return { ...v, overlays: [...v.overlays.filter((o) => o !== a.o), a.o] };
    case "close":
      return { ...v, overlays: v.overlays.filter((o) => o !== a.o) };
    case "esc":
      // Esc closes the top layer first: a confirm or dialog, then the queue, then the sheet.
      if (v.overlays.length) return { ...v, overlays: v.overlays.slice(0, -1) };
      return v.sheet ? { ...v, sheet: null } : v;
  }
}

// ---------- running services ----------

/** running_services (src-tauri/src/installs/voicelab.rs). `memoryBytes` is optional. */
export type Service = { key: string; name: string; item: string; port: number; running: boolean; canStart: boolean; canStop: boolean; memoryBytes?: number | null };

export function servicesFor(itemId: string, list: Service[]): Service[] {
  return list.filter((s) => s.item === itemId);
}

export function runningSummary(list: Service[]): { count: number; ports: number[]; memory: number | null } {
  const on = list.filter((s) => s.running);
  const mem = on.filter((s) => typeof s.memoryBytes === "number");
  return { count: on.length, ports: on.map((s) => s.port).sort((a, b) => a - b), memory: mem.length ? mem.reduce((a, s) => a + (s.memoryBytes ?? 0), 0) : null };
}

/** Services that belong to a category's items (the Voice sheet's bar). */
export function servicesInCategory(list: Service[], items: Item[], c: Purpose): Service[] {
  const ids = new Set(categoryItems(items, c).map((i) => i.id));
  return list.filter((s) => ids.has(s.item));
}

/** The home subtitle: "43 items for this computer · 29 installed · 2 updates · 6 services running". */
export function homeSubtitle(items: Item[], status: Record<string, Status>, services: Service[]): string {
  const inst = items.filter((i) => isInstalled(status[i.id])).length;
  const upd = updatesOf(items, status).length;
  const run = services.filter((s) => s.running).length;
  return [`${plural(items.length, "item")} for this computer`, `${inst} installed`, upd ? plural(upd, "update") : "", `${plural(run, "service")} running`].filter(Boolean).join(" · ");
}

/** My setup: installed items, running services first, then Omnex's recommended ones. */
export function mySetup(items: Item[], status: Record<string, Status>, max = 8): Item[] {
  const score = (i: Item) => (status[i.id]?.running ? 0 : status[i.id]?.update ? 1 : i.service ? 2 : 3);
  return items
    .filter((i) => isInstalled(status[i.id]) && i.kind !== "model")
    .sort((a, b) => score(a) - score(b) || a.rank - b.rank || a.name.localeCompare(b.name))
    .slice(0, max);
}
