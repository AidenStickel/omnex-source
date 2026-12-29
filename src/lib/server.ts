// 5.11 Server page: types and calls for Docker, Tailscale, backups and tracking (src-tauri/src/server/).
import { Channel, invoke } from "@tauri-apps/api/core";
import { NAVIGATE } from "./api";

export const SERVER_CHANGED = "omnex://server-changed";
export const SERVER_SAMPLE = "omnex://server-sample";
export const SERVER_LOGIN_DONE = "omnex://server-login";
/** Switch the Server page to a tab: window.dispatchEvent(new CustomEvent(SERVER_TAB_EVENT, { detail: "docker" })). */
export const SERVER_TAB_EVENT = "omnex:server-tab";

export type ServerTab = "overview" | "docker" | "tailscale" | "sync" | "devices" | "backups" | "tracking";

/** Opens the Server page on a tab (from Settings, the Inbox, the watchdog banner…). */
export function openServer(tab: ServerTab = "overview") {
  try {
    localStorage.setItem("omnex.serverTab", tab);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "server" }));
  window.setTimeout(() => window.dispatchEvent(new CustomEvent(SERVER_TAB_EVENT, { detail: tab })), 0);
}

export interface Alert { level: "bad" | "warn" | "info"; title: string; detail: string; tab: ServerTab; fix: string | null }
export interface Incident { key: string; title: string; detail: string; startedAt: number; resolvedAt: number | null }
export interface Overview {
  at: number;
  hosts: boolean;
  sync: { url: string; reachable: boolean | null; latencyMs: number | null; tailnet: boolean; localGateway: boolean };
  docker: { installed: boolean; engineRunning: boolean; containers: number; running: number; unhealthy: string[]; stopped: string[]; project: string | null };
  tailscale: { installed: boolean; state: string; connected: boolean; name: string | null; dnsName: string | null; peersOnline: number; peers: number; health: string[]; serveOn: boolean | null; unsafeFunnel: boolean };
  link: { host: boolean; running: boolean; port: number | null; serverPc: string | null };
  backups: { found: boolean; count: number; lastAt: number | null; scheduled: boolean };
  alerts: Alert[];
  incidents: Incident[];
}

export interface HubAuth { signedIn: boolean; username: string | null; plan: string | null }
export interface DiskUse { kind: string; count: string; active: string; size: string; reclaimable: string }
export interface DockerInfo {
  installed: boolean; cliPath: string | null; desktopInstalled: boolean; engineRunning: boolean; clientVersion: string | null; engineVersion: string | null;
  context: string | null; desktopStatus: string | null; autoStart: boolean; licenseAccepted: boolean; licenseUrl: string; hub: HubAuth | null; disk: DiskUse[]; canInstall: boolean;
}
export interface Container { id: string; name: string; image: string; state: string; status: string; health: string | null; ports: string[]; project: string | null; service: string | null; created: string; runningFor: string }
export interface Stat { id: string; name: string; cpuPct: number; memBytes: number; memLimit: number; memPct: number; netRx: number; netTx: number; blockRead: number; blockWrite: number; pids: number }
export interface Inspect { id: string; name: string; image: string; created: string; startedAt: string; finishedAt: string; state: string; exitCode: number; restartCount: number; restartPolicy: string; health: string | null; healthLog: string[]; mounts: string[]; ports: string[]; networks: string[]; envCount: number }
export interface Image { id: string; repository: string; tag: string; size: string; sizeBytes: number; created: string; containers: number; reference: string }
export interface Volume { name: string; driver: string; project: string | null }
export interface ComposeProject { name: string; status: string; running: number; total: number; configFiles: string[]; omnex: boolean }
export interface LoginLink { url: string; code: string | null; done: boolean }
export interface Progress { stage: string; pct: number | null; line: string }

export interface TsNode {
  id: string; name: string; dnsName: string; ips: string[]; os: string; online: boolean; lastSeen: string | null; exitNode: boolean; exitNodeOption: boolean;
  active: boolean; relay: string; direct: boolean; rxBytes: number; txBytes: number; user: string | null; keyExpiry: string | null;
}
export interface TsStatus {
  installed: boolean; version: string | null; backendState: string; connected: boolean; needsLogin: boolean; authUrl: string | null; tailnet: string | null;
  magicDnsSuffix: string | null; magicDns: boolean; me: TsNode | null; peers: TsNode[]; health: string[]; exitNode: string | null; certDomains: string[]; user: string | null;
}
export interface ServeEntry { host: string; port: number; path: string; target: string; funnel: boolean }
export interface ServeStatus { entries: ServeEntry[]; syncShared: boolean; unsafeFunnel: boolean }
export interface TsProfile { id: string; tailnet: string; account: string; current: boolean }
export interface PingResult { repliesMs: number[]; via: string | null; direct: boolean; text: string }

export interface BackupItem { stamp: string; at: number; dbBytes: number; filesBytes: number | null }
export interface BackupsInfo { dir: string | null; items: BackupItem[]; lastAt: number | null; totalBytes: number; schedule: { on: boolean; nextRun: string | null; lastRun: string | null; lastResult: string | null }; copyTo: string | null; canRun: boolean; log: string[]; lastFailed?: string | null }

export interface ContainerSample { name: string; state: string; status: string; health: string | null; omnex: boolean; cpuPct: number; memBytes: number }
export interface Snapshot {
  at: number; hosts: boolean; hostCpu: number; memUsed: number; memTotal: number; hostUptimeSecs: number; disks: { mount: string; usedPct: number; freeBytes: number }[];
  syncUrl: string; syncUp: boolean | null; latencyMs: number | null; engine: boolean | null; containers: ContainerSample[]; tailscale: boolean | null; backupAgeH: number | null;
}
export interface TrackingInfo { enabled: boolean; everySecs: number; last: Snapshot | null; open: Incident[]; history: Incident[] }
export interface Point { ts: number; value: number }

