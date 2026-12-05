// The 5 server page designs. Each has three screens (Overview, Docker, Tailscale) built from kit.js + srv.js.
// They differ in organization: top tabs, a section rail, one scrolling page, a status wall with drill-in
// panels, and a service explorer (list left, detail right).
(() => {
  const { I, esc, cls, btn, ib, chip, tag, meter, search, seg, card, wl, stats, toggle, prop, topbar, bigHead, spark } = K;
  const S = SRV;
  const { HOST, CONTAINERS, DOCKER, IMAGES, VOLUMES, PEERS, HEALTH, ALERTS, INCIDENTS, BACKUP, LINK, SYNC, SERIES } = S;
  const byMem = [...CONTAINERS].sort((a, b) => b.mem - a.mem);

  // ---- shared blocks ----
  const diskBlock = () => `<div class="mtr"><div class="mtr-h"><span>Disk</span></div><div class="mtr-v">212<small>GB of 1 TB</small></div>${meter(21, "accent", { cls: "disk" })}<div class="dsk">${wl("Docker images", "6.8 GB")}${wl("Docker volumes", "3.2 GB")}${wl("Backups", "5.6 GB")}</div></div>`;
  const topContainers = (n = 5) => byMem.slice(0, n).map((c) => wl(`${esc(c.name)}`, `${c.cpu.toFixed(1)}% · ${S.mb(c.mem)}`, { lead: S.sico(c.tone, 14), tone: c.tone === "warn" ? "warn" : null })).join("");
  const peerLines = () => PEERS.map((p) => wl(`${esc(p.name)} <small class="mono">${esc(p.ip)}</small>`, p.on ? "Online" : esc(p.seen), { icon: p.icon, tone: p.on ? "ok" : null })).join("");
  const activity = () => [["Pixel 9 connected", "phone", "8:02 AM"], ["Serve restarted after an update", "lock", "Yesterday"], ["Alex-Laptop went offline", "laptop", "2 days ago"], ["Funnel turned off", "globe", "Nov 22"], ["Alex's MacBook joined", "mac", "Nov 20"]]
    .map(([t, ic, w]) => wl(esc(t), w, { icon: ic })).join("");

  // ================= 1. Tabbed Console =================
  const D1_TABS = [["Overview", "overview"], ["Docker", "docker", "13", true], ["Tailscale", "tailscale", "3/4"], ["Sync server", "cloud"], ["Phone and PCs", "phone", "2"], ["Backups", "backup"], ["Tracking", "usage"]];
  const d1frame = (s, on, body) =>
    topbar("Server", { icon: "server", sub: "Alex-PC · self-hosted sync server · checked 5 s ago", right: `${S.stag("warn", "1 warning")}${btn("Server guide", { ghost: true, icon: "book" })}${S.primary(s)}` }) +
    `<div class="tb d1tabs">${D1_TABS.map(([t, ic, n, w], i) => `<button class="${i === on ? "on" : ""}">${I(ic, 14)}${esc(t)}${n ? `<em>${n}</em>` : ""}${w ? `<span class="c-warn">${I("warnc", 12, 2)}</span>` : ""}</button>`).join("")}</div>` + body;

  const d1 = {
    name: "Tabbed Console",
    blurb: "A tab for each area under the title, so Docker, Tailscale and the rest each get the full width.",
    where: "Areas are tabs under the title; each tab's main action sits at the top right, and row actions sit at the end of each table row.",
    best: "Switching often between Docker and Tailscale with a full-width view of each.",
    screens: {
      overview: () => d1frame("overview", 0, `<div class="d1body">
        <div class="g6">${HEALTH.map((h) => S.healthTile(h)).join("")}</div>
        <div class="d1r2">
          ${card("Host resources", `<div class="g3m">${S.metric("CPU", "18", "% now", S.cpuChart({ h: 136 }))}${S.metric("Memory", "9.4", "GB of 32 GB", S.memChart({ h: 136 }))}${diskBlock()}</div>`, { icon: "pulse", right: seg(["24 h", "7 d", "30 d"], 0) })}
          ${card("Alerts", `<div class="col gap12">${ALERTS.map((a) => S.alertItem(a)).join("")}</div>`, { icon: "bell", badge: tag("2", "warn") })}
        </div>
        <div class="g3 d1r3">
          ${card("Containers", topContainers(6), { icon: "docker", more: "All 13" })}
          ${card("Tailnet devices", peerLines() + `<div class="subh">Serve and Funnel</div>` + wl("Serve · sync server", "On", { icon: "lock", tone: "ok" }) + wl("Funnel · port 8443", "Off", { icon: "globe" }), { icon: "tailscale", more: "Tailscale" })}
          ${card("Backups", `${S.backupProps()}${prop("Schedule", "Every night at 3:00 AM")}${prop("Folder", `<span class="mono">${esc(BACKUP.folder)}</span>`)}<div class="row gap8 cfoot">${btn("Restore…", { sm: true, ghost: true, icon: "restart" })}${btn("Open folder", { sm: true, ghost: true, icon: "folder" })}</div>`, { icon: "backup", badge: S.stag("ok", "Done") })}
        </div>
      </div>`),
      docker: () => d1frame("docker", 1, `<div class="toolbar">${seg([["Containers", 13], ["Images", 14], ["Volumes", 6], ["Compose", 1]], 0)}${search("Filter containers", { cls: "w240" })}<span class="sp"></span>${S.stag("ok", "Engine running")}<span class="m small">Docker ${HOST.docker}</span>${btn("Stop engine", { sm: true, ghost: true, icon: "power" })}<span class="vr"></span>${chip("Docker Hub · alex", { icon: "user" })}</div>
        <div class="d1body">
          <div class="stackbar">${S.tile("stack", { s: 36, i: 18, tone: "accent" })}<div class="col grow"><b>Omnex self-host</b><small class="m">Supabase compose stack · up 12 d · CPU ${DOCKER.cpu} · memory ${DOCKER.mem}</small></div>${S.stag("warn", "12 of 13 healthy")}<span class="vr"></span>${btn("Logs", { sm: true, ghost: true, icon: "logs" })}${btn("Restart stack", { sm: true, ghost: true, icon: "restart" })}${btn("Stop stack", { sm: true, ghost: true, icon: "stop" })}</div>
          <div class="tblwrap">${S.ctTable({ sel: "supabase-analytics" })}</div>
          ${card("Logs · supabase-analytics", S.logBox({ n: 5, cls: "flat" }), { icon: "logs", right: `${toggle(true, "Follow")}${ib("open", { sm: true, s: 14, t: "Open in a window" })}`, cls: "d1logs" })}
        </div>`),
      tailscale: () => d1frame("tailscale", 2, `<div class="d1body">
        <div class="g3">
          ${card("This device", `${S.thisDevice()}<div class="row cfoot">${toggle(true, "Connected to Alex's tailnet")}</div>`, { icon: "pc", badge: S.stag("ok", "Connected") })}
          ${card("Serve and Funnel", S.serveRow() + S.funnelRow() + S.certRow(), { icon: "globe" })}
          ${card("Routing and account", S.exitRow() + S.offerExitRow() + S.acctRow(), { icon: "route" })}
        </div>
        ${card("Devices", `<div class="tblin">${S.peerTable()}</div>`, { icon: "tailscale", right: `${search("Find a device", { cls: "w200" })}${seg([["All", 4], ["Online", 3]], 0)}`, cls: "nopadb" })}
        <div class="g2">
          ${card("Latency to the sync server", S.latChart({ h: 128 }), { icon: "signal", right: `<span class="m small">Now 18 ms · last 24 h</span>` })}
          ${card("Recent activity", activity(), { icon: "clock" })}
        </div>
      </div>`),
    },
  };

  // ================= 2. Section Rail =================
  const d2item = (icon, label, right, o = {}) => `<button class="${cls("snav-i", o.on && "on", o.sub && "sub")}">${o.sub ? "" : I(icon, 15)}<span>${esc(label)}</span>${right ? `<em>${right}</em>` : ""}</button>`;
  const d2nav = (s) => {
    const dk = s === "docker", ts = s === "tailscale";
    return `<nav class="snav">
      <div class="snav-h">${S.tile("server", { s: 36, i: 18, tone: "accent" })}<div class="col"><b>Server</b><small class="m">Alex-PC · up ${HOST.up}</small></div></div>
      <div class="snav-st">${S.stag("warn", "1 warning")}<span class="m small">Checked 5 s ago</span></div>
      ${d2item("overview", "Overview", "", { on: s === "overview" })}
      <div class="cap">Services</div>
      ${d2item("docker", "Docker", `<span class="c-warn">${I("warnc", 12, 2)}</span>13`, { on: false })}
      ${dk ? d2item("", "Containers", "13", { sub: true, on: true }) + d2item("", "Images", "14", { sub: true }) + d2item("", "Volumes", "6", { sub: true }) + d2item("", "Compose stack", "", { sub: true }) + d2item("", "Docker Hub", "", { sub: true }) : ""}
      ${d2item("tailscale", "Tailscale", "3/4")}
      ${ts ? d2item("", "Devices", "4", { sub: true, on: true }) + d2item("", "Serve and Funnel", "", { sub: true }) + d2item("", "Exit node", "", { sub: true }) + d2item("", "Account", "", { sub: true }) : ""}
      ${d2item("cloud", "Sync server", `<span class="c-ok">${I("okc", 13, 2)}</span>`)}
      ${d2item("phone", "Phone link and PCs", "2")}
      <div class="cap">Care</div>
      ${d2item("backup", "Backups", "3:00 AM")}
      ${d2item("usage", "Tracking", "")}
      <span class="sp"></span>
      <div class="snav-f">${d2item("book", "Server guide", "")}${d2item("kit", "Download server kit", "")}</div>
    </nav>`;
  };
  const d2frame = (s, head, body) => `<div class="d2">${d2nav(s)}<div class="d2main">${head}<div class="d2body">${body}</div></div></div>`;
  const ctCard = (c, i) => `<div class="ctc"><div class="row">${S.sico(c.tone, 15)}<b class="ell grow">${esc(c.name)}</b>${ib("more", { sm: true, s: 14 })}</div><small class="m ell">${esc(c.image)} · up ${esc(c.up)}${c.ports ? " · port " + esc(c.ports) : ""}</small><div class="ctc-m first"><span class="m">CPU</span><b>${c.cpu.toFixed(1)}%</b></div>${S.spk(S.seeded(c.cpu, i + 1), { w: 214, h: 20, max: 8 })}<div class="ctc-m"><span class="m">Memory</span><b>${S.mb(c.mem)}</b></div>${meter((c.mem / 1024) * 100, "teal", { cls: "ctc-bar" })}</div>`;
  const devCard = (p) => `<div class="card devc"><div class="row gap12">${S.tile(p.icon, { s: 40, i: 20, tone: p.on ? null : null })}<div class="col grow"><b>${esc(p.name)}</b><small class="m">${esc(p.os)}</small></div>${p.on ? S.stag("ok", "Online") : S.stag("muted", "Offline")}</div><div class="devp">${prop("Tailscale IP", S.copyv(p.ip))}${prop("MagicDNS", `<span class="mono">${esc(p.dns)}</span>`)}${prop("Connection", p.on ? `${esc(p.conn)} · ${esc(p.lat)}` : "None")}${prop("Last seen", esc(p.seen))}${prop("Key expires", esc(p.key))}</div><div class="row gap8">${btn("Ping", { sm: true, ghost: true, icon: "pulse" })}${btn("Copy IP", { sm: true, ghost: true, icon: "copy" })}<span class="sp"></span>${ib("more", { sm: true, s: 14 })}</div></div>`;

  const d2 = {
    name: "Section Rail",
    blurb: "A section list inside the page, with sub-sections that open under Docker and Tailscale.",
    where: "The section list inside the page picks the area; each section's main action sits at the top right of its header, with card actions inside each card.",
    best: "Growing the page over time, since new sections slot into the rail without crowding.",
    screens: {
      overview: () => d2frame("overview",
        bigHead("Overview", "Everything on Alex-PC is running. One container needs a look.", `${btn("Check now", { ghost: true, icon: "refresh" })}${S.primary("overview")}`),
        `<div class="kcap"><span>Health checks</span></div>
        <div class="card hlist">${HEALTH.map((h) => S.healthRow(h, I("chevR", 14))).join("")}</div>
        <div class="g2 fill">
          ${card("Resources · last 24 hours", `<div class="col gap24">${S.metric("CPU", "18", "% now", S.cpuChart({ h: 116, x: false }), { right: `<span class="m small">avg 16%</span>` })}${S.metric("Memory", "9.4", "GB of 32 GB", S.memChart({ h: 116 }), { right: `<span class="m small">avg 9.2 GB</span>` })}</div>`, { icon: "pulse", more: "Tracking" })}
          ${card("Incidents", `${INCIDENTS.map(S.incidentRow).join("")}<div class="uptime"><div class="row"><span class="m small">Uptime this month</span><span class="sp"></span><b>99.97%</b></div><div class="ubar">${Array.from({ length: 30 }, (_, i) => `<i class="${i === 26 ? "warn" : i > 4 ? "ok" : "ok"}"></i>`).join("")}</div></div>`, { icon: "warn", more: "All incidents" })}
        </div>`),
      docker: () => d2frame("docker",
        bigHead("Containers", `Omnex self-host · 13 containers · Docker Engine ${HOST.docker} · Docker Hub: alex`, `${btn("Restart stack", { ghost: true, icon: "restart" })}${S.primary("docker")}`),
        `${stats([["Running", "Engine", "Started 12 d ago", "ok"], [DOCKER.cpu, "CPU, all containers", "Host 18%", "muted"], [DOCKER.mem, "Memory, all containers", "Host 9.4 GB of 32 GB", "muted"], ["14", "Images", "6.8 GB · 3 updates", "accent"], ["6", "Volumes", "3.2 GB", "muted"]])}
        <div class="kcap"><span>Needs attention</span></div>
        <div class="attn">${S.sico("warn", 18)}<div class="col attn-l"><b>supabase-analytics</b><small class="m">logflare 1.12 · port 4000 · 3 restarts in 9 min</small><div class="row gap8">${S.stag("warn", "Restarting", { icon: "restart" })}<span class="small m">CPU 6.4% · 520 MB</span></div></div>${S.logBox({ n: 3, cls: "attn-log" })}<div class="col gap8">${btn("Restart", { ghost: true, icon: "restart" })}${btn("All logs", { ghost: true, icon: "logs" })}</div></div>
        <div class="kcap"><span>Running · 12</span><span class="sp"></span>${search("Filter containers", { cls: "w200 kc-s" })}</div>
        <div class="g4 ctgrid fill">${CONTAINERS.filter((c) => c.tone === "ok").map(ctCard).join("")}</div>`),
      tailscale: () => d2frame("tailscale",
        bigHead("Tailscale", "Alex's tailnet · signed in inside an Omnex window · 3 of 4 devices online", `${toggle(true, "Connected")}<span class="vr"></span>${btn("Admin console", { ghost: true, icon: "open" })}${S.primary("tailscale")}`),
        `<div class="card thisdev"><div class="row gap12">${S.tile("pc", { s: 44, i: 22, tone: "accent" })}<div class="col"><b>Alex-PC</b><small class="m">This device · runs the sync server</small></div>${S.stag("ok", "Connected")}</div><div class="tdp">${[["Tailscale IP", S.copyv(HOST.ip)], ["MagicDNS", S.copyv(HOST.dns)], ["System", `${HOST.os} · Tailscale ${HOST.ts}`], ["Exit node", "None"]].map(([k, v]) => `<div class="col"><small class="m">${k}</small><span>${v}</span></div>`).join("")}</div></div>
        <div class="kcap"><span>Other devices · 3</span></div>
        <div class="g3">${PEERS.filter((p) => !p.me).map(devCard).join("")}</div>
        <div class="kcap"><span>Serve, Funnel and exit node</span></div>
        <div class="card srvc">${S.serveRow({ long: true })}${S.funnelRow({ long: true })}${S.exitRow({ long: true })}${S.acctRow({ long: true })}</div>`),
    },
  };

  window.DESIGNS = [d1, d2];
})();
