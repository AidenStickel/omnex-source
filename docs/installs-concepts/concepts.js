// The 5 Installs page concepts, 2 screens each: a = home with category blocks, b = Voice opened.
// screen.html?s=c1a renders one inside the real Omnex shell (window.K.shell).
(() => {
  const { I, btn, chip, badge, dot, seg, input, sel, meter, kv } = window.K;
  const X = window.IC;
  const { ico, CATS, VOICE, V, card, tile, SETUP, su, BUNDLES, bundle, blist, queuePanel, qrow, QUEUE, svcTable, toast, filters, stat, prog, models, meta, tbar } = X;

  const dlBtn = (on) => `<span class="btn ${on ? "x-on" : ""}" style="${on ? "border-color:#4b3c78;background:var(--accent-deep)" : ""}">${I("imp", 14)}Downloads<span class="x-b acc" style="height:18px">1</span></span>`;
  const svcBtn = () => btn("Running services", { icon: "server" });
  const head = (o) => `<div class="ic-head"><div class="x-grow">${o.crumb ?? ""}<h1>${o.title}</h1><p>${o.sub}</p></div><div class="x-acts">${o.right ?? ""}</div></div>`;
  const back = (label = "Back") => `<div class="ic-crumb">${btn(label, { sm: true, icon: "back" })}<span>Installs</span><span class="t-dim">/</span><b>Voice</b></div>`;
  const vIcon = (s = 30) => `<span class="ic-ti" style="width:${s}px;height:${s}px">${I("voice", Math.round(s * .55))}</span>`;
  const HOME_SUB = "43 items for this computer · 29 installed · 2 updates · 6 services running";
  const VOICE_SUB = "10 items · 8 installed · 4 servers running · 1 downloading";
  const svcTile = (o = {}) => tile({ name: "Running services", icon: "server", n: 1, inst: 1 }, { countText: "6 running · 14.9 GB", meter: false, gray: true, ...o });
  const updTile = (o = {}) => tile({ name: "Updates", icon: "up", n: 1, inst: 1 }, { countText: "2 ready · 1.6 GB", meter: false, gray: true, tag: badge("2", "acc"), ...o });

  const SUGG = [
    ["kokoro-small", "Kokoro voices (smaller)", "Voice · 132 MB · Apache-2.0", ""],
    ["rustdesk", "RustDesk", "Remote · 24 MB · AGPL-3.0", ""],
    ["godot", "Godot Engine", "Game dev · 120 MB · MIT", ""],
    ["copilot-cli", "GitHub Copilot CLI", "Coding · 60 MB", badge("Costs money", "money")],
  ];
  const sugg = ([id, n, m, b]) => `<div class="ic-card" style="padding:12px 14px;gap:10px"><div class="ic-ch">${ico(id, 32)}<div><b>${n}</b><span class="x-small">${m}</span></div></div><div class="x-row">${b || badge("Free", "ok")}<span class="sp"></span>${btn("Install", { sm: true, icon: "imp" })}</div></div>`;
  const tray = () => `<div style="flex:none;margin:0 32px 20px;border:1px solid var(--line2);border-radius:12px;background:#151515;display:flex;flex-direction:column">
    <div class="x-row" style="padding:10px 14px;border-bottom:1px solid var(--line)">${I("imp", 15, "t-acc")}<b style="font-weight:650">Downloads</b><span class="x-b acc">1 active · 2 waiting</span><span class="sp"></span>${btn("Pause all", { sm: true, ghost: true })}<span class="x-ib" style="width:28px;height:28px">${I("chevD", 15)}</span></div>
    <div style="display:grid;grid-template-columns:1.3fr 1fr 1fr;">${QUEUE.slice(0, 3).map((q, i) => `<div style="padding:10px 14px;${i ? "border-left:1px solid var(--line);" : ""}display:flex;flex-direction:column;gap:6px;min-width:0"><div class="x-row" style="gap:8px">${ico(q.id, 22)}<b class="x-grow x-ell" style="font-size:12.5px;font-weight:600">${q.name}</b>${q.st === "ing" ? btn("Pause", { sm: true, icon: "pause" }) : q.st === "paused" ? btn("Resume", { sm: true, icon: "play" }) : btn("Start now", { sm: true })}<span class="x-ib" style="width:26px;height:26px" title="Cancel">${I("x", 13)}</span></div>${q.pct != null ? `<span class="ic-tbar">${tbar(q.pct, i ? 18 : 30)}<b style="color:var(--text)">${q.pct}%</b></span>` : `<span class="x-small">Waiting in queue · starts after Orpheus</span>`}<span class="x-small ${q.st === "paused" ? "t-warn" : ""}">${q.line}</span></div>`).join("")}</div>
  </div>`;
  const S = {};

  // =============== Concept 1: Tile Row ===============
  S.c1a = () => `
    ${head({ title: "Installs", sub: HOME_SUB, right: dlBtn() + btn("Check for updates", { pri: true, icon: "refresh" }) })}
    <div class="ic-tool">${filters()}</div>
    <div class="ic-body">
      <section><div class="ic-sec-h">My setup <small>installed and used most</small><span class="x-link">Manage all →</span></div>
        <div class="ic-setup" style="grid-template-columns:repeat(4,1fr)">${SETUP.map(su).join("")}</div></section>
      <section><div class="ic-sec-h">Categories <small>pick one to see its installs</small></div>
        <div class="ic-tiles" style="grid-template-columns:repeat(6,1fr)">${CATS.map((c, i) => tile(c, { hov: i === 1 })).join("")}${svcTile()}${updTile()}</div></section>
      <section><div class="ic-sec-h">One-click bundles <small>see the list, untick what you don't want, install all</small></div>
        <div class="x-grid3" style="gap:12px">${BUNDLES.map((b, i) => bundle(b, { pri: i === 0 })).join("")}</div></section>
      <section><div class="ic-sec-h">Recommended next <small>for this computer</small><span class="x-link">See all →</span></div>
        <div class="x-grid4" style="gap:12px">${SUGG.map(sugg).join("")}</div></section>
    </div>`;

  S.c1b = () => `
    ${head({ crumb: back(), title: `${vIcon()}Voice`, sub: VOICE_SUB, right: svcBtn() + dlBtn() })}
    <div class="ic-tool">${filters({ ph: "Search Voice", sort: true })}</div>
    <div class="ic-body" style="padding-top:14px;padding-bottom:14px;gap:14px">
      <div class="x-grid3" style="gap:12px;align-items:start">
        ${card(V("voicelab"))}${card(V("orpheus-ft"), { models: 1 })}${card(V("orpheus-pt"))}
        ${card(V("llamacpp"), { models: 2, svc: false })}${card(V("sherpa"), { models: 1 })}${card(V("whisper"))}
      </div>
    </div>
    ${tray()}
    ${toast("left:400px;top:20px")}`;

  // =============== Concept 2: Launcher ===============
  const dock = (x) => `<div style="display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0;text-align:center">${ico(x.id, 44)}<b style="font-size:12px;font-weight:600;white-space:nowrap">${x.name}</b>${x.st.replace("ic-st", "ic-st sm")}</div>`;
  S.c2a = () => `
    <div style="flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;padding:40px 0 0">
      <div style="width:880px;display:flex;flex-direction:column;gap:22px">
        <div style="text-align:center"><h1 style="font-size:28px;font-weight:650;letter-spacing:-.025em">Installs</h1><p class="x-small" style="font-size:13px;margin-top:6px">${HOME_SUB}</p></div>
        <div style="display:flex;flex-direction:column;gap:10px;align-items:center">${input("Search all installs: voice, Godot, whisper…", { cls: "grow", kbd: "Ctrl F" }).replace("x-in grow", "x-in grow\" style=\"height:46px;width:100%;font-size:14px")}
          <div class="x-row">${seg(["All", "Installed", "Not installed"], "All")}${chip("Free & open source only", { icon: "shield" })}${sel("Any size", { cls: "sm", icon: "db" })}</div></div>
        <div class="ic-tiles" style="grid-template-columns:repeat(6,1fr);gap:10px">${CATS.map((c, i) => tile(c, { sq: true, hov: i === 1 })).join("")}${svcTile({ sq: true })}${updTile({ sq: true })}</div>
        <section><div class="ic-sec-h" style="justify-content:center">My setup <small>installed and used most</small></div>
          <div style="display:grid;grid-template-columns:repeat(8,1fr);gap:4px;padding:16px 12px;border:1px solid var(--line);border-radius:16px;background:var(--surface)">${SETUP.map((x) => dock({ ...x, name: x.name.replace("Omnex voice lab", "Voice lab").replace("Docker Desktop", "Docker") })).join("")}</div></section>
        <section><div class="ic-sec-h" style="justify-content:center">One-click bundles</div>
          <div class="x-card">${BUNDLES.map((b, i) => `<div class="x-row" style="gap:12px;padding:10px 14px;${i ? "border-top:1px solid var(--line)" : ""}"><span class="ic-ti">${I(b.icon, 16)}</span><div class="x-grow"><b style="font-weight:650">${b.name}</b><div class="x-small">${b.sub} · ${b.have}</div></div>${X.stack(b.ids.slice(0, 5), 22)}<span class="x-small" style="width:96px;text-align:right">${b.n} items · ${b.size}</span>${btn("See list", { sm: true })}${btn("Install all", { sm: true, pri: i === 0, icon: "imp" })}</div>`).join("")}</div></section>
      </div>
    </div>
    <div class="ic-panel" style="position:absolute;bottom:20px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:8px 8px 8px 14px;border-radius:99px">${I("imp", 15, "t-acc")}<span style="font-size:12.5px">Orpheus 3B (voice copying)</span><span class="ic-tbar">${tbar(61, 14)}<b style="color:var(--text)">61%</b></span><span class="x-small">40 s left · 2 waiting</span>${btn("Open queue", { sm: true })}</div>`;

  const vrow = (it, o = {}) => `<div style="display:flex;gap:14px;padding:12px 16px;border-top:1px solid var(--line);${it.st === "ing" ? "background:linear-gradient(90deg,#1a1724,transparent 70%);" : ""}${o.open ? "background:#161616;" : ""}">
    ${ico(it.id, 38, it.st === "run" ? true : null)}
    <div class="x-grow" style="display:flex;flex-direction:column;gap:4px">
      <div class="x-row" style="gap:10px"><b style="font-weight:650;font-size:13.5px">${it.name}</b>${it.rec ? badge("Recommended", "acc") : ""}${stat(it)}</div>
      <div class="ic-purp">${it.purp}</div>
      ${it.st === "ing" ? `<div style="margin-top:4px">${prog(it.prog, { n: 40 })}</div>` : ""}
      ${o.open ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:6px">${X.svcLine(it)}<div class="ic-models" style="border:0;padding:0">${models(it).replace('<div class="ic-models">', "").replace(/<\/div>$/, "")}</div></div>` : ""}
    </div>
    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex:none;width:${o.open ? 330 : 300}px">
      <span class="ic-meta">${it.size}<span class="sep">|</span>${it.lic}${it.ver ? `<span class="sep">|</span>v${it.ver}` : ""}</span>
      ${X.actsFor(it, { full: o.open }).replace('<span class="sp"></span>', "").replace('class="ic-acts"', 'class="ic-acts" style="justify-content:flex-end"')}
    </div>
  </div>`;
  S.c2b = () => `
    <div style="position:absolute;inset:0;background:#0b0b0b"></div>
    <div style="position:absolute;inset:14px 14px 0;background:var(--bg);border:1px solid var(--line2);border-bottom:0;border-radius:16px 16px 0 0;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 -10px 40px rgba(0,0,0,.6)">
      <div style="display:flex;align-items:center;gap:12px;padding:16px 24px;border-bottom:1px solid var(--line)">${btn("Back", { icon: "back" })}<kbd>Esc</kbd><span style="width:8px"></span>${vIcon(34)}<div style="white-space:nowrap"><b style="font-size:18px;font-weight:650">Voice</b><div class="x-small">${VOICE_SUB}</div></div><span class="sp"></span>${input("Search Voice", { w: 180, cls: "sm" })}${chip("Open source only", { icon: "shield", on: true })}${sel("Recommended first", { cls: "sm", icon: "sort" })}</div>
      <div class="x-row" style="gap:12px;margin:14px 24px 0;padding:10px 14px;border:1px solid #2c3d34;background:#131a16;border-radius:10px;color:#b9d1c3;font-size:12.5px">${dot("ok")}<b style="color:var(--text)">4 voice servers running</b><span>ports 8081 · 8090 · 8091 · 8094 · 8095</span><span>7.5 GB memory</span><span class="sp"></span>${btn("Stop all", { sm: true })}${btn("Running services", { sm: true, icon: "server" })}</div>
      <div style="flex:1;min-height:0;margin:14px 24px 0;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface)">
        ${[V("voicelab"), V("orpheus-ft"), V("orpheus-pt"), V("llamacpp"), V("whisper"), V("chatterbox")].map((it, i) => vrow(it, { open: it.id === "orpheus-ft" })).join("").replace('border-top:1px solid var(--line);', "")}
      </div>
      <div style="display:flex;align-items:center;gap:12px;padding:10px 24px;border-top:1px solid var(--line2);background:#151515;margin-top:14px">${I("imp", 15, "t-acc")}<b style="font-size:12.5px">Downloads</b>${ico("orpheus-pt", 22)}<span style="font-size:12.5px">Orpheus 3B (voice copying)</span><span class="ic-tbar">${tbar(61, 24)}<b style="color:var(--text)">61%</b></span><span class="x-small">24 MB/s · about 40 s left</span><span class="sp"></span><span class="x-small">2 waiting</span>${btn("Pause", { sm: true, icon: "pause" })}${btn("Cancel", { sm: true, ghost: true })}${btn("Open queue", { sm: true })}</div>
    </div>
    ${toast("right:40px;bottom:66px")}`;

  // =============== Concept 3: Side Rail ===============
  const railSec = (title, right, body) => `<div style="padding:14px 18px;border-bottom:1px solid var(--line)"><div class="ic-sec-h" style="margin-bottom:10px">${title}<span style="margin-left:auto;text-transform:none;letter-spacing:0;font-weight:500">${right}</span></div>${body}</div>`;
  const railSetup = (n = 6) => `<div class="x-gap8">${SETUP.slice(0, n).map((x) => `<div class="x-row" style="gap:10px">${ico(x.id, 26)}<span class="x-grow x-ell" style="font-size:12.5px;font-weight:600">${x.name}</span>${x.st}</div>`).join("")}</div>`;
  const railSvc = (rows) => `<div class="x-gap8">${rows.map(([id, n, port, mem, on]) => `<div class="x-row" style="gap:10px">${dot(on ? "ok" : "")}<span class="x-grow x-ell" style="font-size:12.5px">${n}</span><span class="mono t-mut" style="font-size:11px">:${port}</span><span class="x-small" style="width:62px;text-align:right">${mem}</span><span class="x-ib" style="width:24px;height:24px">${I(on ? "stop" : "play", 12)}</span></div>`).join("")}</div>`;
  const SVCR = [["voicelab", "Orpheus clone API", "8095", "1.2 GB", 1], ["voicelab", "Orpheus speech API", "8091", "640 MB", 1], ["llamacpp", "llama-server (2)", "8090", "5.7 GB", 1], ["whisper", "whisper.cpp", "8081", "1.1 GB", 1], ["lmstudio", "LM Studio", "1234", "5.4 GB", 1], ["chatterbox", "Chatterbox", "8092", "—", 0]];
  const rail = (o) => `<aside style="width:340px;flex:none;border-left:1px solid var(--line);background:#131313;display:flex;flex-direction:column;overflow:hidden">${o}</aside>`;
  S.c3a = () => `<div style="flex:1;min-height:0;display:flex">
    <div style="flex:1;min-width:0;display:flex;flex-direction:column">
      ${head({ title: "Installs", sub: "43 items · 29 installed · 2 updates", right: btn("Check for updates", { pri: true, icon: "refresh" }) })}
      <div class="ic-tool">${input("Search all installs", { cls: "grow sm", kbd: "Ctrl F" })}${seg(["All", "Installed", "Not installed"], "All")}${chip("Open source only", { icon: "shield" })}${sel("Any size", { cls: "sm", icon: "db" })}</div>
      <div class="ic-body" style="padding-top:18px">
        <section><div class="ic-sec-h">Categories</div><div class="ic-tiles" style="grid-template-columns:repeat(4,1fr);gap:10px">${CATS.map((c, i) => tile(c, { hov: i === 1, meter: true })).join("")}</div></section>
        <section><div class="ic-sec-h">One-click bundles <small>3 ready</small></div>
          <div class="x-card" style="border-color:#4b3c78;box-shadow:0 0 0 1px #4b3c78">
            <div class="x-row" style="gap:12px;padding:12px 14px;border-bottom:1px solid var(--line)"><span class="ic-ti">${I("voice", 16)}</span><div class="x-grow"><b style="font-weight:650">Local voice setup</b><div class="x-small">Orpheus, Kokoro, Whisper and the servers · 9 items</div></div>${I("chevU", 16, "t-mut")}</div>
            <div style="padding:12px 14px;display:flex;flex-direction:column;gap:10px">
              ${blist([0, 1, 2, 3, 5, 6, 7].map((i) => X.BL[i]))}
              <div class="x-row" style="gap:10px"><span class="x-small">Folder</span>${input("", { value: "G:\\OmnexWork\\voicelab", icon: "folder", cls: "sm", w: 250 })}${btn("Change", { sm: true })}<span class="sp"></span><span class="x-small">1 to install · <b style="color:var(--text)">2.3 GB</b></span>${btn("Install all", { pri: true, icon: "imp" })}</div>
            </div>
          </div>
          <div class="x-grid2" style="gap:10px;margin-top:10px">${BUNDLES.slice(1).map((b) => `<div class="x-card x-row" style="gap:12px;padding:10px 14px"><span class="ic-ti">${I(b.icon, 16)}</span><div class="x-grow"><b style="font-weight:650">${b.name}</b><div class="x-small">${b.n} items · ${b.size} · ${b.have}</div></div>${I("chevD", 16, "t-mut")}</div>`).join("")}</div>
        </section>
      </div>
    </div>
    ${rail(railSec("My setup", `<span class="x-link">All →</span>`, railSetup(6)) + railSec("Running services", "6 running · 14.9 GB", railSvc(SVCR)) + railSec("Updates", "2 ready · 1.6 GB", `<div class="x-gap8">${[["claude-cli", "Claude Code", "2.1.4 → 2.1.6"], ["whisper", "whisper.cpp", "1.7.4 → 1.8.2"]].map(([id, n, v]) => `<div class="x-row" style="gap:10px">${ico(id, 26)}<div class="x-grow"><b style="font-size:12.5px;font-weight:600">${n}</b><div class="x-small">${v}</div></div>${btn("Update", { sm: true })}</div>`).join("")}</div>`) + railSec("Downloads", "Queue empty", `<div class="x-small" style="display:flex;gap:8px;align-items:center">${I("okc", 15, "t-ok")}Last: SNAC decoder/encoder · Verified ✓</div>`))}
  </div>`;

  S.c3b = () => `<div style="flex:1;min-height:0;display:flex">
    <div style="flex:1;min-width:0;display:flex;flex-direction:column">
      ${head({ crumb: back("All categories"), title: `${vIcon()}Voice`, sub: VOICE_SUB, right: "" })}
      <div class="ic-tool">${input("Search Voice", { cls: "grow sm" })}${seg(["All", "Installed", "Not installed"], "All")}${sel("Recommended first", { cls: "sm", icon: "sort" })}</div>
      <div class="ic-body" style="padding-top:16px">
        <div class="x-grid2" style="gap:12px;align-items:start">
          <div class="x-gap12">${card(V("voicelab"))}${card(V("orpheus-pt"))}${card(V("sherpa"), { svc: false })}</div>
          <div class="x-gap12">${card(V("orpheus-ft"), { models: 1 })}${card(V("whisper"))}</div>
        </div>
      </div>
    </div>
    ${rail(railSec("Running services", `<span class="x-link">Open view →</span>`, `<table class="ic-svt" style="font-size:11.5px"><colgroup><col><col style="width:52px"><col style="width:70px"><col style="width:34px"></colgroup><tr><th>Voice</th><th>Port</th><th>Memory</th><th></th></tr>${[["Orpheus clone API", "8095", "1.2 GB", 1], ["Orpheus speech API", "8091", "640 MB", 1], ["llama · voices", "8090", "2.9 GB", 1], ["llama · copying", "8094", "2.8 GB", 1], ["whisper.cpp", "8081", "1.1 GB", 1], ["Chatterbox", "8092", "—", 0]].map(([n, p, m, on]) => `<tr><td><span class="x-row">${dot(on ? "ok" : "")}<span class="x-ell">${n}</span></span></td><td class="mono">${p}</td><td>${m}</td><td class="r"><span class="x-ib" style="width:24px;height:24px">${I(on ? "stop" : "play", 12)}</span></td></tr>`).join("")}</table><div class="x-row" style="margin-top:10px">${btn("Stop all voice", { sm: true })}${btn("Start Chatterbox", { sm: true, icon: "play" })}</div>`)
      + railSec("Downloads", `<span class="x-b acc">1 active · 2 waiting</span>`, `<div class="x-gap12">${QUEUE.slice(0, 3).map((q) => `<div style="display:flex;flex-direction:column;gap:5px"><div class="x-row" style="gap:8px">${ico(q.id, 22)}<b class="x-grow" style="font-size:12.5px;font-weight:600">${q.name}</b><span class="x-ib" style="width:24px;height:24px" title="${q.st === "ing" ? "Pause" : q.st === "paused" ? "Resume" : "Start now"}">${I(q.st === "ing" ? "pause" : "play", 12)}</span><span class="x-ib" style="width:24px;height:24px" title="Cancel">${I("x", 12)}</span></div>${q.pct != null ? `<span class="ic-tbar">${tbar(q.pct, 26)}<b style="color:var(--text)">${q.pct}%</b></span>` : ""}<span class="x-small ${q.st === "paused" ? "t-warn" : ""}">${q.line}</span></div>`).join("")}</div>`)
      + railSec("My setup", "", `<div class="x-small">Collapsed while a category is open. ${X.stack(["voicelab", "lmstudio", "claude-cli", "whisper", "docker", "git"], 22)}</div>`))}
    ${toast("left:420px;bottom:24px;width:360px", { t: "SNAC installed", s: "Verified ✓ SHA-256 matches" })}
  </div>`;

  // =============== Concept 4: Bento ===============
  const setupRow = (x, cat, used, act) => `<div class="x-row" style="gap:12px;padding:9px 14px;border-top:1px solid var(--line)">${ico(x.id, 30)}<div class="x-grow" style="min-width:0"><b style="font-weight:600">${x.name}</b> ${x.b ?? ""}<div class="x-small">${cat}</div></div><div style="width:150px">${x.st}</div><div style="width:130px" class="x-row">${meter(used, "acc thin")}</div>${act}</div>`;
  S.c4a = () => `
    ${head({ title: "Installs", sub: HOME_SUB, right: svcBtn() + dlBtn() + btn("Check for updates", { pri: true, icon: "refresh" }) })}
    <div class="ic-tool">${filters()}</div>
    <div class="ic-body">
      <div class="ic-tiles" style="grid-template-columns:repeat(6,1fr);gap:10px">${CATS.map((c, i) => tile(c, { hov: i === 1 })).join("")}${svcTile()}${updTile()}</div>
      <div style="flex:1;min-height:0;display:grid;grid-template-columns:7fr 5fr;gap:14px">
        <div class="x-card" style="display:flex;flex-direction:column;overflow:hidden"><div class="x-row" style="padding:12px 14px"><b style="font-weight:650">My setup</b><span class="x-small">installed, used most first</span><span class="sp"></span><span class="x-small" style="width:150px">Status</span><span class="x-small" style="width:130px">Use this week</span><span style="width:78px"></span></div>
          ${[[SETUP[0], "Voice", 92, btn("Open", { sm: true })], [SETUP[1], "AI & models", 80, btn("Open", { sm: true })], [SETUP[2], "Coding & Game dev", 74, btn("Update", { sm: true, pri: true })], [SETUP[3], "Voice", 55, btn("Update", { sm: true, pri: true })], [SETUP[4], "Media, Remote & System", 50, btn("Open", { sm: true })], [SETUP[5], "Coding & Game dev", 41, btn("Open", { sm: true })], [SETUP[6], "Media, Remote & System", 30, btn("Open", { sm: true })], [SETUP[7], "AI & models", 9, btn("Start", { sm: true })]].map(([x, c, u, a]) => setupRow(x, c, u, `<span style="width:78px;display:flex;justify-content:flex-end">${a}</span>`)).join("")}
          <div class="x-row" style="margin-top:auto;padding:10px 14px;border-top:1px solid var(--line)"><span class="x-small">Showing 8 of 29 installed</span><span class="sp"></span><span class="x-link">Show all installed →</span></div>
        </div>
        <div class="x-card" style="display:flex;flex-direction:column;overflow:hidden"><div class="x-row" style="padding:12px 14px"><b style="font-weight:650">One-click bundles</b><span class="sp"></span><span class="x-small">Show list, then install</span></div>
          <div style="padding:0 14px 14px;display:flex;flex-direction:column;gap:10px">${BUNDLES.map((b, i) => bundle(b, { pri: i === 0, maxIcons: 6 }).replace('class="ic-bundle"', 'class="ic-bundle" style="padding:12px 14px;gap:8px;background:#151515"')).join("")}</div>
          <div class="x-row" style="margin-top:auto;padding:10px 14px;border-top:1px solid var(--line)">${I("plus", 14, "t-mut")}<span class="x-small">Make your own bundle from any installs</span></div></div>
      </div>
    </div>`;

  const lrow = (it, on) => `<div class="x-li ${on ? "on" : ""}" style="min-height:56px">${ico(it.id, 32, it.st === "run" ? true : null)}<div class="x-li-t"><b>${it.name}</b>${it.st === "ing" ? `<span class="ic-tbar" style="font-size:10.5px">${tbar(it.prog.pct, 16)}<b style="color:var(--text)">${it.prog.pct}%</b></span>` : `<small>${stat(it)}</small>`}</div><span class="x-li-r">${it.size}</span></div>`;
  S.c4b = () => {
    const it = V("orpheus-ft");
    return `
    ${head({ crumb: back(), title: `${vIcon()}Voice`, sub: VOICE_SUB, right: svcBtn() + dlBtn() })}
    <div style="flex:1;min-height:0;display:flex;margin:16px 32px 24px;border:1px solid var(--line);border-radius:12px;overflow:hidden">
      <div style="width:330px;flex:none;border-right:1px solid var(--line);background:#131313;display:flex;flex-direction:column">
        <div style="padding:12px">${input("Search Voice", { cls: "grow sm" })}<div class="x-row" style="margin-top:8px">${seg(["All", "Installed", "Not installed"], "All", { cls: "sm" })}</div></div>
        <div style="flex:1;min-height:0;padding:0 8px;overflow:hidden">${VOICE.slice(0, 9).map((x) => lrow(x, x.id === "orpheus-ft")).join("")}</div>
        <div style="border-top:1px solid var(--line);padding:10px 12px;display:flex;align-items:center;gap:8px;font-size:12px">${I("imp", 14, "t-acc")}<span class="x-grow">Downloads: 1 active, 2 waiting</span>${btn("Open", { sm: true })}</div>
      </div>
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden">
        <div style="display:flex;align-items:center;gap:16px;padding:20px 24px;border-bottom:1px solid var(--line)">${ico(it.id, 52, true)}<div class="x-grow"><div class="x-row" style="gap:10px"><b style="font-size:19px;font-weight:650">${it.name}</b>${badge("Recommended", "acc")}${badge("Apache-2.0")}${badge("Free", "ok")}</div><div class="x-small" style="margin-top:4px">${it.purp}</div></div></div>
        <div style="padding:16px 24px;display:flex;flex-direction:column;gap:16px;overflow:hidden">
          <div class="ic-acts">${btn("Open", { icon: "external" })}${btn("Show folder", { icon: "folder" })}${btn("Update", { icon: "up" })}${btn("Move to another drive", { icon: "fwd" })}${btn("Uninstall", { danger: true, icon: "trash" })}</div>
          <div class="x-card" style="padding:14px 16px;display:flex;flex-direction:column;gap:10px;background:#131a16;border-color:#2c3d34"><div class="x-row" style="gap:10px">${dot("ok")}<b>Server running</b><span class="x-small">llama-server · port 8090 · 2.9 GB GPU memory · up 2 h 14 m</span><span class="sp"></span>${btn("Restart", { sm: true, icon: "refresh" })}${btn("Stop", { sm: true, icon: "stop" })}</div>
            <div class="x-pre" style="font-size:11px;line-height:1.6;color:#9fb5a8">[12:41:07] model loaded: orpheus-3b-0.1-ft-Q4_K_M.gguf (33 layers on GPU)\n[12:41:08] listening on 127.0.0.1:8090\n[14:52:31] speech request · tara · 2.4 s audio in 0.9 s</div></div>
          <div class="x-grid2" style="gap:16px;align-items:start">
            <div><div class="ic-sec-h">Models for this</div><div class="x-card">${[["orpheus-3b-0.1-ft-Q4_K_M.gguf", "2.3 GB", "In use"], ["orpheus-3b-0.1-ft-Q8_0.gguf", "3.5 GB", "Not installed"]].map(([f, s, t], i) => `<div class="x-row" style="gap:10px;padding:10px 12px;${i ? "border-top:1px solid var(--line)" : ""}">${I("layers", 14, "t-dim")}<span class="mono x-grow x-ell" style="font-size:11.5px">${f}</span><span class="x-small">${s}</span>${i ? btn("Get", { sm: true }) : `<span class="x-b ok">${t}</span>`}</div>`).join("")}</div><div class="x-small" style="margin-top:8px">Also listed in AI &amp; models.</div>
              <div class="ic-sec-h" style="margin-top:18px">Ready voices <small>tap to hear</small></div><div class="x-row x-wrap" style="gap:6px">${["tara", "leah", "jess", "leo", "dan", "mia", "zac", "zoe"].map((v) => chip(v, { icon: "play" })).join("")}</div></div>
            <div><div class="ic-sec-h">Details</div>${kv([["Folder", `<span class="mono">G:\\OmnexWork\\models</span>`], ["Size on disk", "2.3 GB"], ["Version", "0.1 ft · Q4_K_M"], ["Needs", `${badge("llama.cpp ✓", "ok")} ${badge("SNAC ✓", "ok")}`], ["Checksum", `<span class="t-ok">Verified ✓ SHA-256</span>`], ["Source", "Hugging Face (canopylabs)"], ["Used by", "Voice control, Voice Studio"]], { w: 100 })}</div>
          </div>
        </div>
      </div>
    </div>
    ${toast("right:44px;bottom:36px")}`;
  };

  // =============== Concept 5: Manager ===============
  const panelTabs = (on) => `<div style="display:flex;align-items:center;gap:22px;padding:0 20px;height:40px;border-bottom:1px solid var(--line)">${[["Downloads", "3"], ["Running services", "6"], ["Log", ""]].map(([t, n]) => `<span style="display:flex;align-items:center;gap:8px;height:40px;font-weight:600;font-size:12.5px;${t === on ? "color:var(--text);box-shadow:inset 0 -2px 0 var(--accent-soft)" : "color:var(--muted)"}">${t}${n ? `<em style="font-style:normal;font-size:11px;padding:1px 7px;border-radius:99px;background:${t === on ? "var(--accent-deep)" : "var(--surface2)"};color:${t === on ? "var(--accent-soft)" : "var(--dim)"}">${n}</em>` : ""}</span>`).join("")}<span class="sp" style="flex:1"></span>${on === "Downloads" ? btn("Pause all", { sm: true, ghost: true }) : btn("Stop all", { sm: true, ghost: true })}<span class="x-ib" style="width:28px;height:28px">${I("chevD", 15)}</span></div>`;
  const bottomPanel = (on, body, h) => `<div style="flex:none;height:${h}px;border-top:1px solid var(--line2);background:#131313;display:flex;flex-direction:column">${panelTabs(on)}<div style="flex:1;min-height:0;overflow:hidden">${body}</div></div>`;
  const dlTable = () => `<table class="x-table dense" style="font-size:12px"><colgroup><col style="width:28%"><col><col style="width:80px"><col style="width:120px"><col style="width:140px"></colgroup>${QUEUE.slice(0, 3).map((q) => `<tr><td><div class="x-cell">${ico(q.id, 22)}<span>${q.name}</span></div></td><td>${q.pct != null ? `<span class="ic-tbar">${tbar(q.pct, 30)}<b style="color:var(--text)">${q.pct}%</b></span>` : `<span class="t-mut">Waiting in queue</span>`}</td><td class="t-mut">${q.st === "ing" ? "24 MB/s" : q.st === "paused" ? "Paused" : "—"}</td><td class="t-mut">${q.st === "ing" ? "about 40 s left" : q.st === "wait" ? "18 MB" : "16 of 132 MB"}</td><td class="r">${q.st === "ing" ? btn("Pause", { sm: true }) : q.st === "paused" ? btn("Resume", { sm: true }) : btn("Start now", { sm: true })} <span class="x-ib" style="width:28px;height:28px;vertical-align:middle" title="Cancel">${I("x", 14)}</span></td></tr>`).join("")}</table>`;
  const mtile = (c, on) => `<div class="ic-tile row ${on ? "hov" : ""}" style="padding:10px 12px"><span class="ic-ti" style="width:30px;height:30px">${I(c.icon, 16)}</span><div style="min-width:0;flex:1"><b style="font-size:12.5px">${c.name}</b><small>${c.n} items · ${c.inst} installed</small></div></div>`;
  S.c5a = () => `
    ${head({ title: "Installs", sub: HOME_SUB, right: btn("Check for updates", { pri: true, icon: "refresh" }) })}
    <div class="ic-tool">${filters()}</div>
    <div class="ic-body" style="gap:14px;padding-top:16px;padding-bottom:14px">
      <div class="ic-tiles" style="grid-template-columns:repeat(6,1fr);gap:10px">${CATS.map((c, i) => mtile(c, i === 1)).join("")}${mtile({ name: "Running services", icon: "server", n: 6, inst: 6 }, false).replace("6 items · 6 installed", "6 running · 14.9 GB").replace('class="ic-ti"', 'class="ic-ti gray"')}${mtile({ name: "Updates", icon: "up", n: 2, inst: 2 }, false).replace("2 items · 2 installed", "2 ready · 1.6 GB").replace('class="ic-ti"', 'class="ic-ti gray"')}</div>
      <div class="x-row" style="gap:10px"><span class="ic-sec-h" style="margin:0;width:150px">One-click bundles</span>${BUNDLES.map((b, i) => `<div class="x-card x-row" style="flex:1;min-width:0;gap:10px;padding:8px 8px 8px 12px">${I(b.icon, 15, "t-acc")}<div class="x-grow" style="min-width:0"><b style="font-weight:650;font-size:12.5px">${b.name}</b><div class="x-small">${b.n} items · ${b.size} · ${b.have}</div></div>${btn("See list", { sm: true, pri: i === 0 })}</div>`).join("")}</div>
      <div class="x-card" style="flex:1;min-height:0;overflow:hidden"><div class="x-row" style="padding:10px 14px;border-bottom:1px solid var(--line)"><b style="font-weight:650">My setup</b><span class="x-small">29 installed · used most first</span><span class="sp"></span>${chip("Updates 2", { on: true })}${chip("Running 6")}</div>
        <table class="x-table dense"><colgroup><col style="width:21%"><col style="width:16%"><col style="width:15%"><col style="width:8%"><col style="width:8%"><col><col style="width:130px"></colgroup><tr><th>Name</th><th>Category</th><th>Status</th><th>Version</th><th>Size</th><th>Folder</th><th></th></tr>
        ${[[SETUP[0], "Voice", "5.13", "1.9 GB", "G:\\OmnexWork\\voicelab", "Open"], [SETUP[1], "AI & models", "0.3.36", "540 MB", "C:\\Program Files\\LM Studio", "Open"], [SETUP[2], "Coding & Game dev", "2.1.4", "180 MB", "C:\\Users\\Alex\\.local\\bin", "Update"], [SETUP[3], "Voice", "1.7.4", "1.6 GB", "G:\\OmnexWork\\whisper", "Update"], [SETUP[4], "Media, Remote & System", "4.37.1", "2.1 GB", "C:\\Program Files\\Docker", "Open"], [SETUP[5], "Coding & Game dev", "2.47.1", "350 MB", "C:\\Program Files\\Git", "Open"], [SETUP[6], "Media, Remote & System", "1.78.1", "90 MB", "C:\\Program Files\\Tailscale", "Open"]].map(([x, c, v, sz, f, a]) => `<tr><td><div class="x-cell">${ico(x.id, 22)}<b>${x.name}</b>${x.b ?? ""}</div></td><td class="t-mut">${c}</td><td>${x.st}</td><td class="t-mut">${v}</td><td class="t-mut">${sz}</td><td class="mono t-mut" style="font-size:11px">${f}</td><td class="r">${btn(a, { sm: true, pri: a === "Update" })} <span class="x-ib" style="width:28px;height:28px;vertical-align:middle">${I("more", 15)}</span></td></tr>`).join("")}</table></div>
    </div>
    ${bottomPanel("Downloads", dlTable(), 168)}`;

  const trow = (it, o = {}) => `<tr ${o.open ? 'class="sel"' : ""}><td><div class="x-cell">${I(o.open ? "chevD" : "chevR", 13, "t-dim")}${ico(it.id, 26, it.st === "run" ? true : null)}<span><b>${it.name}</b>${it.rec ? " " + badge("Recommended", "acc") : ""}<br><small class="t-mut">${it.purp}</small></span></div></td><td>${it.st === "ing" ? `<span class="ic-tbar">${tbar(it.prog.pct, 12)}<b style="color:var(--text)">${it.prog.pct}%</b></span><br><small class="t-mut">24 MB/s · 40 s left</small>` : stat(it)}</td><td class="t-mut">${it.size}</td><td class="t-mut">${it.lic}</td><td class="r">${it.st === "ing" ? btn("Pause", { sm: true }) : it.st === "miss" ? btn("Install", { sm: true, pri: true }) : it.st === "upd" ? btn("Update", { sm: true, pri: true }) : it.svc ? btn(it.st === "run" ? "Stop" : "Start", { sm: true, icon: it.st === "run" ? "stop" : "play" }) : btn("Open", { sm: true })} <span class="x-ib" style="width:28px;height:28px;vertical-align:middle">${I("more", 15)}</span></td></tr>
    ${o.open ? `<tr class="sel"><td colspan="5" style="height:auto;padding:4px 16px 14px 50px;white-space:normal"><div style="display:grid;grid-template-columns:1.1fr 1fr 1.2fr;gap:16px">
      <div class="ic-svc" style="align-self:start">${dot("ok")}<span>Port <b>8090</b></span><span>Memory <b>2.9 GB GPU</b></span><span>Up <b>2 h 14 m</b></span></div>
      <div class="ic-models" style="border:0;padding:0">${models(it).replace('<div class="ic-models">', "").replace(/<\/div>$/, "")}<div class="x-small">Folder <span class="mono">G:\\OmnexWork\\models</span> · <span class="t-ok">Verified ✓</span></div></div>
      <div class="ic-acts" style="align-self:start">${btn("Open", { sm: true })}${btn("Show folder", { sm: true, icon: "folder" })}${btn("Update", { sm: true })}${btn("Move to another drive", { sm: true })}${btn("Uninstall", { sm: true, danger: true })}</div></div></td></tr>` : ""}`;
  S.c5b = () => `
    <div style="flex:none;padding:18px 32px 16px;background:linear-gradient(180deg,#1a1724,#111 100%);border-bottom:1px solid #2d2545;display:flex;align-items:center;gap:14px">${btn("Back", { icon: "back" })}<span class="x-small">Installs /</span>${vIcon(36)}<div class="x-grow"><b style="font-size:20px;font-weight:650;letter-spacing:-.02em">Voice</b><div class="x-small">${VOICE_SUB}</div></div>${btn("Update all (1)", { icon: "up" })}${btn("Install missing (1)", { pri: true, icon: "imp" })}</div>
    <div class="ic-tool" style="padding-top:14px">${filters({ ph: "Search Voice", sort: true })}</div>
    <div style="flex:1;min-height:0;margin:14px 32px 14px;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface)">
      <table class="x-table tall"><colgroup><col><col style="width:200px"><col style="width:80px"><col style="width:140px"><col style="width:140px"></colgroup><tr><th>Name</th><th>Status</th><th>Size</th><th>License</th><th></th></tr>
      ${[V("voicelab"), V("orpheus-ft"), V("orpheus-pt"), V("llamacpp"), V("whisper")].map((it) => trow(it, { open: it.id === "orpheus-ft" })).join("")}</table>
    </div>
    ${bottomPanel("Running services", `<div style="padding:0 10px">${svcTable({ max: 4, colLabel: "Status", w1: 34, wPort: 90, wMem: 120, wAct: 90, up: true })}</div>`, 216)}
    ${toast("right:48px;bottom:246px")}`;

  window.SCREENS = S;
})();