/** Runs a command that streams output lines; each line goes to `onLine`. */
function streamed<T>(cmd: string, args: Record<string, unknown>, onLine: (l: string) => void): Promise<T> {
  const ch = new Channel<string>();
  ch.onmessage = onLine;
  return invoke<T>(cmd, { ...args, onLine: ch });
}

export const server = {
  overview: () => invoke<Overview>("server_overview"),
  fix: (fix: string) => invoke("watchdog_fix", { fix }),
  // Docker
  dockerInfo: () => invoke<DockerInfo>("docker_info"),
  containers: () => invoke<Container[]>("docker_containers"),
  stats: () => invoke<Stat[]>("docker_stats"),
  inspect: (id: string) => invoke<Inspect>("docker_inspect", { id }),
  containerAction: (id: string, action: "start" | "stop" | "restart" | "remove") => invoke<void>("docker_container_action", { id, action }),
  logs: (id: string, onLine: (l: string) => void, tail = 300) => {
    const ch = new Channel<string>();
    ch.onmessage = onLine;
    return invoke<void>("docker_logs", { id, tail, onLine: ch });
  },
  logsStop: (id: string) => invoke<void>("docker_logs_stop", { id }),
  images: () => invoke<Image[]>("docker_images"),
  imageAction: (reference: string, action: "pull" | "remove", onLine: (l: string) => void) => streamed<void>("docker_image_action", { reference, action }, onLine),
  volumes: () => invoke<Volume[]>("docker_volumes"),
  compose: () => invoke<ComposeProject[]>("docker_compose_list"),
  composeAction: (name: string, action: "up" | "down" | "restart" | "update", onLine: (l: string) => void) => streamed<void>("docker_compose_action", { name, action }, onLine),
  engine: (action: "start" | "stop" | "restart") => invoke<void>("docker_engine", { action }),
  autoStart: (enabled: boolean) => invoke("docker_app_set_autostart", { enabled }),
  hubLogin: (username: string, token: string) => invoke<void>("docker_hub_login", { username, token }),
  hubLoginWeb: () => invoke<LoginLink>("docker_hub_login_web"),
  hubLogout: () => invoke<void>("docker_hub_logout"),
  acceptLicense: () => invoke<void>("docker_license_accept"),
  /** `location`: base folder chosen in the Installs dialog (winget only; some installers ignore it). */
  install: (id: "docker" | "tailscale", onProgress: (p: Progress) => void, location?: string) => {
    const ch = new Channel<Progress>();
    ch.onmessage = onProgress;
    return invoke<void>("server_install", { id, location: location ?? null, onProgress: ch });
  },
  // Tailscale
  ts: () => invoke<TsStatus>("ts_status"),
  serve: () => invoke<ServeStatus>("ts_serve_status"),
  profiles: () => invoke<TsProfile[]>("ts_profiles"),
  ping: (peer: string) => invoke<PingResult>("ts_ping", { peer }),
  tsLogin: () => invoke<LoginLink>("ts_login"),
  loginCancel: () => invoke<void>("ts_login_cancel"),
  tsLogout: () => invoke<void>("ts_logout"),
  tsSwitch: (id: string) => invoke<void>("ts_switch", { id }),
  tsConnect: (on: boolean) => invoke<void>("ts_connect", { on }),
  exitNode: (node: string | null) => invoke<void>("ts_exit_node", { node }),
  serveSet: (on: boolean) => invoke<void>("ts_serve_set", { on }),
  funnelSet: (target: string | null) => invoke<string | null>("ts_funnel_set", { target }),
  tsAdmin: (url?: string) => invoke<void>("ts_open_admin", { url: url ?? null }),
  // Backups
  backups: () => invoke<BackupsInfo>("server_backups"),
  backupNow: (onLine: (l: string) => void) => streamed<void>("server_backup_now", {}, onLine),
  backupSchedule: (on: boolean) => invoke<void>("server_backup_schedule", { on }),
  backupOpen: () => invoke<void>("server_backup_open"),
  selfhostPick: (clear = false) => invoke<string | null>("server_selfhost_pick", { clear }),
  copyPick: (clear = false) => invoke<string | null>("server_backup_copy_pick", { clear }),
  // Tracking
  tracking: (fresh = false) => invoke<TrackingInfo>("server_tracking", { fresh }),
  trackingSet: (enabled: boolean) => invoke<void>("server_tracking_set", { enabled }),
  incidentsClear: () => invoke<void>("server_incidents_clear"),
  series: (metric: string, account: string, rangeMs: number, stepMs: number, agg = "avg") => {
    const now = Date.now();
    return invoke<Point[]>("metrics_series", { q: { metric, ai: "server", account, from: now - rangeMs, to: now + 1, stepMs, agg } });
  },
};

export const fmtBytes = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(0)} MB` : b >= 1e3 ? `${(b / 1e3).toFixed(0)} kB` : `${Math.round(b)} B`);
export const fmtMiB = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GiB` : `${(b / 1024 ** 2).toFixed(0)} MiB`);
export function ago(ms: number | null | undefined): string {
  if (!ms) return "never";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} days ago`;
}
export function duration(secs: number): string {
  const d = Math.floor(secs / 86_400);
  const h = Math.floor((secs % 86_400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
