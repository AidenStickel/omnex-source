// The 5 Downloads concepts, 2 screens each: a = another page (AI Chat or Installs) with the bottom bar
// mid-download, b = the full Downloads page. Each screen returns { main, bar, over, pill }; screen.html puts
// main inside the real Omnex shell (window.K.shell) and the bar along the bottom of the window.
(() => {
  const { I, btn, chip, badge, dot, seg, input, sel, tog } = window.K;
  const D = window.DL;
  const { ico, tag, line, NOW, NEXT, QUEUE_SUM, PAUSED, FAILED, DONE, SUB, graph, STATS, stat, nextRow, badRow, doneRow, hero, toast, limit, gameMode, autoNote, menu, chat } = D;
  const BAD = [...PAUSED, ...FAILED];
  const callout = (n, text, style) => `<span class="dl-callout" data-n="${n}" style="${style}">${text}</span>`;
  const head = (o = {}) => `<div class="dl-head"><div class="x-grow"><h1>${o.title ?? "Downloads"}</h1><p>${o.sub ?? SUB}</p></div><div class="dl-acts">${o.right ?? limit() + gameMode() + btn("Pause all", { icon: "pause" })}</div></div>`;
  const S = {};

  // =============== Concept 1: Steam Strip ===============
  const bar1 = () => `<div class="dl-bar b1">
    <span class="b1-side">${I("installs", 15)}<span>Get more in Installs</span></span>
    <span class="sp"></span>
    <div class="b1-mid">
      <div class="b1-top"><span class="b1-lab">Downloads</span>${ico(NOW.id, 16)}<b>${NOW.name}</b><span class="t-blue" style="font-weight:650">${NOW.pct}%</span><span class="sp"></span><span class="t-mut">${NOW.speed} · ${NOW.eta}</span><span class="b1-more">+5 more</span></div>
      ${line(NOW.pct, "blue hair")}
    </div>
    <span class="sp"></span>
    <span class="b1-side r"><span class="t-mut">Auto-updates on</span><span class="dl-ib" title="Pause all" style="width:26px;height:26px">${I("pause", 13)}</span></span>
  </div>`;
  S.d1a = () => ({ main: chat(), bar: bar1(), over: callout(1, "Click to open Downloads", "left:292px;bottom:50px") });

  S.d1b = () => ({
    main: `${head()}
    <div class="p1-graph dl-card">${graph(856, 150)}<div class="p1-stats">${STATS.map(stat).join("")}<div class="p1-legend"><span><i class="dl-key net"></i>Network</span><span><i class="dl-key disk"></i>Disk</span></div></div></div>
    <div class="p1-body">
      ${hero({ blue: true, s: 60 })}
      <section><div class="dl-sec">Up next <small>${QUEUE_SUM} · drag to reorder</small><span class="sp"></span>${autoNote()}</div>
        <div class="dl-rows">${NEXT.map((q, i) => nextRow(q, i)).join("")}</div></section>
      <div class="p1-two">
        <section><div class="dl-sec">Failed and paused <small>3</small><span class="sp"></span><span class="x-link">Retry all</span></div><div class="dl-rows">${BAD.map((q) => badRow(q, { tag: false })).join("")}</div></section>
        <section><div class="dl-sec">Finished <small>7 today · 2.7 GB</small><span class="sp"></span><span class="x-link">Show all 7</span><span class="x-link" style="color:var(--muted)">Clear list</span></div><div class="dl-rows">${DONE.slice(0, 3).map((q) => doneRow(q, { tag: false })).join("")}</div></section>
      </div>
    </div>`,
    bar: bar1(),
  });

  // =============== Concept 2: Launcher Segments ===============
  const bar2 = () => `<div class="dl-bar b2">
    <div class="b2-cell b2-a"><span class="ic-ti" style="width:30px;height:30px">${I("imp", 16)}</span><div><b>Downloads</b><small>1 of 6 · one at a time</small></div></div>
    <div class="b2-cell b2-b">${ico(NOW.id, 30)}<div class="b2-now"><div class="x-row" style="gap:8px"><b>${NOW.name}</b>${tag(NOW.t)}<span class="sp"></span><span class="t-mut" style="white-space:nowrap">${NOW.done} of ${NOW.size} · ${NOW.speed} · ${NOW.eta}</span></div>${line(NOW.pct, "mid")}</div><b class="b2-pct">${NOW.pct}%</b><span class="dl-ib bd" title="Pause">${I("pause", 13)}</span><span class="dl-ib" title="Cancel">${I("x", 13)}</span></div>
    <div class="b2-cell b2-c"><small class="b2-lab">Up next</small>${NEXT.slice(0, 2).map((q) => `<span class="b2-mini">${ico(q.id, 20)}<span>${q.name.replace(" (speech model)", "").replace("Docker Desktop 4.37.1", "Docker Desktop")}</span><small>${q.size}</small></span>`).join("")}<span class="x-b solid">+3</span></div>
    <div class="b2-cell b2-d">${btn("Open", { sm: true })}${I("chevR", 14, "t-dim")}</div>
  </div>`;
  // The Installs page (Launcher look) from docs/installs-concepts, without its old download pill.
  const installsHome = () => (window.INSTALLS_C2A ? window.INSTALLS_C2A() : "").replace(/<div class="ic-panel" style="position:absolute;bottom:20px[\s\S]*$/, "").replace("padding:40px 0 0", "padding:28px 0 0");
  S.d2a = () => ({ main: installsHome(), bar: bar2(), over: callout(1, "Every Install button adds to this queue", "left:880px;bottom:64px") });

  const sq = (icon, name, count, o = {}) => `<div class="ic-tile sq ${o.hov ? "hov" : ""}" style="padding:16px 10px 12px">${o.tagN ? `<span class="ic-tn">${badge(o.tagN, o.tone ?? "acc")}</span>` : ""}<span class="ic-ti ${o.gray ? "gray" : ""}" style="width:42px;height:42px">${I(icon, 20)}</span><b>${name}</b><small>${count}</small></div>`;
  S.d2b = () => ({
    main: `<div class="p2-col">
      <div style="text-align:center"><h1 style="font-size:28px;font-weight:650;letter-spacing:-.025em;margin:0">Downloads</h1><p class="x-small" style="font-size:13px;margin-top:6px">${SUB}</p></div>
      <div class="x-row" style="justify-content:center;gap:8px">${input("Search downloads", { w: 300, cls: "sm", kbd: "Ctrl F" })}${seg(["All", "Apps", "AI models", "Omnex updates", "Library"], "All")}</div>
      <div class="ic-tiles" style="grid-template-columns:repeat(6,1fr);gap:10px">
        ${sq("imp", "Downloading", "62% · 55 s left", { hov: true })}${sq("listv", "Up next", "5 · 3.9 GB")}${sq("alert", "Failed & paused", "2 failed · 1 paused", { tagN: "3", tone: "bad" })}${sq("okc", "Finished", "7 today · 2.7 GB")}${sq("activity", "Speed graph", "24.6 MB/s now", { gray: true })}${sq("gauge", "Limits", "No limit · Game mode", { gray: true })}
      </div>
      <section><div class="dl-sec" style="justify-content:center">Now downloading</div>
        <div class="dl-hero">${ico(NOW.id, 52)}<div class="mid"><div class="t"><b>${NOW.name}</b>${tag(NOW.t)}<span class="dl-state">${NOW.pct}%</span></div><div class="meta">${NOW.kind} · ${NOW.from} → <span class="mono">${NOW.to}</span></div>${line(NOW.pct, "big")}<div class="nums"><b>${NOW.done}</b> of ${NOW.size}<span class="t-dim">·</span><b>${NOW.speed}</b><span class="t-dim">·</span>${NOW.eta}</div></div>
          <div class="p2-spark">${graph(200, 64, { pad: 4, ylabels: false, xlabels: false, disk: false, peak: false, vgrid: false })}<small>last 10 min · peak 41.2 MB/s</small></div><div class="right" style="gap:8px">${btn("Pause", { icon: "pause", sm: true })}<span class="dl-ib bd" title="Cancel">${I("x", 14)}</span></div></div></section>
      <section><div class="dl-sec" style="justify-content:center">Up next <small>${QUEUE_SUM} · drag to reorder</small></div>
        <div class="dl-rows">${NEXT.map((q, i) => nextRow(q, i, { drag: i === 2 })).join("")}</div></section>
      <div class="x-row" style="justify-content:center;gap:10px"><span class="dl-note">${I("refresh", 13, "t-ok")}Auto-updates enabled</span></div>
    </div>`,
    bar: bar2(),
    over: toast("right:24px;bottom:74px"),
  });

  // =============== Concept 3: Slide-up Tray ===============
  const bar3 = (open) => `<div class="dl-bar b3 ${open ? "open" : ""}">
    <span class="b3-tab">${I("imp", 14, "t-acc")}<b>Downloads</b>${I(open ? "chevD" : "chevU", 13, "t-dim")}</span>
    ${ico(NOW.id, 18)}<b>${NOW.name}</b>${line(NOW.pct, "b3-line")}<b>${NOW.pct}%</b><span class="t-mut">${NOW.speed} · ${NOW.eta}</span><span class="x-b solid">+5 more</span>
    <span class="sp"></span><span class="t-mut" style="display:inline-flex;align-items:center;gap:6px">${I("gauge", 13)}No speed limit</span><span class="b3-sep"></span><span class="t-acc" style="font-weight:600;display:inline-flex;align-items:center;gap:5px">Open page${I("external", 12)}</span>
  </div>`;
  const tray = () => `<div class="b3-tray">
    <div class="b3-th"><b style="font-size:14px">Downloads</b><span class="x-b acc">1 of 6</span><span class="t-mut x-small">3.9 GB left after this · about 3 min</span><span class="sp"></span>${limit()}${btn("Pause all", { sm: true, icon: "pause" })}${btn("Open Downloads page", { sm: true, pri: true })}<span class="dl-ib" title="Close">${I("chevD", 15)}</span></div>
    <div class="b3-tb">
      <div class="b3-now"><div class="x-row" style="gap:12px">${ico(NOW.id, 40)}<div class="x-grow"><div class="x-row" style="gap:8px"><b style="font-size:14px;font-weight:650">${NOW.name}</b>${tag(NOW.t)}</div><div class="x-small">${NOW.kind} · ${NOW.from}</div></div><b style="font-size:20px;font-weight:650">${NOW.pct}%</b></div>
        ${line(NOW.pct, "big")}<div class="x-row x-small" style="gap:6px"><b style="color:var(--text)">${NOW.done}</b> of ${NOW.size}<span class="t-dim">·</span><b style="color:var(--text)">${NOW.speed}</b><span class="t-dim">·</span>${NOW.eta}<span class="sp"></span>${btn("Pause", { sm: true, icon: "pause" })}<span class="dl-ib bd" title="Cancel">${I("x", 13)}</span></div>
        ${graph(372, 70, { pad: 4, ylabels: false, xlabels: false, vgrid: false })}</div>
      <div class="b3-q"><div class="dl-sec" style="margin-bottom:6px">Up next <small>drag to reorder</small></div><div class="dl-rows">${NEXT.slice(0, 4).map((q, i) => nextRow(q, i, { by: false, tag: false, eta: false })).join("")}</div><div class="x-small" style="margin-top:6px">+1 more: Godot 4.4 manual.pdf · 48 MB</div></div>
    </div>
    <div class="b3-tf">${chip("1 paused · Resume", { icon: "pause" })}<span class="x-chip" style="color:var(--bad);border-color:#4d2626">${I("alert", 13)}2 failed · Retry all</span><span class="sp"></span><span class="x-small">${I("check", 12, "t-ok")} 7 finished today · 2.7 GB</span></div>
  </div>`;
  S.d3a = () => ({ main: chat({ title: "Set up a local model for voice replies" }), bar: bar3(true), over: tray() + callout(1, "The strip slides up into this tray", "left:992px;bottom:330px") });

  const col = (title, small, rows, right = "") => `<section class="p3-col"><div class="dl-sec">${title} <small>${small}</small><span class="sp"></span>${right}</div><div class="dl-rows">${rows}</div></section>`;
  const cRow = (q, o = {}) => `<div class="dl-r ${o.on ? "on" : ""}">${o.grip ? D.grip : ""}${ico(q.id, 26)}<div class="nm"><b>${q.name}</b><small class="${o.cls ?? ""}">${o.sub ?? q.size}</small></div>${o.right ?? ""}</div>`;
  S.d3b = () => ({
    main: `${head()}
    <div class="p3-big dl-card">
      <div class="p3-kpis">${STATS.map(stat).join("")}<span class="sp"></span>${seg(["1 min", "10 min", "1 hour", "Today"], "10 min")}</div>
      ${graph(1066, 250, { max: 45 })}
    </div>
    <div class="p3-cols">
      ${col("Up next", "1 + 5 · drag to reorder", cRow(NOW, { on: true, sub: `<span class="t-acc">${NOW.pct}% · ${NOW.speed} · ${NOW.eta}</span>`, right: `<span class="dl-ib bd">${I("pause", 13)}</span>` }) + NEXT.map((q) => cRow(q, { grip: true, sub: `${q.size} · ${q.eta}`, right: `<span class="dl-ib">${I("up", 13)}</span>` })).join(""))}
      ${col("Failed and paused", "3", BAD.map((q) => cRow({ ...q, name: q.name.replace(" (GGUF)", "") }, { sub: q.st === "failed" ? (q.id === "lmstudio" ? "Connection lost at 71%" : "Checksum didn't match") : "Paused at 38% · 0.9 of 2.3 GB", cls: q.st === "failed" ? "t-bad" : "t-warn", right: q.st === "failed" ? btn("Retry", { sm: true }) : btn("Resume", { sm: true }) })).join(""), `<span class="x-link">Retry all</span>`).replace(/<\/section>$/, `<div class="dl-card p3-set"><div class="dl-sec" style="margin:0">When a download ends</div><div class="x-row">${chip("Pop-up note", { on: true, icon: "bell" })}${chip("Sound", { on: true })}${chip("Voice says it", { on: true, icon: "voice" })}</div><div class="x-small">Voice says it has its own switch in Voice settings.</div></div></section>`)}
      ${col("Finished", "7 today", DONE.slice(0, 7).map((q) => cRow(q, { sub: `${q.size} · ${q.took} · ${q.at}`, right: `<span class="dl-ib">${I("folder", 13)}</span>` })).join(""), `<span class="x-link">Show all</span>`)}
    </div>
    <div class="p3-foot">${autoNote()}<span class="sp"></span><span class="dl-note">${I("info", 13)}One download at a time</span></div>`,
    bar: bar3(false),
  });

  // =============== Concept 4: Status Bar Chips ===============
  const tb = (pct, n = 14) => { const k = Math.round((pct / 100) * n); return `<span class="b4-tb"><i>${"█".repeat(k)}</i>${"░".repeat(n - k)}</span>`; };
  const bar4 = () => `<div class="dl-bar b4">
    <span class="b4-c on">${I("imp", 13)}<b>Downloads</b></span>
    <span class="b4-c">${ico(NOW.id, 15)}${NOW.name}${tb(NOW.pct)}<b>${NOW.pct}%</b><span class="t-mut">${NOW.speed} · ${NOW.eta}</span></span>
    <span class="b4-c">${I("listv", 13)}+5 queued · 3.9 GB</span>
    <span class="b4-c t-warn">${I("pause", 12)}1 paused</span>
    <span class="b4-c t-bad">${I("alert", 13)}2 failed</span>
    <span class="sp"></span>
    <span class="b4-c">${I("gauge", 13)}No speed limit</span>
    <span class="b4-c">${I("bolt", 13)}Game mode pauses downloads</span>
    <span class="b4-c t-ok">${I("refresh", 12)}Auto-updates on</span>
  </div>`;
  S.d4a = () => ({ main: chat(), bar: bar4(), over: menu() + callout(1, "New page in the Menu, with live progress", "left:286px;top:640px") + callout(2, "Each chip opens its part", "left:292px;bottom:38px") });

  const th = `<tr><th style="width:36px"></th><th>Name</th><th style="width:116px">Type</th><th style="width:72px" class="r">Size</th><th style="width:168px">Progress</th><th style="width:80px" class="r">Speed</th><th style="width:96px" class="r">Time</th><th style="width:128px">Where it goes</th><th style="width:134px"></th></tr>`;
  const grp = (t, n, r = "") => `<tr class="grp"><td colspan="9"><span>${t}</span><em>${n}</em>${r ? `<span style="float:right">${r}</span>` : ""}</td></tr>`;
  const trow = (q, o) => `<tr class="${o.on ? "on" : ""}"><td class="t-dim">${o.grip ? I("menu", 13) : o.n ?? ""}</td><td><span class="x-row">${ico(q.id, 20)}<span class="x-ell">${q.name}</span></span></td><td>${tag(q.t)}</td><td class="r">${q.size}</td><td>${o.prog}</td><td class="r">${o.speed ?? "—"}</td><td class="r">${o.time ?? "—"}</td><td class="mono t-mut">${o.to ?? "—"}</td><td class="r">${o.acts}</td></tr>`;
  const ib = (n, t) => `<span class="dl-ib" title="${t}" style="width:24px;height:24px">${I(n, 13)}</span>`;
  S.d4b = () => ({
    main: `${head()}
    <div class="p4-tool">${seg(["All 15", "Up next 6", "Failed & paused 3", "Finished 7"], "All 15")}${chip("Apps", { count: 4 })}${chip("AI models", { count: 8 })}${chip("Omnex updates", { count: 2 })}${chip("Library", { count: 2 })}<span class="sp"></span>${input("Filter", { w: 180, cls: "sm" })}</div>
    <div class="p4-strip dl-card"><div class="p4-st">${STATS.map(stat).join("")}</div>${graph(640, 64, { pad: 4, ylabels: false, xlabels: false, vgrid: false })}</div>
    <div class="p4-tbl dl-card"><table class="p4-t">${th}
      ${grp("Downloading", "1")}
      ${trow(NOW, { on: true, n: "", prog: `<span class="x-row" style="gap:8px">${line(NOW.pct, "mid")}<b>${NOW.pct}%</b></span>`, speed: NOW.speed, time: NOW.eta.replace(" left", ""), to: "models\\ollama", acts: ib("pause", "Pause") + ib("x", "Cancel") })}
      ${grp("Up next", "5 · 3.9 GB", `<span class="x-link">Move selected to top</span>`)}
      ${NEXT.map((q, i) => trow(q, { grip: true, prog: `<span class="t-mut">Waiting · #${i + 2}</span>`, time: q.eta, to: { docker: "C:\\Program Files", omnex: "Omnex app", para: "voice\\parakeet", huggingface: "models\\lmstudio", book: "Library\\Books" }[q.id], acts: ib("up", "Move to top") + ib("x", "Remove") })).join("")}
      ${grp("Failed and paused", "3", `<span class="x-link">Retry all</span>`)}
      ${BAD.map((q) => trow(q, { prog: `<span class="x-row" style="gap:8px">${line(q.pct, (q.st === "failed" ? "bad" : "warn") + " mid")}<span class="${q.st === "failed" ? "t-bad" : "t-warn"}" style="white-space:nowrap">${q.st === "failed" ? (q.id === "lmstudio" ? "Lost at 71%" : "Bad checksum") : "Paused 38%"}</span></span>`, acts: (q.st === "failed" ? btn("Retry", { sm: true }) : btn("Resume", { sm: true })) + ib("x", "Remove") })).join("")}
      ${grp("Finished today", "7 · 2.7 GB", `<span class="x-link">Show all 7</span>`)}
      ${DONE.slice(0, 4).map((q) => trow(q, { prog: `<span class="t-ok" style="display:inline-flex;align-items:center;gap:4px">${I("check", 12)}Verified · ${q.at}</span>`, time: q.took, to: q.to.replace("G:\\OmnexWork\\", ""), acts: ib("folder", "Open folder") })).join("")}
    </table></div>`,
    bar: bar4(),
  });

  // =============== Concept 5: Floating Pill ===============
  const ring = (pct, s = 30) => { const r = (s - 5) / 2, c = 2 * Math.PI * r; return `<span class="b5-ring" style="width:${s}px;height:${s}px"><svg width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${r}" stroke="#2c2c2c" stroke-width="3" fill="none"/><circle cx="${s / 2}" cy="${s / 2}" r="${r}" stroke="var(--accent-soft)" stroke-width="3" fill="none" stroke-linecap="round" stroke-dasharray="${(c * pct) / 100} ${c}" transform="rotate(-90 ${s / 2} ${s / 2})"/></svg>${I("imp", 12)}</span>`; };
  const pill = () => `<div class="dl-float b5">${ring(NOW.pct)}<b>${NOW.name}</b>${line(NOW.pct, "b5-line")}<b>${NOW.pct}%</b><span class="t-mut">${NOW.speed} · ${NOW.eta}</span><span class="x-b solid">+5</span><span class="b5-sep"></span><span class="dl-ib" title="Pause">${I("pause", 13)}</span><span class="dl-ib" title="Open Downloads">${I("chevU", 14)}</span></div>`;
  S.d5a = () => ({
    main: chat().replace('class="composer"', 'class="composer" style="margin-bottom:72px"'),
    pill: pill(),
    over: toast("right:24px;bottom:196px") + callout(1, "Always there; click to open Downloads", "left:1152px;bottom:28px"),
  });

  const lsec = (t, n, r = "") => `<div class="p5-ls">${t}<small>${n}</small><span class="sp"></span>${r}</div>`;
  const lrow = (q, o = {}) => `<div class="dl-r ${o.on ? "on" : ""}" style="height:42px">${o.grip ? D.grip : ""}${ico(q.id, 24)}<div class="nm"><b>${q.name}</b><small class="${o.cls ?? ""}">${o.sub}</small></div>${o.right ?? ""}</div>`;
  S.d5b = () => ({
    main: `<div class="p5">
      <aside class="p5-list">
        <div class="p5-lh"><div><h1>Downloads</h1><p>1 downloading · 5 up next · 3 need you</p></div><span class="sp"></span>${btn("Pause all", { sm: true, icon: "pause" })}</div>
        <div class="p5-scroll">
          ${lsec("Downloading", "1")}${lrow(NOW, { on: true, sub: `<span class="t-acc">${NOW.pct}% · ${NOW.speed} · ${NOW.eta}</span>` })}
          ${lsec("Up next", "5 · 3.9 GB", `<span class="t-dim" style="font-size:11px">drag to reorder</span>`)}${NEXT.map((q) => lrow(q, { grip: true, sub: `${q.size} · ${q.eta}`, right: tag(q.t) })).join("")}
          ${lsec("Failed and paused", "3", `<span class="x-link">Retry all</span>`)}${BAD.map((q) => lrow(q, { sub: q.st === "failed" ? (q.id === "lmstudio" ? "Connection lost at 71%" : "Checksum didn't match") : "Paused at 38%", cls: q.st === "failed" ? "t-bad" : "t-warn", right: `<span class="dl-ib bd" title="${q.st === "failed" ? "Retry" : "Resume"}">${I(q.st === "failed" ? "refresh" : "play", 13)}</span>` })).join("")}
          ${lsec("Finished", "7 today", `<span class="x-link">Show all</span>`)}${DONE.slice(0, 4).map((q) => lrow(q, { sub: `${q.size} · ${q.at}`, right: `<span class="dl-ib">${I("folder", 13)}</span>` })).join("")}
        </div>
      </aside>
      <section class="p5-det">
        <div class="x-row" style="gap:14px">${ico(NOW.id, 56)}<div class="x-grow"><div class="x-row" style="gap:10px"><b style="font-size:20px;font-weight:650;letter-spacing:-.01em">${NOW.name}</b>${tag(NOW.t)}<span class="dl-state">Downloading</span></div><div class="x-small">${NOW.kind} · started ${NOW.started} from ${NOW.by}</div></div>${btn("Pause", { icon: "pause" })}${btn("Cancel", { ghost: true })}<span class="dl-ib bd" title="More" style="width:32px;height:32px">${I("more", 15)}</span></div>
        <div class="p5-big"><b>${NOW.pct}%</b><div class="x-grow">${line(NOW.pct, "big")}<div class="x-row x-small" style="margin-top:6px"><span><b style="color:var(--text)">${NOW.done}</b> of ${NOW.size}</span><span class="sp"></span><span>${NOW.eta} · done about 11:05 AM</span></div></div></div>
        <div class="p5-kpi">${[["net", "Speed", "24.6", "MB/s"], ["", "Peak", "41.2", "MB/s"], ["", "Average", "23.8", "MB/s"], ["disk", "Disk", "26.1", "MB/s"]].map(stat).join("")}</div>
        <div class="dl-card" style="padding:10px 10px 0">${graph(662, 140, { max: 45 })}</div>
        <div class="p5-two">
          <div class="dl-card" style="padding:12px 14px">${window.K.kv([["From", `<span class="mono">${NOW.from}</span>`], ["Saved to", `<span class="mono">${NOW.to}</span>`], ["Checksum", "SHA-256 checked when done"], ["Attempts", "1 · no errors"]], { w: 78 })}</div>
          <div class="dl-card p5-set"><div class="x-row"><span class="x-grow">Speed limit</span>${seg(["None", "50", "20", "5 MB/s"], "None", { cls: "sm" })}</div><div class="x-row"><span class="x-grow">Pause during Game mode</span>${tog(true)}</div><div class="x-row"><span class="x-grow">When done</span>${chip("Pop-up", { on: true })}${chip("Sound", { on: true })}${chip("Voice says it", { on: true })}</div></div>
        </div>
        <div class="dl-card p5-log"><div class="dl-sec" style="margin:0 0 2px">Activity for this download</div>
          <div><span class="mono">11:02:04</span><span>Started from AI &amp; Setup → Local models · 3.4 GB in 4 parts</span></div>
          <div><span class="mono">11:03:10</span><span class="t-warn">Paused for Game mode (Rocket League opened)</span></div>
          <div><span class="mono">11:04:12</span><span>Resumed when the game closed</span></div>
          <div><span class="mono">11:04:40</span><span>Peak 41.2 MB/s</span></div>
          <div><span class="mono">next</span><span class="t-mut">Check SHA-256, then start Docker Desktop 4.37.1</span></div></div>
      </section>
    </div>`,
    pill: pill(),
  });

  window.SCREENS = S;
})();
