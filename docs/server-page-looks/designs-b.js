// Server page designs 3-5: One Page (collapsible sections), Status Wall (drill-in panels), Service Explorer (split view).
(() => {
  const { I, esc, cls, btn, ib, chip, tag, meter, search, seg, tabs, card, wl, stats, toggle, prop, topbar } = K;
  const S = SRV;
  const { HOST, CONTAINERS, DOCKER, PEERS, HEALTH, ALERTS, INCIDENTS, BACKUP, LINK, SYNC, SERIES } = S;

  // ================= 3. One Page =================
  const JUMP = [["Overview", "ok"], ["Docker", "warn"], ["Tailscale", "ok"], ["Sync server", "ok"], ["Phone and PCs", "ok"], ["Backups", "ok"], ["Tracking", "ok"]];
  const d3frame = (s, onJump, body, thumb) =>
    topbar("Server", { icon: "server", sub: "Alex-PC · everything on one page · checked 5 s ago", right: `${btn("Collapse all", { ghost: true, icon: "chevU" })}${S.primary(s)}` }) +
    `<div class="jump">${JUMP.map(([t, tone], i) => `<button class="${i === onJump ? "on" : ""}">${S.sico(tone, 13)}${esc(t)}</button>`).join("")}<span class="sp"></span><span class="m small">Jump to a section</span></div>
    <div class="d3scroll">${body}<div class="sbar"><i style="top:${thumb[0]}%;height:${thumb[1]}%"></i></div></div>`;
  const sec = (o) => `<section class="${cls("sec", o.open && "open", o.tone === "warn" && "warn")}">
    <div class="sec-h">${I(o.open ? "caretD" : "caretR", 16, 2)}${S.tile(o.icon, { s: 32, i: 16, tone: o.tone === "warn" ? "warn" : null })}<b class="sec-t">${esc(o.title)}</b><span class="sec-sum">${o.sum}</span>${S.stag(o.tone, o.label)}${o.acts ?? ""}</div>
    ${o.open ? `<div class="sec-b">${o.body}</div>` : ""}</section>`;
  const SECS = {
    docker: { icon: "docker", title: "Docker", tone: "warn", label: "1 restarting", sum: "12 of 13 healthy · supabase-analytics restarting · 14 images · 6 volumes" },
    tailscale: { icon: "tailscale", title: "Tailscale", tone: "ok", label: "Connected", sum: "3 of 4 devices online · Serve on · Funnel off · no exit node" },
    sync: { icon: "cloud", title: "Sync server", tone: "ok", label: "Reachable", sum: `${esc(HOST.dns)} · 18 ms · last sync 8 s ago` },
    link: { icon: "phone", title: "Phone link and PCs", tone: "ok", label: "On", sum: "Pixel 9 and Alex's MacBook linked · 2 Code sessions on Alex-PC" },
    backups: { icon: "backup", title: "Backups", tone: "ok", label: "Done", sum: "Today 3:00 AM · 412 MB · next tonight 3:00 AM · 14 kept" },
    tracking: { icon: "usage", title: "Tracking", tone: "ok", label: "Normal", sum: "CPU 18% · memory 9.4 GB · disk 21% · 1 open incident" },
  };
  const ctRow = (c) => `<div class="ctr">${S.sico(c.tone, 15)}<div class="col grow"><b class="ell">${esc(c.name)}</b><small class="m ell">${esc(c.image)}</small></div>${c.ports ? S.portChip(c.ports) : ""}<span class="ctr-c">${c.cpu.toFixed(1)}%</span><span class="ctr-m m">${S.mb(c.mem)}</span>${ib("restart", { sm: true, s: 14, t: "Restart" })}${ib("logs", { sm: true, s: 14, t: "Logs" })}</div>`;
  const mini = () => `<div class="minibar">${S.sico("warn", 16)}<b>Alex-PC is running, with 1 warning</b><span class="m">supabase-analytics restarting</span><span class="sp"></span>${[["CPU", "18%"], ["Memory", "9.4 GB"], ["Disk", "21%"], ["Sync", "18 ms"]].map(([k, v]) => `<span class="mini-k"><small class="m">${k}</small><b>${v}</b></span>`).join("")}</div>`;
  const devRow = (p) => `<div class="ctr">${S.tile(p.icon, { s: 28, i: 15 })}<div class="col grow"><b class="ell">${esc(p.name)}${p.me ? " " + tag("This device", "accent") : ""}</b><small class="m ell">${esc(p.os)}</small></div><span class="mono dns m">${esc(p.dns)}.tailnet-demo.ts.net</span><span class="mono ip">${esc(p.ip)}</span><span class="dv-c m">${p.me ? "This device" : p.on ? `${esc(p.conn)} · ${esc(p.lat)}` : esc(p.seen)}</span>${p.on ? S.stag("ok", "Online") : S.stag("muted", "Offline")}${ib("more", { sm: true, s: 14 })}</div>`;

  const d3 = {
    name: "One Page",
    blurb: "Every area is a collapsible section on one scrolling page; closed sections still show a one-line summary.",
    where: "Jump chips under the title scroll to a section; each section's actions sit on its header row, and the page's main action stays at the top right.",
    best: "A quick daily check where every area's summary reads without opening anything.",
    screens: {
      overview: () => d3frame("overview", 0, `
        <div class="hero">${S.sico("warn", 28)}<div class="col hero-t"><b>Alex-PC is running, with 1 warning</b><span class="m">supabase-analytics keeps restarting. Everything else is healthy. Up ${HOST.up}.</span><div class="row gap8">${btn("View logs", { sm: true, ghost: true, icon: "logs" })}${btn("Restart it", { sm: true, ghost: true, icon: "restart" })}</div></div>
          <div class="hero-m">${[["CPU", "18%", S.spk(SERIES.cpu, { w: 112, h: 28, max: 40 })], ["Memory", "9.4 GB", S.spk(SERIES.mem, { w: 112, h: 28, max: 16, c: "var(--teal)" })], ["Disk", "21%", meter(21, "accent", { cls: "hm" })], ["Sync latency", "18 ms", S.spk(SERIES.lat, { w: 112, h: 28, max: 40, c: "#8fb3e6" })]].map(([k, v, viz]) => `<div class="col"><small class="m">${k}</small><b>${v}</b>${viz}</div>`).join("")}</div></div>
        ${["docker", "tailscale", "sync", "link", "backups"].map((k) => sec({ ...SECS[k], acts: btn("Open", { sm: true, ghost: true }) })).join("")}
        ${sec({ ...SECS.tracking, open: true, acts: seg(["24 h", "7 d", "30 d"], 0), body: `<div class="g3m">${S.metric("CPU", "18", "% now", S.cpuChart({ h: 80 }))}${S.metric("Memory", "9.4", "GB of 32 GB", S.memChart({ h: 80 }))}${S.metric("Sync latency", "18", "ms now", S.latChart({ h: 80 }))}</div><div class="g3 incs">${INCIDENTS.slice(0, 3).map((x) => `<div class="incc">${S.sico(x.tone, 15)}<div class="col grow"><b class="ell">${esc(x.t)}</b><small class="m ell">${esc(x.when)}</small></div>${tag(x.tag[0], x.tag[1])}</div>`).join("")}</div>` })}`, [0, 64]),
      docker: () => d3frame("docker", 1, `${mini()}
        ${sec({ ...SECS.docker, open: true, acts: btn("Restart stack", { sm: true, ghost: true, icon: "restart" }), body: `
          <div class="row sec-tool">${seg([["Containers", 13], ["Images", 14], ["Volumes", 6]], 0)}${search("Filter containers", { cls: "w200" })}<span class="sp"></span>${S.stag("ok", "Engine running")}<span class="m small">Docker ${HOST.docker} · Docker Hub: alex</span>${btn("Stop engine", { sm: true, ghost: true, icon: "power" })}</div>
          <div class="ctcols"><div>${CONTAINERS.slice(0, 7).map(ctRow).join("")}</div><div>${CONTAINERS.slice(7).map(ctRow).join("")}<div class="ctr sum"><span class="m">13 containers · CPU ${DOCKER.cpu} · memory ${DOCKER.mem}</span>${btn("Logs", { sm: true, ghost: true, icon: "logs" })}</div></div></div>` })}
        ${["tailscale", "sync", "link", "backups", "tracking"].map((k) => sec({ ...SECS[k], acts: btn("Open", { sm: true, ghost: true }) })).join("")}`, [24, 48]),
      tailscale: () => d3frame("tailscale", 2, `${mini()}
        ${sec({ ...SECS.docker, acts: btn("Open", { sm: true, ghost: true }) })}
        ${sec({ ...SECS.tailscale, open: true, acts: `${btn("Disconnect", { sm: true, ghost: true, icon: "power" })}${btn("Admin console", { sm: true, ghost: true, icon: "open" })}`, body: `
          <div class="g2 tsg"><div class="tsbox"><div class="kcap"><span>This device</span></div>${S.thisDevice()}${prop("Key expires", "In 180 days")}</div><div class="tsbox"><div class="kcap"><span>Serve, Funnel and exit node</span></div>${S.serveRow({ tog: false })}${S.funnelRow({ tog: false })}${S.exitRow()}</div></div>
          <div class="kcap ts-dc"><span>Devices · 4</span><span class="sp"></span>${search("Find a device", { cls: "w200" })}</div>
          <div class="devlist">${PEERS.map(devRow).join("")}</div>` })}
        ${["sync", "link"].map((k) => sec({ ...SECS[k], acts: btn("Open", { sm: true, ghost: true }) })).join("")}`, [34, 48]),
    },
  };

  // ================= 4. Status Wall =================
  const wt = (icon, title, status, body, o = {}) => `<section class="${cls("wt", o.sel && "sel", o.cls)}"><div class="wt-h">${I(icon, 15)}<b>${esc(title)}</b><span class="sp"></span>${status}${I("chevR", 14)}</div>${body}</section>`;
  const big = (v, u = "", note = "") => `<div class="wt-big">${v}${u ? `<small>${esc(u)}</small>` : ""}</div>${note ? `<div class="wt-note">${note}</div>` : ""}`;
  const rows = (items) => `<div class="wt-list">${items.map(([ic, t, r, tone]) => `<div>${ic ? (ic.startsWith("<") ? ic : I(ic, 13)) : ""}<span>${t}</span>${r != null ? `<em class="${tone ? "c-" + tone : "m"}">${r}</em>` : ""}</div>`).join("")}</div>`;
  const rows2 = (items) => `<div class="wt-list two">${items.map(([ic, t, sub, r]) => `<div>${ic}<div class="col grow"><span>${t}</span><small class="m">${sub}</small></div>${r ?? ""}</div>`).join("")}</div>`;
  const wall = (selKey) => `<div class="wall">
    ${wt("cloud", "Sync server", S.stag("ok", "Reachable"), `${big("18", "ms", "From this PC · phone 42 ms")}<div class="wt-viz">${S.latChart({ h: 92, x: false })}</div><div class="wt-f mono">${esc(HOST.dns)}</div>`)}
    ${wt("docker", "Docker", S.stag("warn", "1 restarting"), `${big("12 / 13", "healthy", "Omnex self-host · engine running")}<div class="wt-viz">${S.containerDots()}</div>${rows([[S.sico("warn", 13), "supabase-analytics", "Restarting", "warn"], ["layers", "Images", "14 · 3 updates"], ["database", "Volumes", "6 · 3.2 GB"]])}`, { sel: selKey === "docker" })}
    ${wt("tailscale", "Tailscale", S.stag("ok", "Connected"), `${big("3 / 4", "online", "Alex's tailnet · no exit node")}${rows([...PEERS.map((p) => [p.icon, esc(p.name), p.on ? (p.me ? "This device" : "Online") : esc(p.seen), p.on && !p.me ? "ok" : null]), ["lock", "Serve · sync server", "On", "ok"]])}`, { sel: selKey === "tailscale" })}
    ${wt("phone", "Phone link and PCs", S.stag("ok", "On"), `${big("2", "linked", "Live link host on Alex-PC")}${rows([...LINK.devices.map(([n, ic, st]) => [ic, esc(n), esc(st), "ok"]), ...LINK.sessions.map(([n, d, st]) => ["code", esc(n), esc(st), d === "need" ? "warn" : "ok"])])}`)}
    ${wt("cpu", "CPU", `<span class="m small">24 h</span>`, `${big("18", "%", "Average 16% · peak 34% at 3 AM")}<div class="wt-viz">${S.cpuChart({ h: 112 })}</div>`)}
    ${wt("memory", "Memory", `<span class="m small">24 h</span>`, `${big("9.4", "GB of 32 GB", "Containers use 1.8 GB")}<div class="wt-viz">${S.memChart({ h: 112 })}</div>`)}
    ${wt("hdd", "Disk", `<span class="m small">1 TB</span>`, `${big("21", "%", "212 GB used")}<div class="wt-viz">${meter(21, "accent", { cls: "disk" })}</div>${rows([["layers", "Docker images", "6.8 GB"], ["database", "Docker volumes", "3.2 GB"], ["backup", "Backups", "5.6 GB"], ["hdd", "Free", "788 GB", "ok"]])}`)}
    ${wt("clock", "Uptime", `<span class="m small">30 days</span>`, `${big("12 d 4 h", "", "99.97% this month · 1 incident")}<div class="wt-viz"><div class="ubar tall">${Array.from({ length: 30 }, (_, i) => `<i class="${i === 26 ? "warn" : "ok"}"></i>`).join("")}</div><div class="ub-x"><span>Nov 6</span><span>Today</span></div></div><div class="wt-f m">Last restart Nov 23 for a Windows update</div>`)}
    ${wt("backup", "Backups", S.stag("ok", "Done"), `${big("3:00", "AM today", "412 MB in 2 min 10 s")}${rows([["clock", "Next", "Tonight, 3:00 AM"], ["archive", "Kept", "14 · 5.6 GB"], ["folder", "Folder", `<span class="mono">${esc(BACKUP.folder)}</span>`], ["okc", "Restore test", "Nov 30 · passed", "ok"]])}`)}
    ${wt("bell", "Alerts", S.stag("warn", "1 warning"), `${big("2", "open")}${rows2(ALERTS.map((a) => [S.sico(a.tone, 14), esc(a.t), a.tone === "warn" ? "Restarted 3 times in 9 min" : "studio, realtime, storage"]))}`)}
    ${wt("warn", "Incidents", `<span class="m small">This month</span>`, `${big("1", "open", "3 resolved")}${rows2(INCIDENTS.slice(0, 3).map((x) => [S.sico(x.tone, 14), esc(x.t), esc(x.when)]))}`)}
    ${wt("kit", "Setup", `<span class="m small">Self-host</span>`, `${big("Omnex 5.10", "", "Server kit and schema are current")}${rows([["book", "Private server guide", I("chevR", 12)], ["kit", "Download server kit", I("chevR", 12)], ["link", "Change server", I("chevR", 12)], ["shield", "Security checklist", I("chevR", 12)]])}`)}
  </div>`;
  const d4head = (s) => `<header class="d4head"><div class="col"><h1>Server</h1><span class="m">Alex-PC · live · updated 5 s ago</span></div><span class="sp"></span>${S.stag("warn", "1 warning")}${btn("Server guide", { ghost: true, icon: "book" })}${s === "overview" ? S.primary("overview") : btn("Back up now", { ghost: true, icon: "backup" })}</header>`;
  const panel = (head, tabRow, body) => `<div class="scrim"></div><aside class="drill">${head}${tabRow}<div class="drill-b">${body}</div></aside>`;
  const panelHead = (icon, title, st, sub, right) => `<div class="drill-h">${S.tile(icon, { s: 40, i: 20, tone: "accent" })}<div class="col grow"><div class="row"><b>${esc(title)}</b>${st}</div><small class="m">${sub}</small></div>${right}<span class="vr"></span>${ib("x", { s: 16, t: "Close" })}</div>`;

  const d4 = {
    name: "Status Wall",
    blurb: "Twelve live tiles show the whole server at once; any tile opens its details in a panel from the right.",
    where: "Every tile opens a panel from the right; that panel holds the service's actions, with its main action at the top.",
    best: "Leaving open on a second screen as a live health monitor.",
    screens: {
      overview: () => d4head("overview") + wall(),
      docker: () => d4head("docker") + wall("docker") + panel(
        panelHead("docker", "Docker", S.stag("warn", "12 of 13 healthy"), `Omnex self-host · Docker Engine ${HOST.docker} · Docker Hub: alex`, `${btn("Stop engine", { ghost: true, icon: "power" })}${S.primary("docker")}`),
        tabs([["Containers", 13], ["Images", 14], ["Volumes", 6], ["Compose"], ["Docker Hub"]], 0),
        `${stats([[DOCKER.cpu, "CPU, all containers", "Host 18%", "muted"], [DOCKER.mem, "Memory, all containers", "Host 9.4 GB", "muted"], ["14", "Images · 6.8 GB", "3 updates ready", "accent"], ["6", "Volumes · 3.2 GB", "db-data 2.4 GB", "muted"]])}
        <div class="tblwrap">${S.ctTable({ dense: true, noUp: true, sel: "supabase-analytics", cpuW: 48, cols: ["176px", "116px", "92px", "64px", "114px", "78px", "102px"] })}</div>
        <div class="kcap"><span>Logs · supabase-analytics</span><span class="sp"></span>${toggle(true, "Follow")}</div>${S.logBox({ n: 5 })}`),
      tailscale: () => d4head("tailscale") + wall("tailscale") + panel(
        panelHead("tailscale", "Tailscale", S.stag("ok", "Connected"), "Alex's tailnet · signed in inside an Omnex window", `${btn("Admin console", { ghost: true, icon: "open" })}${S.primary("tailscale")}`),
        tabs([["Devices", 4], ["Serve and Funnel"], ["Exit node"], ["Account"]], 0),
        `<div class="card tdcard"><div class="row gap12">${S.tile("pc", { s: 36, i: 18 })}<div class="col grow"><b>Alex-PC</b><small class="m">This device · ${HOST.os} · Tailscale ${HOST.ts}</small></div>${btn("Disconnect", { sm: true, ghost: true, icon: "power" })}</div><div class="g2 tdp2">${prop("Tailscale IP", S.copyv(HOST.ip))}${prop("MagicDNS", S.copyv(HOST.dns))}</div></div>
        <div class="tblwrap">${S.peerTable({ noDns: true, cols: ["214px", "118px", "100px", "116px", "92px", "102px"] })}</div>
        <div class="card srvc">${S.serveRow({ long: true })}${S.funnelRow({ long: true })}${S.exitRow({ long: true })}</div>
        ${card("Recent activity", [["Pixel 9 connected", "phone", "8:02 AM"], ["Serve restarted after an update", "lock", "Yesterday"], ["Alex-Laptop went offline", "laptop", "2 days ago"]].map(([t, ic, w]) => wl(esc(t), w, { icon: ic })).join(""), { icon: "clock" })}`),
    },
  };

  // ================= 5. Service Explorer =================
  const xr = (lvl, icon, label, right, o = {}) => `<div class="${cls("xr", "l" + lvl, o.on && "on", o.sm && "sm")}">${o.caret ? I(o.caret === "open" ? "caretD" : "caretR", 13, 2) : `<i class="xr-sp"></i>`}${icon ? I(icon, 14) : ""}<span class="xr-l">${label}</span>${right ? `<em class="${o.tone ? "c-" + o.tone : ""}">${right}</em>` : ""}</div>`;
  const tree = (s) => {
    const dk = s === "docker", ts = s === "tailscale";
    return `<aside class="xl">
      <div class="xl-h"><div class="col grow"><b>Server</b><small class="m">Alex-PC · ${PEERS.filter((p) => p.on).length} devices online</small></div>${ib("book", { s: 15, t: "Server guide" })}${ib("kit", { s: 15, t: "Download server kit" })}${ib("refresh", { s: 15, t: "Check now" })}</div>
      <div class="xl-s">${search("Find a service, container or device")}</div>
      <div class="xl-t">
        <div class="cap">This server</div>
        ${xr(0, "pc", "Alex-PC", "1 warning", { on: s === "overview", tone: "warn" })}
        <div class="cap">Services</div>
        ${xr(0, "cloud", "Sync server", "18 ms", { tone: "ok" })}
        ${xr(0, "docker", "Docker Engine", "Running", { caret: "open", tone: "ok" })}
        ${xr(1, "stack", "Omnex self-host", "12 / 13", { caret: dk ? "open" : "closed", tone: "warn" })}
        ${!dk ? xr(1, "layers", "Images", "14") + xr(1, "database", "Volumes", "6") : ""}
        ${dk ? CONTAINERS.map((c) => xr(2, null, `${S.sico(c.tone, 12)}${esc(c.name)}`, c.tone === "ok" ? `${c.cpu.toFixed(1)}%` : "Restarting", { on: c.tone === "warn", tone: c.tone === "warn" ? "warn" : null, sm: true })).join("") : ""}
        ${xr(0, "tailscale", "Tailscale", "Connected", { caret: ts || s === "overview" ? "open" : "closed", tone: "ok" })}
        ${ts || s === "overview" ? PEERS.map((p) => xr(1, p.icon, esc(p.name), p.me ? "This device" : p.on ? "Online" : esc(p.seen), { tone: p.on && !p.me ? "ok" : null })).join("") + xr(1, "globe", "Serve and Funnel", "Serve on", { tone: "ok" }) : ""}
        ${xr(0, "phone", "Phone link host", "2 linked", { tone: "ok" })}
        ${xr(0, "code", "Code sessions", "2 running", { tone: "ok" })}
        <div class="cap">Care</div>
        ${xr(0, "backup", "Backups", "3:00 AM", { tone: "ok" })}
        ${xr(0, "usage", "Tracking", "1 open", { tone: "warn" })}
      </div>
    </aside>`;
  };
  const xhead = (icon, title, st, sub, right, tabRow) => `<div class="xd-h">${S.tile(icon, { s: 44, i: 22, tone: "accent" })}<div class="col grow"><div class="row"><h2>${esc(title)}</h2>${st}</div><small class="m">${sub}</small></div>${right}</div>${tabRow}`;
  const d5frame = (s, detail) => `<div class="d5">${tree(s)}<div class="xd">${detail}</div></div>`;

  const d5 = {
    name: "Service Explorer",
    blurb: "A live tree of the server, its services, containers and devices on the left; the chosen item's details on the right.",
    where: "Pick any service, container or device in the tree on the left; its actions and main action sit in the detail header on the right.",
    best: "Troubleshooting one container or device with its logs and live stats side by side.",
    screens: {
      overview: () => d5frame("overview",
        xhead("pc", "Alex-PC", S.stag("warn", "1 warning"), `This server · ${HOST.os} · up ${HOST.up} · checked 5 s ago`, `${btn("Check now", { ghost: true, icon: "refresh" })}${S.primary("overview")}`, tabs(["Summary", "Resources", ["Incidents", 1], "Settings"], 0)) +
        `<div class="xd-b">
          ${stats([["18%", "CPU", "Average 16% today", "muted"], ["9.4 GB", "Memory of 32 GB", "Containers 1.8 GB", "muted"], ["21%", "Disk of 1 TB", "212 GB used", "muted"], ["99.97%", "Uptime this month", "Up 12 d 4 h", "ok"]])}
          <div class="g2">${ALERTS.map((a) => S.alertItem(a)).join("")}</div>
          <div class="g2 fill">${card("CPU · last 24 hours", S.cpuChart({ h: 224 }), { icon: "cpu", right: `<span class="m small">Peak 34% at 3 AM, the nightly backup</span>` })}${card("Memory · last 24 hours", S.memChart({ h: 224 }), { icon: "memory", right: `<span class="m small">Steady near 9.3 GB</span>` })}</div>
          ${card("Recent incidents", INCIDENTS.slice(0, 3).map(S.incidentRow).join(""), { icon: "warn", more: "All incidents" })}
        </div>`),
      docker: () => d5frame("docker",
        xhead("cube", "supabase-analytics", S.stag("warn", "Restarting", { icon: "restart" }), `logflare 1.12 · Omnex self-host · port 4000 · Docker Engine ${HOST.docker}`, `${btn("Stop", { ghost: true, icon: "stop" })}${btn("Open shell", { ghost: true, icon: "terminal" })}${btn("Restart", { pri: true, icon: "restart" })}`, tabs(["Overview", "Logs", "Stats", "Inspect"], 0)) +
        `<div class="xd-b">
          <div class="pgrid">${[["Status", `<span class="c-warn">Restarting · 3 times in 9 min</span>`], ["Health", `<span class="c-warn">Unhealthy · waits for supabase-db</span>`], ["Image", "supabase/logflare:1.12"], ["Ports", `${S.portChip("4000")} to 4000`], ["Volume", "analytics-data · 96 MB"], ["Created", "12 days ago with the stack"]].map(([k, v]) => `<div class="col"><small class="m">${k}</small><span>${v}</span></div>`).join("")}</div>
          <div class="g2">${card("CPU · live", S.lc(SERIES.acpu, { max: 10, fmt: (v) => v + "%", h: 120, c: "var(--accent-soft)", x: ["10 min ago", "5 min ago", "Now"] }), { icon: "cpu", right: `<span class="small">6.4%</span>` })}${card("Memory · live", S.lc(SERIES.amem, { max: 600, fmt: (v) => v + " MB", h: 120, c: "var(--teal)", x: ["10 min ago", "5 min ago", "Now"] }), { icon: "memory", right: `<span class="small">520 MB of 1 GB limit</span>` })}</div>
          ${card("Logs", S.logBox({ cls: "xlog", n: 12 }), { icon: "logs", right: `${search("Search logs", { cls: "w200" })}${toggle(true, "Follow")}${ib("open", { sm: true, s: 14, t: "Open in a window" })}`, cls: "fill" })}
        </div>`),
      tailscale: () => d5frame("tailscale",
        xhead("tailscale", "Tailscale", S.stag("ok", "Connected"), `Alex's tailnet · signed in inside an Omnex window · Tailscale ${HOST.ts}`, `${btn("Disconnect", { ghost: true, icon: "power" })}${btn("Admin console", { ghost: true, icon: "open" })}${S.primary("tailscale")}`, tabs(["Overview", ["Devices", 4], "Serve and Funnel", "Account"], 0)) +
        `<div class="xd-b">
          <div class="g2">${card("This device", `${S.thisDevice()}${prop("Exit node", "None")}${prop("Key expires", "In 180 days")}`, { icon: "pc", badge: S.stag("ok", "Connected") })}${card("Serve, Funnel and exit node", S.serveRow() + S.funnelRow() + S.exitRow() + S.acctRow(), { icon: "globe" })}</div>
          ${card("Devices", `<div class="tblin">${S.peerTable({ noDns: true })}</div>`, { icon: "tailscale", more: "Devices", cls: "nopadb" })}
          ${card("Latency from this PC", `<div class="g3m">${PEERS.filter((p) => !p.me).map((p, i) => S.metric(p.name, p.on ? p.lat.split(" ")[0] : "Offline", p.on ? "ms" : "", p.on ? S.spk(S.seeded(+p.lat.split(" ")[0], i + 3, 24, 0.5), { w: 280, h: 36, max: 60, c: "#8fb3e6" }) : `<div class="m small offl">Last seen ${esc(p.seen)}</div>`)).join("")}</div>`, { icon: "signal" })}
        </div>`),
    },
  };

  window.DESIGNS.push(d3, d4, d5);
})();
