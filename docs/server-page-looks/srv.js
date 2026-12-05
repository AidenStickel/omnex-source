// Server page looks: server icons, mock data and shared pieces (health, containers, devices, charts).
// Mock data only: profile "Alex", devices Alex-PC / Alex's MacBook / Pixel 9 / Alex-Laptop,
// Tailscale addresses inside 100.64.0.0/10, a made-up tailnet name. No real hosts, emails or keys.
(() => {
  const { P, RAW, I, esc, cls, btn, ib, chip, tag, meter, toggle, prop, spark } = K;

  // ---- icons for the server page ----
  Object.assign(RAW, {
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    database: '<ellipse cx="12" cy="5.5" rx="8" ry="2.8"/><path d="M4 5.5v13c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8v-13M4 12c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8"/>',
    stack: '<rect x="4" y="3.5" width="16" height="5" rx="1.2"/><rect x="4" y="10" width="16" height="5" rx="1.2"/><rect x="4" y="16.5" width="16" height="4" rx="1.2"/>',
    power: '<path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>',
    logs: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
    tailscale: '<g fill="currentColor" stroke="none"><circle cx="5" cy="5" r="2.1" opacity=".35"/><circle cx="12" cy="5" r="2.1" opacity=".35"/><circle cx="19" cy="5" r="2.1" opacity=".35"/><circle cx="5" cy="12" r="2.1"/><circle cx="12" cy="12" r="2.1"/><circle cx="19" cy="12" r="2.1"/><circle cx="5" cy="19" r="2.1" opacity=".35"/><circle cx="12" cy="19" r="2.1"/><circle cx="19" cy="19" r="2.1" opacity=".35"/></g>',
    docker: '<path d="M2.5 12.5h16c1.1 0 1.9-.6 2.3-1.4.6.2 1.2.2 1.7-.1-.4 4.9-4.3 8.5-10.5 8.5-5.1 0-8.4-2.6-9.5-7z"/><path d="M5 12.5V10h3v2.5M8 12.5V10h3v2.5M11 12.5V10h3v2.5M8 10V7.5h3V10M11 10V7.5h3V10"/>',
    cpu: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
    memory: '<rect x="3" y="7" width="18" height="10" rx="1.5"/><path d="M7.5 10.5v3M12 10.5v3M16.5 10.5v3M6 17v3M18 17v3"/>',
    backup: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3 4v5h5"/><path d="M12 8v4l3 2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
    route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    restart: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    signal: '<path d="M5 20v-3M10 20v-7M15 20V9M20 20V5"/>',
    okc: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.5 9.5"/>',
    warnc: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
    offc: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    infoc: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    caretR: '<path d="M10 7l5 5-5 5"/>',
    caretD: '<path d="M7 10l5 5 5-5"/>',
    kit: '<path d="M4 8h16v12H4z"/><path d="M9 8V5h6v3M12 12v5M9.5 14.5L12 17l2.5-2.5"/>',
    mac: '<rect x="4" y="5" width="16" height="10" rx="1.5"/><path d="M2 19h20"/>',
    pc: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M9 20h6M12 16v4"/>',
    hub: '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M6.5 6.5l3.4 3.4M17.5 6.5l-3.4 3.4M6.5 17.5l3.4-3.4M17.5 17.5l-3.4-3.4"/>',
  });

  // ---- mock data ----
  const HOST = { name: "Alex-PC", os: "Windows 11", up: "12 d 4 h", ip: "100.101.12.34", dns: "alex-pc.tailnet-demo.ts.net", ts: "1.96.2", docker: "27.3.1", url: "https://alex-pc.tailnet-demo.ts.net" };
  const C = (name, image, tone, status, health, ports, cpu, mem, up) => ({ name, image, tone, status, health, ports, cpu, mem, up });
  const CONTAINERS = [
    C("supabase-db", "postgres 15.8", "ok", "Running", "Healthy", "5432", 3.1, 412, "12 d"),
    C("supabase-kong", "kong 2.8", "ok", "Running", "Healthy", "8000", 0.6, 142, "12 d"),
    C("supabase-auth", "gotrue 2.170", "ok", "Running", "Healthy", "", 0.4, 38, "12 d"),
    C("supabase-rest", "postgrest 12.2", "ok", "Running", "Healthy", "", 0.2, 22, "12 d"),
    C("supabase-realtime", "realtime 2.34", "ok", "Running", "Healthy", "", 1.2, 168, "12 d"),
    C("supabase-storage", "storage-api 1.19", "ok", "Running", "Healthy", "", 0.3, 96, "12 d"),
    C("supabase-studio", "studio 2026.11", "ok", "Running", "Healthy", "3000", 0.8, 188, "12 d"),
    C("supabase-meta", "postgres-meta 0.86", "ok", "Running", "Healthy", "", 0.1, 64, "12 d"),
    C("supabase-imgproxy", "imgproxy 3.8", "ok", "Running", "Healthy", "", 0.0, 31, "12 d"),
    C("supabase-analytics", "logflare 1.12", "warn", "Restarting", "Unhealthy", "4000", 6.4, 520, "9 min"),
    C("supabase-vector", "vector 0.28", "ok", "Running", "Healthy", "", 0.3, 41, "12 d"),
    C("supabase-pooler", "supavisor 2.4", "ok", "Running", "Healthy", "6543", 0.5, 58, "12 d"),
    C("omnex-ntfy", "ntfy 2.11", "ok", "Running", "Healthy", "8090", 0.1, 18, "12 d"),
  ];
  const DOCKER = { cpu: "14%", mem: "1.8 GB", images: 14, imagesSize: "6.8 GB", updates: 3, volumes: 6, volumesSize: "3.2 GB", hub: "alex" };
  const IMAGES = [
    ["supabase/postgres", "15.8", "1.4 GB", ""], ["supabase/studio", "2026.11", "820 MB", "2026.12"], ["supabase/realtime", "2.34", "310 MB", "2.35"],
    ["supabase/storage-api", "1.19", "290 MB", "1.20"], ["supabase/logflare", "1.12", "640 MB", ""], ["kong", "2.8", "150 MB", ""],
  ];
  const VOLUMES = [["db-data", "2.4 GB", "supabase-db"], ["storage-data", "640 MB", "supabase-storage"], ["analytics-data", "96 MB", "supabase-analytics"], ["ntfy-cache", "12 MB", "omnex-ntfy"]];
  const PEERS = [
    { name: "Alex-PC", icon: "pc", me: true, os: "Windows 11", ip: "100.101.12.34", dns: "alex-pc", on: true, conn: "This device", seen: "Now" },
    { name: "Alex's MacBook", icon: "mac", os: "macOS 15", ip: "100.88.40.7", dns: "alex-macbook", on: true, conn: "Direct", lat: "4 ms", seen: "Now", key: "In 142 days" },
    { name: "Pixel 9", icon: "phone", os: "Android 16", ip: "100.72.15.90", dns: "pixel-9", on: true, conn: "Relay", lat: "38 ms", seen: "Now", key: "In 98 days" },
    { name: "Alex-Laptop", icon: "laptop", os: "Windows 11", ip: "100.115.3.21", dns: "alex-laptop", on: false, conn: "Offline", seen: "2 days ago", key: "In 61 days" },
  ];
  const HEALTH = [
    { k: "sync", icon: "cloud", name: "Sync server", tone: "ok", label: "Reachable", value: "18 ms", note: "From this PC · phone 42 ms" },
    { k: "docker", icon: "docker", name: "Containers", tone: "warn", label: "1 restarting", value: "12 / 13", note: "Healthy in Omnex self-host" },
    { k: "ts", icon: "tailscale", name: "Tailscale", tone: "ok", label: "Connected", value: "3 / 4", note: "Devices online" },
    { k: "link", icon: "phone", name: "Phone link host", tone: "ok", label: "On", value: "2 linked", note: "Pixel 9 and Alex's MacBook" },
    { k: "backup", icon: "backup", name: "Last backup", tone: "ok", label: "Done", value: "3:00 AM", note: "Today · 412 MB · next 3:00 AM" },
    { k: "alerts", icon: "bell", name: "Alerts", tone: "warn", label: "1 warning", value: "2", note: "1 warning · 1 update" },
  ];
  const ALERTS = [
    { tone: "warn", icon: "warnc", t: "supabase-analytics keeps restarting", d: "Restarted 3 times in 9 minutes. Its logs say it can't reach the database in time.", acts: ["View logs", "Restart"] },
    { tone: "accent", icon: "infoc", t: "3 image updates are ready", d: "supabase-studio, supabase-realtime and supabase-storage.", acts: ["Review"] },
  ];
  const INCIDENTS = [
    { tone: "warn", icon: "warnc", when: "Today · 9:12 AM", t: "supabase-analytics restarting", d: "Open · started 9 min ago", tag: ["Open", "warn"] },
    { tone: "ok", icon: "okc", when: "Dec 2 · 11:40 PM", t: "Sync server unreachable for 3 min", d: "Tailscale reconnected on its own", tag: ["Resolved", "ok"] },
    { tone: "muted", icon: "okc", when: "Nov 28 · 3:14 AM", t: "Nightly backup took 14 min", d: "Disk was busy with a Windows update", tag: ["Resolved", "muted"] },
    { tone: "muted", icon: "okc", when: "Nov 25 · 8:05 PM", t: "Docker Engine updated to 27.3.1", d: "All 13 containers back in 40 s", tag: ["Resolved", "muted"] },
  ];
  const BACKUP = { last: "Today, 3:00 AM", size: "412 MB", took: "2 min 10 s", next: "Tonight, 3:00 AM", kept: "14 backups · 5.6 GB", folder: "D:\\Omnex\\backups" };
  const LINK = {
    devices: [["Pixel 9", "phone", "Active now"], ["Alex's MacBook", "mac", "Synced 1 min ago"]],
    sessions: [["5.10 coding cockpit build", "run", "Running"], ["Phone AI download screen", "need", "Needs you"]],
  };
  const SYNC = { url: HOST.url, lat: "18 ms", last: "8 s ago", db: "2.4 GB", schema: "Omnex 5.10", accounts: "1 (Alex)" };
  const SERIES = {
    cpu: [12, 11, 10, 34, 28, 12, 10, 11, 13, 15, 18, 16, 14, 15, 17, 19, 16, 15, 14, 16, 18, 17, 19, 18],
    mem: [8.9, 8.9, 8.8, 9.6, 9.5, 9.0, 9.0, 9.1, 9.2, 9.2, 9.3, 9.3, 9.2, 9.3, 9.3, 9.4, 9.4, 9.3, 9.3, 9.4, 9.4, 9.4, 9.5, 9.4],
    lat: [18, 17, 19, 18, 22, 18, 17, 18, 19, 20, 18, 17, 18, 19, 18, 17, 18, 18, 19, 18, 17, 18, 18, 18],
    acpu: [2.1, 2.4, 3.0, 5.8, 1.2, 0.4, 6.9, 7.2, 1.1, 0.3, 6.4, 7.8, 0.9, 0.2, 6.1, 6.6, 1.0, 0.4, 6.8, 7.1, 1.3, 0.5, 6.2, 6.4],
    amem: [140, 210, 330, 470, 120, 90, 300, 480, 150, 95, 320, 505, 160, 100, 310, 498, 155, 98, 330, 512, 170, 110, 340, 520],
    disk: 21,
  };
  const seeded = (base, seed, n = 24, spread = 0.6) => Array.from({ length: n }, (_, i) => { const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453; return Math.max(0.02, base * (1 - spread / 2 + spread * (x - Math.floor(x)))); });
  const XL = ["12 AM", "6 AM", "12 PM", "6 PM", "Now"];
  const LOGS = [
    ["09:21:04", "info", "Starting Logflare 1.12"],
    ["09:21:05", "info", "Connecting to supabase-db:5432"],
    ["09:21:15", "warn", "Database not ready, retrying in 10 s (attempt 3 of 3)"],
    ["09:21:25", "error", "Could not reach supabase-db after 3 attempts"],
    ["09:21:25", "info", "Exited with code 1. Docker restarts it (restart 3)"],
    ["09:21:31", "info", "Starting Logflare 1.12"],
    ["09:21:32", "info", "Connecting to supabase-db:5432"],
    ["09:21:42", "warn", "Database not ready, retrying in 10 s (attempt 1 of 3)"],
    ["09:21:52", "warn", "Database not ready, retrying in 10 s (attempt 2 of 3)"],
    ["09:22:02", "info", "Database ready after 30 s"],
    ["09:22:03", "info", "Ingest pipeline started on port 4000"],
    ["09:22:05", "info", "Health check passed (1 of 3)"],
  ];

  // ---- small server pieces ----
  const TONE_ICON = { ok: "okc", warn: "warnc", bad: "fail", muted: "offc", accent: "infoc", teal: "okc" };
  const stag = (tone, label, o = {}) => `<span class="${cls("tag", "t-" + tone, o.cls)}">${I(o.icon ?? TONE_ICON[tone] ?? "offc", 12, 2)}${esc(label)}</span>`;
  const sico = (tone, s = 16) => `<span class="sico c-${tone}">${I(TONE_ICON[tone] ?? "offc", s, 1.9)}</span>`;
  const tile = (icon, o = {}) => `<span class="${cls("itile", o.tone && "it-" + o.tone, o.cls)}" style="width:${o.s ?? 32}px;height:${o.s ?? 32}px">${I(icon, o.i ?? 16)}</span>`;
  const mb = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + " GB" : v + " MB");
  const cpuCell = (v, w = 64) => `<span class="cpuc">${meter(Math.max(2, (v / 8) * 100), v > 5 ? "warn" : "accent", { cls: "mini" })}<b>${v.toFixed(1)}%</b></span>`.replace('class="meter mini"', `class="meter mini" style="width:${w}px"`);
  const portChip = (p) => (p ? `<span class="port mono">${esc(p)}</span>` : `<span class="c-dim">–</span>`);
  const copyv = (v, o = {}) => `<span class="${cls("copyv", o.mono !== false && "mono")}">${esc(v)}${I("copy", 12)}</span>`;

  // Sparkline on a fixed scale (0..max), so small values stay small.
  const spk = (vals, o = {}) => { const w = o.w ?? 120, h = o.h ?? 28, max = o.max ?? Math.max(...vals); const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - 2 - Math.min(1, v / max) * (h - 4)).toFixed(1)}`).join(" "); return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><line x1="0" y1="${h - 1}" x2="${w}" y2="${h - 1}" stroke="#262626" stroke-width="1"/><polyline points="${pts}" fill="none" stroke="${o.c ?? "var(--accent-soft)"}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`; };

  // Line chart: single series, recessive grid, 2 px line, end marker. Width follows its container.
  const lc = (vals, o = {}) => {
    const min = o.min ?? 0, max = o.max ?? Math.ceil(Math.max(...vals) * 1.2);
    const n = vals.length;
    const pts = vals.map((v, i) => [(i / (n - 1)) * 100, 100 - ((v - min) / (max - min)) * 100]);
    const line = pts.map((p) => p[0].toFixed(2) + "," + p[1].toFixed(2)).join(" ");
    const last = pts[n - 1];
    const fmt = o.fmt ?? ((v) => v);
    const yl = [max, (max + min) / 2, min];
    return `<div class="${cls("lch", o.cls)}" style="--c:${o.c ?? "var(--accent-soft)"}">
      <div class="lch-y">${yl.map((v, i) => `<span style="top:${i * 50}%">${esc(fmt(v))}</span>`).join("")}</div>
      <div class="lch-p" style="height:${o.h ?? 80}px">
        <i class="lch-g" style="top:0"></i><i class="lch-g" style="top:50%"></i><i class="lch-g base" style="top:100%"></i>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="0,100 ${line} 100,100" class="lch-a"/><polyline points="${line}" class="lch-l" vector-effect="non-scaling-stroke"/></svg>
        <i class="lch-dot" style="left:${last[0]}%;top:${last[1]}%"></i>
      </div>
      ${o.x === false ? "" : `<div class="lch-x">${(o.x ?? XL).map((l) => `<span>${esc(l)}</span>`).join("")}</div>`}
    </div>`;
  };
  const metric = (label, value, unit, chart, o = {}) =>
    `<div class="${cls("mtr", o.cls)}"><div class="mtr-h"><span>${esc(label)}</span><span class="sp"></span>${o.right ?? ""}</div><div class="mtr-v">${value}<small>${esc(unit)}</small></div>${chart}</div>`;
  const cpuChart = (o = {}) => lc(SERIES.cpu, { max: 40, fmt: (v) => v + "%", c: "var(--accent-soft)", ...o });
  const memChart = (o = {}) => lc(SERIES.mem, { max: 16, fmt: (v) => v + " GB", c: "var(--teal)", ...o });
  const latChart = (o = {}) => lc(SERIES.lat, { max: 40, fmt: (v) => v + " ms", c: "#8fb3e6", ...o });

  // Health tile, row and compact cell
  const healthTile = (h, o = {}) => `<div class="${cls("htile", o.cls, o.sel && "sel")}"><div class="ht-h">${tile(h.icon, { s: 28, i: 15, tone: h.tone === "warn" ? "warn" : null })}<span class="ht-n">${esc(h.name)}</span></div><div class="ht-v">${esc(h.value)}</div><div class="ht-f">${stag(h.tone, h.label)}</div><div class="ht-note">${esc(h.note)}</div></div>`;
  const healthRow = (h, right = "") => `<div class="hrow">${sico(h.tone, 18)}<span class="hr-n">${I(h.icon, 15)}<b>${esc(h.name)}</b></span><span class="hr-d">${esc(h.note)}</span><span class="hr-v">${esc(h.value)}</span>${stag(h.tone, h.label)}${right}</div>`;

  // Containers table
  const ctTable = (o = {}) => {
    const rows = (o.rows ?? CONTAINERS).map((c) => {
      const sel = o.sel === c.name;
      return `<tr class="${sel ? "sel" : ""}"><td><div class="cellt">${sico(c.tone, 15)}<div class="col"><b>${esc(c.name)}</b><small class="m">${esc(c.image)}</small></div></div></td>
        <td>${stag(c.tone, c.status, { icon: c.tone === "ok" ? "play" : "restart" })}</td>
        <td class="${c.tone === "ok" ? "m" : "c-warn"}">${esc(c.health)}</td>
        <td>${portChip(c.ports)}</td>
        <td>${cpuCell(c.cpu, o.cpuW ?? 64)}</td>
        <td class="num">${mb(c.mem)}</td>
        ${o.noUp ? "" : `<td class="m">${esc(c.up)}</td>`}
        <td class="acts3">${ib(c.tone === "ok" ? "stop" : "play", { sm: true, s: 14, t: "Stop" })}${ib("restart", { sm: true, s: 14, t: "Restart" })}${ib("logs", { sm: true, s: 14, t: "Logs" })}</td></tr>`;
    }).join("");
    const cols = o.cols ?? ["28%", "13%", "11%", "10%", "14%", "10%", "8%", "112px"];
    return `<table class="tbl ct ${o.dense ? "dense" : ""}"><colgroup>${cols.map((w) => `<col style="width:${w}">`).join("")}</colgroup><thead><tr><th>Container</th><th>Status</th><th>Health</th><th>Ports</th><th>CPU</th><th class="num">Memory</th>${o.noUp ? "" : "<th>Up</th>"}<th></th></tr></thead><tbody>${rows}</tbody></table>`;
  };

  // Devices table
  const peerTable = (o = {}) => {
    const rows = PEERS.map((p) => `<tr><td><div class="cellt">${tile(p.icon, { s: 28, i: 15 })}<div class="col"><b>${esc(p.name)}</b><small class="m">${esc(p.os)}</small></div>${p.me ? tag("This device", "accent") : ""}</div></td>
      <td class="mono">${esc(p.ip)}</td>
      ${o.noDns ? "" : `<td class="mono m">${esc(p.dns)}</td>`}
      <td>${p.on ? stag("ok", "Online") : stag("muted", "Offline")}</td>
      <td class="m">${p.me ? "This device" : p.on ? `${esc(p.conn)} · ${esc(p.lat)}` : "None"}</td>
      <td class="m">${esc(p.seen)}</td>
      <td class="acts3">${ib("pulse", { sm: true, s: 14, t: "Ping" })}${ib("copy", { sm: true, s: 14, t: "Copy address" })}${ib("more", { sm: true, s: 14, t: "More" })}</td></tr>`).join("");
    const cols = o.cols ?? (o.noDns ? ["34%", "18%", "14%", "16%", "12%", "100px"] : ["27%", "15%", "15%", "12%", "13%", "10%", "100px"]);
    return `<table class="tbl pt"><colgroup>${cols.map((w) => `<col style="width:${w}">`).join("")}</colgroup><thead><tr><th>Device</th><th>Tailscale IP</th>${o.noDns ? "" : "<th>MagicDNS</th>"}<th>Status</th><th>Connection</th><th>Last seen</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  };

  // This device + Serve/Funnel + exit node
  const thisDevice = () => [prop("Device", `${esc(HOST.name)} · ${esc(HOST.os)}`), prop("Tailscale IP", copyv(HOST.ip)), prop("MagicDNS", copyv(HOST.dns)), prop("Tailscale", "Version " + HOST.ts)].join("");
  const serveRow = (o = {}) => `<div class="srow2">${tile("lock", { s: 32, i: 16, tone: "ok" })}<div class="col grow"><b>Serve · sync server</b><small class="m ell">${o.long ? esc(HOST.url) + " · " : ""}Port 8000 · your devices only</small></div>${o.tog === false ? stag("ok", "On") : toggle(true, "On")}</div>`;
  const funnelRow = (o = {}) => `<div class="srow2">${tile("globe", { s: 32, i: 16 })}<div class="col grow"><b>Funnel · public website</b><small class="m ell">${o.long ? "Public website on port 8443 only. The sync server stays private." : "Only port 8443 can go public"}</small></div>${o.tog === false ? stag("muted", "Off") : toggle(false, "Off")}</div>`;
  const exitRow = (o = {}) => `<div class="srow2">${tile("route", { s: 32, i: 16 })}<div class="col grow"><b>Exit node</b><small class="m ell">${o.long ? "Send this PC's internet through another device" : "Use another device's internet"}</small></div>${chip("None", { caret: true })}</div>`;
  const acctRow = (o = {}) => `<div class="srow2">${tile("user", { s: 32, i: 16 })}<div class="col grow"><b>Alex's tailnet</b><small class="m ell">${o.long ? "Signed in inside an Omnex window · Tailscale " + HOST.ts : "Signed in inside an Omnex window"}</small></div>${btn("Switch", { sm: true, ghost: true })}</div>`;

  const certRow = () => `<div class="srow2">${tile("shield", { s: 32, i: 16 })}<div class="col grow"><b>HTTPS certificate</b><small class="m ell">Valid until Mar 4 · renews on its own</small></div>${stag("ok", "Valid")}</div>`;
  const offerExitRow = () => `<div class="srow2">${tile("share", { s: 32, i: 16 })}<div class="col grow"><b>Offer as exit node</b><small class="m ell">Let your devices use this PC's internet</small></div>${toggle(false, "Off")}</div>`;

  // Alerts, incidents, backups, phone link
  const alertItem = (a, o = {}) => `<div class="alert a-${a.tone}">${sico(a.tone === "accent" ? "accent" : a.tone, 17)}<div class="col grow"><b>${esc(a.t)}</b><p>${esc(a.d)}</p>${o.noActs ? "" : `<div class="row">${a.acts.map((x) => btn(x, { sm: true, ghost: true })).join("")}</div>`}</div></div>`;
  const incidentRow = (x) => `<div class="inc">${sico(x.tone, 16)}<div class="col grow"><b class="ell">${esc(x.t)}</b><small class="m ell">${esc(x.when)} · ${esc(x.d)}</small></div>${tag(x.tag[0], x.tag[1])}</div>`;
  const backupProps = () => [prop("Last backup", `${esc(BACKUP.last)} · ${esc(BACKUP.size)}`), prop("Took", BACKUP.took), prop("Next", BACKUP.next), prop("Kept", BACKUP.kept)].join("");
  const linkRows = () => LINK.devices.map(([n, ic, s]) => `<div class="wl"><span class="wl-i">${I(ic, 14)}</span><span class="wl-l">${esc(n)}</span><span class="wl-r c-ok">${esc(s)}</span></div>`).join("") +
    LINK.sessions.map(([n, d, s]) => `<div class="wl"><span class="wl-i">${I("code", 14)}</span><span class="wl-l">${esc(n)}</span><span class="wl-r ${d === "need" ? "c-warn" : "c-ok"}">${esc(s)}</span></div>`).join("");
  const logBox = (o = {}) => `<div class="${cls("logs", o.cls)}">${LOGS.slice(0, o.n ?? 7).map(([t, lv, m]) => `<div><span class="lt">${t}</span><span class="lv lv-${lv}">${lv}</span><span class="lm">${esc(m)}</span></div>`).join("")}</div>`;
  const containerDots = () => `<div class="cdots">${CONTAINERS.map((c) => `<i class="${c.tone}" title="${esc(c.name)}"></i>`).join("")}</div>`;

  // Page header bits used by most designs
  const PRIMARY = { overview: ["Back up now", "backup"], docker: ["Update 3 images", "installs"], tailscale: ["Add device", "plus"] };
  const primary = (s, o = {}) => btn(PRIMARY[s][0], { pri: true, icon: PRIMARY[s][1], ...o });

  window.SRV = { spk, seeded, HOST, CONTAINERS, DOCKER, IMAGES, VOLUMES, PEERS, HEALTH, ALERTS, INCIDENTS, BACKUP, LINK, SYNC, SERIES, XL, LOGS,
    stag, sico, tile, mb, cpuCell, portChip, copyv, lc, metric, cpuChart, memChart, latChart, healthTile, healthRow, ctTable, peerTable,
    thisDevice, certRow, offerExitRow, serveRow, funnelRow, exitRow, acctRow, alertItem, incidentRow, backupProps, linkRows, logBox, containerDots, PRIMARY, primary };
})();
