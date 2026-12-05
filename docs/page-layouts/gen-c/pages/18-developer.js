// 18 Developer tools: src/pages/DeveloperPage.tsx (Build, Test switches, Diagnostics, Settings (raw), Audit log),
// components/VersionSwitcher.tsx (Settings → Developer), src-tauri/src/diagnostics.rs. Mock data only.
(() => {
  const { I, btn, chip, badge, dot, tog, cb, rd, seg, input, sel, meter, kv, h3, link, stat, spark, cal } = window.K;
  const L = window.L;

  const DATA = "C:\\Users\\Alex\\AppData\\Roaming\\com.omnex.app";
  const BUILD = [["Version", "5.10.1"], ["Identifier", `<span class="mono">com.omnex.app</span>`], ["Build", "release"], ["Data dir", `<span class="mono">${DATA}</span>`], ["Database", `<span class="mono">${DATA}\\omnex.db</span>`], ["Schema", "v18 / v18"], ["DB size", "48,213,504 bytes"], ["Active streams", "1"]];
  const CHECKS = [["Database integrity", "ok"], ["Schema version", "v18 (current)"], ["Data directory writable", DATA], ["Windows Credential Manager", "read/write OK"], ["Legacy Auto-Resume is OFF", "OFF"]];
  const RAW = [
    ["advancedMode", "true"], ["budgetMonthlyUsd", "40"], ["chat.autoImage", "1"], ["chat.webImages", "1"], ["codeLook", "7"], ["codeParts", '""'], ["devMode", "true"], ["devUnlocked", "true"], ["hw.cpuLimit", "95"], ["hw.gpuLimit", "85"], ["hw.heatWarn", "1"],
    ["images.freeEngine", "1"], ["introEnabled", "true"], ["introSound", "false"], ["introVolume", "0.35"], ["lastSeenVersion", "5.10.1"], ["local.autoUpdate", "1"], ["menuHidden", '""'], ["menuOrder", '""'], ["menuStyle", "10"], ["mockError", "false"],
    ["offlineEnabled", "false"], ["privacy.localOnly", "0"], ["privacyFirewall", "true"], ["profile.aboutOn", "1"], ["theme", "carbon"], ["updateAutoCheck", "true"], ["updateSkipVersion", '""'],
  ];
  const AUDIT = [
    ["Dec 5", "10:42:11", "provider.endpoint", "ollama · test ok · 6 models"], ["Dec 5", "10:15:03", "actions.grant", "folder C:\\Users\\Alex\\Projects"], ["Dec 5", "09:41:56", "preset.apply", "workflow autonomy: automatic within limits"], ["Dec 5", "09:30:12", "cli.sign_in", "gemini-cli · browser opened"],
    ["Dec 5", "09:20:40", "chat.stream", "ollama · qwen3:8b · 412 tokens"], ["Dec 5", "09:02:01", "backup.create", "omnex-2026-12-05.db"], ["Dec 5", "09:01:58", "app.start", "5.10.1 · release"], ["Dec 4", "21:46:10", "docker.start", "Docker Desktop started"],
    ["Dec 4", "21:40:33", "sync.repair", "502 Bad Gateway · 12 changes waiting"], ["Dec 4", "18:05:20", "credential.store", "groq"], ["Dec 4", "14:22:08", "session_sync.run", "3 sessions updated"], ["Dec 4", "11:30:44", "conversation.create", "claude-cli · Budget charts"],
    ["Dec 4", "09:40:02", "versions.install", "5.10.1 · signature ok"], ["Dec 4", "03:00:00", "local.auto_update", "2 models updated · 310 MB"], ["Dec 3", "16:22:15", "privacy.firewall", "on"],
  ];
  const kindTone = (k) => (k.startsWith("credential") || k.startsWith("privacy") ? "acc" : k.startsWith("sync") ? "warn" : k.startsWith("app") || k.startsWith("backup") || k.startsWith("versions") ? "ok" : "");
  const VERSIONS = [["5.10.1", "Release build", "installed", true], ["5.10.0", "Release build", "test data from Dec 4", false], ["5.9.0", "Release build", "no test data yet", false], ["5.10.2-dev", "Your latest local build", "for development", false]];
  const checkRow = ([n, d]) => `<div class="x-row" style="gap:12px;min-height:44px;border-bottom:1px solid var(--line)">${I("okc", 16, "t-ok")}<b style="width:210px">${n}</b><span class="x-small mono x-ell x-grow">${d}</span></div>`;
  const switches = `${`<div class="x-tgl" style="padding-top:0"><div><b>Mock AI fails every reply</b><small>Simulated HTTP 503</small></div>${tog(false)}</div>`}<div class="x-row x-wrap" style="gap:8px;padding:12px 0;border-top:1px solid var(--line)">${btn("Replay intro", { sm: true })}${btn('Reset "What\'s New" seen flag', { sm: true })}${btn("Clear skipped update", { sm: true })}${btn("Force update check", { sm: true })}</div><div class="x-tgl"><div><b>Developer mode</b><small>Turn off to hide this page</small></div>${tog(true)}</div>`;
  const auditTable = (rows, o = {}) => L.table([{ t: "Time", w: 150 }, { t: "Kind", w: 190 }, { t: "Detail" }], rows.map(([d, t, k, det]) => ({ cells: [`<span class="mono t-mut">${d} ${t}</span>`, `<span class="mono x-b ${kindTone(k)}" style="font-size:11px">${k}</span>`, `<span class="mono">${det}</span>`] })), { cls: o.cls ?? "dense" });
  const hub = "Setup";

  const layouts = {
    1: () => L.command({
      hub: "Developer mode", title: "Developer", summary: "Read-only internals plus test switches. Nothing here exposes secrets.",
      actions: btn("Open data folder", { icon: "folder", cls: "lg" }) + btn("Run diagnostics", { pri: true, icon: "activity", cls: "lg" }),
      stats: stat("5.10.1", "Version", { icon: "sparkle", sub: "release build" }) + stat("v18 / v18", "Schema", { icon: "db", sub: "current", subTone: "ok" }) + stat("46.0 MB", "Database", { icon: "db", sub: "48,213,504 bytes" }) + stat("1", "Active streams", { icon: "activity", sub: "ollama · qwen3:8b" }) + stat("5 of 5", "Diagnostics", { icon: "okc", sub: "passed · 10:44", subTone: "ok" }),
      body: `<div class="x-grid2" style="align-items:start">
          ${L.card({ title: "Build", right: `${btn("Refresh", { sm: true, icon: "refresh" })}`, body: kv(BUILD, { w: 120 }) })}
          ${L.card({ title: "Test switches", body: switches })}
        </div>
        ${L.card({ title: "Audit log", sub: "Latest 50", right: link("Open all →"), cls: "flush", body: auditTable(AUDIT.slice(0, 6)) })}`,
    }),

    2: () => {
      const groups = [["Appearance", ["theme", "codeLook", "menuStyle", "codeParts", "introEnabled", "introVolume"]], ["Privacy", ["privacyFirewall", "offlineEnabled", "privacy.localOnly", "budgetMonthlyUsd"]], ["Chat", ["chat.autoImage", "chat.webImages", "images.freeEngine"]], ["Local AI", ["hw.heatWarn", "hw.gpuLimit", "local.autoUpdate"]]];
      const val = (k) => RAW.find((r) => r[0] === k)?.[1] ?? "";
      return L.listDetail({
        top: { hub, title: "Developer", sub: "Settings (raw)", right: btn("Run diagnostics", { icon: "activity" }) },
        tools: input("Search keys", { kbd: "Ctrl F" }) + `<div class="x-row">${chip("All", { on: true, count: 86 })}${chip("Synced", { count: 61 })}${chip("This computer", { count: 25 })}</div>`,
        list: groups.map(([g, keys]) => L.group(g, keys.map((k) => `<div class="x-li ${k === "codeLook" ? "on" : ""}" style="min-height:38px;padding:8px 12px">${I("key", 13, "t-dim")}<div class="x-li-t"><b class="mono" style="font-size:12.5px;font-weight:500">${k}</b></div><div class="x-li-r"><span class="mono">${val(k)}</span></div></div>`))).join(""),
        listFoot: `${I("info", 14)}<span>Read-only here. Change values on their Settings page.</span>`,
        detail: `<div class="l2-dhead"><span class="x-pi" style="width:52px;height:52px;border-radius:12px;background:#1f1b2e;color:var(--accent-soft)">${I("key", 22)}</span><div class="x-grow"><h2 class="mono">codeLook</h2><p>Settings → Appearance → Chat and Code layout</p></div><div class="x-acts">${btn("Copy key", { icon: "copy" })}${btn("Open in Settings", { icon: "fwd" })}</div></div>
          <div class="l2-dbody">
            <div class="x-stats">${stat("7", "Value")}${stat("number", "Type")}${stat("7", "Default")}${stat("Synced", "Scope", { sub: "every device" })}</div>
            <div class="x-grid2" style="align-items:start">
              ${L.card({ title: "What it means", body: `<p class="x-small" style="color:#cfcfcf">Look 7, Split Panel: the sidebar splits in two, environments on top and the chosen environment's sessions below. The default for everyone since 5.10.</p><div class="x-row" style="margin-top:12px;gap:8px">${badge("1–10")}${badge("lib/looks.ts")}</div>` })}
              ${L.card({ title: "Related keys", body: kv([["menuStyle", `<span class="mono">10</span> · Icon launcher`], ["codeParts", `<span class="mono">""</span> · no parts changed`], ["theme", `<span class="mono">carbon</span> · Carbon Pro`]], { w: 96 }) })}
            </div>
            ${L.card({ title: "As stored", right: btn("Copy as JSON", { sm: true, icon: "copy" }), body: `<pre class="x-pre x-code" style="display:block">{
  <span class="k">"key"</span>: <span class="s">"codeLook"</span>,
  <span class="k">"value"</span>: <span class="s">"7"</span>,
  <span class="k">"updatedAt"</span>: <span class="n">1764856502000</span>,
  <span class="k">"synced"</span>: <span class="n">true</span>
}</pre>` })}
            ${L.card({ title: "Recent changes to this key", cls: "flush", body: L.table([{ t: "When", w: 160 }, { t: "From", w: 120 }, { t: "Value" }], [["Dec 4 21:15", "MacBook Air", "7"], ["Dec 1 18:02", "Desktop PC", "3"]].map((r) => ({ cells: [`<span class="mono t-mut">${r[0]}</span>`, r[1], `<span class="mono">${r[2]}</span>`] })), { cls: "dense" }) })}
          </div>`,
      });
    },

    3: () => L.bento({
      top: { hub, title: "Developer", sub: "Developer mode is on", right: btn("Open data folder", { icon: "folder" }) + btn("Run diagnostics", { pri: true, icon: "activity" }) },
      grid:
        L.tile({ c: 5, r: 2, title: "Build", icon: "pkg", right: badge("release", "ok"), body: kv(BUILD, { w: 112 }) + `<div class="x-row" style="margin-top:auto">${btn("Refresh", { sm: true, icon: "refresh" })}${btn("Open data folder", { sm: true, ghost: true })}</div>` }) +
        L.tile({ c: 4, r: 2, cls: "hero", title: "Diagnostics", icon: "activity", right: "10:44", body: `<div class="x-row" style="gap:12px;margin-bottom:12px"><span class="x-big" style="font-size:34px">5<small>of 5 passed</small></span></div>${CHECKS.map(([n, d]) => `<div class="x-row" style="gap:10px;min-height:44px;align-items:flex-start">${I("okc", 15, "t-ok")}<div class="x-grow" style="min-width:0"><div>${n}</div><div class="x-small mono x-ell">${d.length > 34 ? "…" + d.slice(-30) : d}</div></div></div>`).join("")}<div class="x-row" style="margin-top:auto">${btn("Run again", { sm: true, icon: "refresh" })}</div>` }) +
        L.tile({ c: 3, r: 2, title: "Database", icon: "db", right: "v18", body: `<div class="x-big" style="font-size:34px">46.0<small>MB</small></div><div class="x-small" style="margin-top:4px">48,213,504 bytes · schema current</div><div style="margin-top:auto">${spark([31, 32, 33, 33, 35, 36, 38, 39, 40, 42, 43, 44, 45, 46], 240, 170)}</div><div class="x-small" style="margin-top:6px">Size over 14 days · backups keep 7</div>` }) +
        L.tile({ c: 4, r: 2, title: "Test switches", icon: "sliders", body: switches + `<div class="x-note" style="margin-top:auto">${I("refresh", 14)}<span>Updater: last checked today 9:02 · no update · no skipped version.</span></div>` }) +
        L.tile({ c: 5, r: 2, title: "Audit log", icon: "history", right: link("Open all →"), body: `<div class="x-gap8">${AUDIT.slice(0, 10).map(([d, t, k, det]) => `<div class="x-row" style="gap:10px;min-height:30px"><span class="mono x-small" style="width:64px">${t.slice(0, 5)}</span><span class="mono x-b ${kindTone(k)}" style="font-size:11px">${k}</span><span class="mono x-small x-ell x-grow">${det}</span></div>`).join("")}</div>` }) +
        L.tile({ c: 3, r: 2, title: "Version switcher", icon: "layers", right: "4", body: `<div class="x-gap8">${VERSIONS.map(([v, k, n, on]) => `<div class="x-row" style="gap:10px;min-height:40px;border-bottom:1px solid var(--line)"><span class="mono" style="width:76px;color:var(--text)">${v}</span><span class="x-small x-grow x-ell">${on ? `<span class="t-ok">running now</span>` : n}</span></div>`).join("")}</div><div class="x-note" style="margin-top:auto">${I("info", 14)}<span>Each version keeps its own test data.</span></div><div class="x-row" style="margin-top:12px">${btn("Open switcher", { sm: true })}</div>` }),
    }),

    4: () => {
      const groups = [["Appearance", ["theme", "codeLook", "menuStyle", "codeParts", "introEnabled", "introSound", "introVolume"]], ["Privacy & spending", ["privacyFirewall", "offlineEnabled", "privacy.localOnly", "budgetMonthlyUsd"]], ["Chat and images", ["chat.autoImage", "chat.webImages", "images.freeEngine", "profile.aboutOn"]], ["Local AI", ["hw.heatWarn", "hw.gpuLimit", "hw.cpuLimit", "local.autoUpdate"]], ["Mode and menu", ["advancedMode", "devMode", "devUnlocked", "menuOrder", "menuHidden"]], ["Updates", ["updateAutoCheck", "updateSkipVersion", "lastSeenVersion", "mockError"]], ["Code sessions", ["code.notify", "code.maxRunning", "code.autoImport"]], ["Phone", ["mobile.host", "mobile.linkPort", "phone.location"]], ["Desktop", ["desktop.fullscreen", "shortcut.quickEntry", "reduceMotion"]]];
      const EXTRA = { "code.notify": "needs_me", "code.maxRunning": "3", "code.autoImport": "1", "mobile.host": "1", "mobile.linkPort": "8765", "phone.location": "0", "desktop.fullscreen": "0", "shortcut.quickEntry": "Ctrl+Alt+Space", reduceMotion: "false" };
      const val = (k) => RAW.find((r) => r[0] === k)?.[1] ?? EXTRA[k] ?? "";
      return L.tabs({
        title: "Developer", summary: "Read-only internals plus test switches. Nothing here exposes secrets.",
        actions: btn("Open data folder", { icon: "folder" }) + btn("Run diagnostics", { pri: true, icon: "activity" }),
        tabs: [["Build"], ["Test switches"], ["Diagnostics", 5], ["Settings (raw)", 86, true], ["Audit log", 50], ["Version switcher", 4]].map(([t, n, on]) => `<span class="${on ? "on" : ""}">${t}${n != null ? `<em>${n}</em>` : ""}</span>`).join(""),
        toolbar: input("Search keys and values", { w: 340 }) + chip("Changed from default", { count: 9 }) + chip("Synced only") + sel("Sort: Group", { icon: "sort", w: 160 }) + `<span class="sp"></span>${btn("Copy all as JSON", { sm: true, icon: "copy" })}`,
        content: `<div class="x-grid3">${groups.map(([g, keys]) => `<section class="x-card flush"><div class="x-card-h"><div class="x-card-t"><div><b>${g}</b></div></div><span class="x-small">${keys.length} keys</span></div>${keys.map((k) => `<div class="x-row" style="padding:0 16px;min-height:36px;border-top:1px solid var(--line)"><span class="mono x-grow" style="font-size:12px;color:#cfcfcf">${k}</span><span class="mono" style="font-size:12px;color:${["true", "1"].includes(val(k)) ? "var(--ok)" : ["false", "0"].includes(val(k)) ? "var(--dim)" : "var(--accent-soft)"}">${val(k)}</span></div>`).join("")}</section>`).join("")}</div>`,
      });
    },

    5: () => {
      const v = VERSIONS[1];
      const row = ([ver, kind, note, on], i) => `<div class="x-r ${i === 1 ? "sel" : ""}" style="min-height:60px"><span class="x-pi" style="width:34px;height:34px;border-radius:9px;background:${on ? "#1f1b2e" : "#1d1d1d"};color:${on ? "var(--accent-soft)" : "var(--muted)"}">${I("layers", 16)}</span><div class="x-r-t"><b><span class="mono">${ver}</span> ${on ? badge("running now", "ok") : kind.includes("local") ? badge("for development") : ""}</b><small>${kind} · ${note}</small></div>${on ? "" : btn("Run…", { sm: true })}</div>`;
      return L.inspector({
        top: { hub, title: "Developer", sub: "Version switcher", right: btn("Run diagnostics", { icon: "activity" }) },
        main: `<p class="x-small" style="font-size:13px">Run any Omnex version without installing it. Each one keeps its own test data, so your real data is never touched.</p>
          <section class="x-card flush"><div class="x-card-h"><div class="x-card-t"><div><b>On this PC</b><small>4 builds found</small></div></div>${btn("＋ Add a folder with builds", { sm: true })}${btn("↻ Look again", { sm: true, ghost: true })}</div><div class="x-rows">${VERSIONS.map(row).join("")}</div></section>
          <section class="x-card flush"><div class="x-card-h"><div class="x-card-t"><div><b>From GitHub</b><small>Releases from 5.7 on include a copy that runs without installing</small></div></div>${btn("Show releases", { sm: true })}</div><div class="x-rows">${[["5.8.5", "Pay what you want", "Dec 4"], ["5.8.4", "Phone and polish", "Dec 3"], ["5.7.1", "Carbon Pro: a cleaner, more professional look", "Dec 1"]].map(([ver, t, d]) => `<div class="x-r" style="min-height:52px"><span class="mono" style="width:56px;color:var(--text)">${ver}</span><div class="x-r-t"><b>${t}</b><small>${d} · signed</small></div>${btn("Download", { sm: true, icon: "installs" })}${btn("Install over this one", { sm: true, ghost: true })}</div>`).join("")}</div></section>
          ${L.card({ body: `<div class="x-row" style="padding-top:16px;gap:12px">${I("folder", 16, "t-dim")}<span class="x-small x-grow">Test data lives in its own folder per version.</span>${btn("Open test-data folder", { sm: true })}</div>` })}`,
        insp: `<div class="x-insp-head"><span class="x-pi" style="width:44px;height:44px;border-radius:11px;background:#1d1d1d;color:var(--muted)">${I("layers", 20)}</span><div><b class="mono">5.10.0</b><small>Release build · Coding cockpit</small></div></div>
          <div class="x-insp-body">
            ${L.isec("Run with", `<div class="x-gap8">${[["Keep its test data from last time", "Chats and settings from Dec 4", true], ["Start empty", "A fresh test-data folder", false]].map(([t, d, on]) => `<div class="x-opt ${on ? "on" : ""}">${rd(on)}<div><b>${t}</b><small>${d}</small></div></div>`).join("")}</div>`)}
            ${L.isec("Details", kv([["Folder", `<span class="mono">…\\omnex-build\\5.10.0</span>`], ["Schema", "v18"], ["Test data", "3.1 MB"], ["Signed", "yes"]], { w: 76 }))}
            ${L.isec("Last runs", `<div class="x-gap8">${[["Dec 4 · 21:02", "14 min · kept its data"], ["Dec 3 · 16:40", "6 min · started empty"]].map(([d, n]) => `<div class="x-row x-small" style="min-height:26px"><span class="mono x-grow" style="color:#cfcfcf">${d}</span><span>${n}</span></div>`).join("")}</div>`)}
            ${L.isec("", `<div class="x-note">${I("info", 14)}<span>The running version stays open. The other one opens in its own window with its own data.</span></div>`)}
          </div>
          <div class="x-insp-foot">${btn("Run…", { pri: true, icon: "play" })}${btn("Forget data", { icon: "trash" })}</div>`,
      });
    },

    6: () => {
      const kc = (t, sub, extra = {}) => L.kcard({ title: t, sub, act: extra.act ?? "", body: extra.body ?? "" });
      return L.columns({
        top: { hub, title: "Developer", sub: "Health and switches", right: btn("Open data folder", { icon: "folder" }) + btn("Run diagnostics", { pri: true, icon: "activity" }) },
        toolbar: `${chip("All", { on: true })}${chip("Diagnostics", { count: 5 })}${chip("Switches", { count: 2 })}${chip("Resets", { count: 4 })}<span class="sp"></span><span class="x-small">Last run today 10:44 · 0.4 s</span>`,
        cols: [
          { title: "Healthy", count: "5", dot: dot("ok"), cards: CHECKS.map(([n, d], i) => kc(n, `<span class="mono">${d.length > 30 ? "…" + d.slice(-26) : d}</span>`, { act: I("okc", 16, "t-ok"), body: ["SQLite integrity check on omnex.db.", "All 18 migrations applied; nothing pending.", "A probe file was written and removed.", "API keys live here, never in the database.", "The old Auto-Resume install is not in control."][i] })).join(""), foot: `${I("okc", 13)} 5 of 5 checks passed` },
          { title: "Test switches", count: "3", dot: dot("acc"), cards: kc("Mock AI fails every reply", "Simulated HTTP 503", { act: tog(false) }) + kc("Developer mode", "Turn off to hide this page", { act: tog(true) }) + kc("Mock AI (offline test)", "Built-in offline test provider", { act: badge("always on"), body: "Pick it in any chat to try Omnex without an account or network." }) + `<div class="x-note">${I("info", 14)}<span>Switches here are for testing Omnex itself. None of them touch your keys or chats.</span></div>` },
          { title: "One-time resets", count: "4", dot: dot(), cards: kc("Replay intro", "Shows the logo intro again", { act: btn("Run", { sm: true }), body: "Plays the startup intro now, with sound if it is on." }) + kc('Reset "What\'s New" seen flag', "Opens What's New on next start", { act: btn("Run", { sm: true }) }) + kc("Clear skipped update", "No version is skipped now", { act: btn("Run", { sm: true }) }) + kc("Force update check", "Asks GitHub right away", { act: btn("Run", { sm: true }), body: "Each update is signature-checked before it installs." }) },
          { title: "Watch", count: "5", dot: dot("warn"), cards: kc("Database size", "46.0 MB · up 15 MB in 14 days", { body: spark([31, 32, 33, 33, 35, 36, 38, 39, 40, 42, 43, 44, 45, 46], 240, 48) }) + kc("Active streams", "1 · ollama · qwen3:8b", { act: badge("live", "ok") }) + kc("Updater", "Last checked 9:02 · no update", { act: badge("5.10.1", "ok") }) + kc("Backups", "7 copies · latest today 9:02", { act: btn("Open", { sm: true }) }) + kc("Audit log", "50 latest shown · actions only", { act: btn("Open", { sm: true }) }), foot: `${I("db", 13)} Backups keep the newest 7 copies` },
        ],
      });
    },

    7: () => {
      const selIdx = new Set([8, 9]);
      return L.tableFirst({
        top: { hub, title: "Developer", sub: "Audit log (latest 50)", right: btn("Run diagnostics", { pri: true, icon: "activity" }) },
        chips: `${chip("Kind: All", { chev: true })}${chip("Since: Dec 3", { on: true, x: true })}${chip("Hide chat.stream")}${chip("Add filter", { icon: "plus", dashed: true })}<span class="sp"></span>${input("Search kind or detail", { w: 300, cls: "sm" })}${sel("Newest first", { icon: "sort", cls: "sm", w: 150 })}`,
        bulk: `${cb(true)}<b>2 selected</b><span class="x-small">sync.repair and credential.store</span><span class="sp"></span>${btn("Copy as JSON", { sm: true, icon: "copy" })}${btn("Copy detail", { sm: true })}${btn("Clear", { sm: true, ghost: true })}`,
        table: L.table(
          [{ t: cb(false), w: 44 }, { t: "Time", w: 190 }, { t: "Kind", w: 220 }, { t: "Detail" }, { t: "", w: 90, r: true }],
          AUDIT.map(([d, t, k, det], i) => ({ sel: selIdx.has(i), cells: [cb(selIdx.has(i)), `<span class="mono t-mut">2026-${d === "Dec 5" ? "12-05" : d === "Dec 4" ? "12-04" : "12-03"} ${t}</span>`, `<span class="mono x-b ${kindTone(k)}" style="font-size:11px">${k}</span>`, `<span class="mono">${det}</span>`, `<span class="x-row" style="justify-content:flex-end">${btn("Copy", { sm: true, ghost: true })}</span>`] })),
        ),
        foot: `<span>Showing 15 of 50 · The audit log records actions, never message text or keys.</span><div class="x-pager"><span>${I("chevL", 14)}</span><span class="on">1</span><span>2</span><span>3</span><span>4</span><span>${I("chevR", 14)}</span></div>`,
      });
    },

    8: () => L.focus({
      crumb: `<div class="x-crumb"><span>Developer</span><span class="sl">/</span><b>Diagnostics</b></div>`,
      right: `<span class="x-small">Omnex 5.10.1 · release</span>`,
      body: `<h1>Diagnostics</h1><p class="l8-lead">Checks the database, the schema, the data folder, Windows Credential Manager and that the legacy Auto-Resume is off.</p>
        <div class="x-note ok" style="align-items:center;padding:16px 18px">${I("okc", 20)}<div class="x-grow"><b style="color:var(--text);font-size:15px">5 of 5 checks passed</b><div>Today 10:44 · took 0.4 s</div></div></div>
        ${L.card({ cls: "flush", body: `<div style="padding:4px 16px">${CHECKS.map(checkRow).join("")}</div>` })}
        ${L.card({ title: "Build", body: kv(BUILD.slice(0, 6), { w: 120 }) })}`,
      bar: `<span class="x-ftxt">${I("okc", 14)}All passed</span><span class="x-fsep"></span>${btn("Copy report", { icon: "copy" })}${btn("Open data folder", { icon: "folder" })}${btn("Run diagnostics", { pri: true, icon: "activity" })}`,
    }),

    9: () => L.timeline({
      top: { hub, title: "Developer", sub: "Audit log", right: btn("Run diagnostics", { pri: true, icon: "activity" }) },
      rail: `${cal({ marks: [3, 4, 5] })}<div><div class="x-rail-h">Kinds</div>${[["app · backup · versions", 4, true], ["credential · privacy", 2, true], ["sync · docker", 2, true], ["chat · conversation", 2, false], ["actions · presets", 2, true], ["local · provider", 2, true]].map(([n, c, on]) => `<div class="x-filt">${cb(on)}<span class="mono" style="font-size:12px">${n}</span><em>${c}</em></div>`).join("")}</div><div class="x-note">${I("lock", 14)}<span>The audit log records actions, never message text or keys.</span></div>`,
      feed: L.day("Today", "Saturday, December 5") +
        L.ev({ time: "10:42", icon: "bolt", tone: "ok", title: "provider.endpoint", badge: badge("ollama"), body: `<span class="mono">test ok · 6 models</span>` }) +
        L.ev({ time: "10:15", icon: "folder", tone: "acc", title: "actions.grant", badge: badge("folder access"), body: `<span class="mono">C:\\Users\\Alex\\Projects</span>` }) +
        L.ev({ time: "09:02", icon: "db", tone: "ok", title: "backup.create", body: `<span class="mono">omnex-2026-12-05.db</span> · newest 7 kept` }) +
        L.ev({ time: "09:01", icon: "play", tone: "ok", title: "app.start", badge: badge("5.10.1"), body: "release build · schema v18" }) +
        L.day("Yesterday", "Friday, December 4") +
        L.ev({ time: "21:46", icon: "pkg", tone: "ok", title: "docker.start", body: "Docker Desktop started; sync resumed" }) +
        L.ev({ time: "21:40", icon: "alert", tone: "warn", title: "sync.repair", body: `<span class="mono">502 Bad Gateway · 12 changes waiting</span>` }) +
        L.ev({ time: "18:05", icon: "key", tone: "acc", title: "credential.store", badge: badge("groq"), body: "Saved to Windows Credential Manager. The key itself is never logged." }) +
        L.ev({ time: "09:40", icon: "check", tone: "ok", title: "versions.install", badge: badge("5.10.1"), body: "signature ok · installed over 5.10.0; your data was kept" }) +
        L.ev({ time: "03:00", icon: "refresh", title: "local.auto_update", badge: badge("Ollama"), body: `<span class="mono">2 models updated · 310 MB</span>` }),
    }),

    10: () => {
      const val = (k) => RAW.find((r) => r[0] === k)?.[1] ?? "";
      return L.workspace({
        top: { hub, title: "Developer", sub: "Settings (raw)", right: btn("Run diagnostics", { icon: "activity" }) },
        tree: `<div class="x-tree-h"><span>Developer</span>${I("search", 14)}</div>
          ${L.node({ t: "Build", icon: I("pkg", 14), sub: true })}${L.node({ t: "Test switches", icon: I("sliders", 14), sub: true })}${L.node({ t: "Diagnostics", icon: I("activity", 14), right: dot("ok") })}
          ${L.node({ t: "Settings (raw)", chev: "open", icon: I("key", 14), right: "86", on: true })}${["(top level)", "chat.", "hw.", "images.", "local.", "privacy.", "profile."].map((p, i) => L.node({ d: 1, t: `<span class="mono">${p}</span>`, sub: true, right: ["58", "6", "3", "2", "4", "3", "10"][i] })).join("")}
          ${L.node({ t: "Audit log", icon: I("history", 14), right: "50" })}${L.node({ t: "Version switcher", icon: I("layers", 14), right: "4" })}`,
        main: `<div class="x-etabs"><span class="on">${I("key", 14)}settings (raw) · A–Z</span><span>${I("history", 14)}audit log</span></div>
          <div class="x-mbody" style="padding:0">
            <div style="display:grid;grid-template-columns:48px 260px 1fr;font-family:'Cascadia Mono',Consolas,monospace;font-size:12px;line-height:28px">${RAW.slice(0, 28).map(([k, v], i) => `<span style="color:#4a4a4a;text-align:right;padding-right:14px;background:#131313;${k === "codeLook" ? "background:#1b1924" : ""}">${i + 1}</span><span style="padding-left:14px;color:#b49cfb;${k === "codeLook" ? "background:#1b1924" : ""}">${k}</span><span style="color:${["true", "1"].includes(v) ? "#8fb5a0" : ["false", "0"].includes(v) ? "#6d6d6d" : "#d6a957"};${k === "codeLook" ? "background:#1b1924" : ""}">${v}</span>`).join("")}</div>
          </div>`,
        preview: `<div class="x-phead">${I("key", 15)}<span class="mono">codeLook</span><span class="sp"></span>${badge("Synced", "acc")}</div>
          <div class="x-pbody">
            ${kv([["Value", `<span class="mono">7</span>`], ["Means", "Look 7 · Split Panel (default)"], ["Type", "number, 1–10"], ["Set in", "Settings → Appearance"], ["Changed", "Dec 4 21:15 · MacBook Air"]], { w: 76 })}
            <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><b>Related</b>${[["menuStyle", "10"], ["codeParts", '""'], ["theme", "carbon"]].map(([k, v]) => `<div class="x-row x-small" style="min-height:26px"><span class="mono x-grow" style="color:#cfcfcf">${k}</span><span class="mono">${v}</span></div>`).join("")}</div>
            <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><div class="x-row"><b class="x-grow">JSON</b>${btn("Copy", { sm: true, icon: "copy" })}</div><pre class="x-pre x-code" style="display:block">{ <span class="k">"codeLook"</span>: <span class="s">"7"</span>,
  <span class="k">"menuStyle"</span>: <span class="s">"10"</span>,
  <span class="k">"codeParts"</span>: <span class="s">""</span> }</pre></div>
            <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><b>Recent changes</b>${[["Dec 4 21:15", "MacBook Air", "7"], ["Dec 1 18:02", "Desktop PC", "3"]].map(([d, f, v]) => `<div class="x-row x-small" style="min-height:26px"><span class="mono" style="width:96px;color:#cfcfcf">${d}</span><span class="x-grow">${f}</span><span class="mono">${v}</span></div>`).join("")}</div>
            <div class="x-note">${I("info", 14)}<span>Read-only. Nothing here exposes secrets: API keys live in Windows Credential Manager.</span></div>
          </div>`,
        status: `<span>${dot("ok")} 5 of 5 checks passed</span><span>schema v18</span><span>omnex.db · 46.0 MB</span><span class="sp"></span><span>Developer mode: on</span>`,
      });
    },
  };

  window.PAGES[18] = {
    folder: "18-developer",
    layouts,
    manifest: [
      { n: 1, name: "Command header", where: "Open data folder and Run diagnostics (primary) sit top right; Refresh is on the Build card and the test buttons sit inside Test switches.", best: "A quick health read of the build, schema, database and recent audit events." },
      { n: 2, name: "List and detail", where: "Search and scope chips top left; Copy key and Open in Settings in the key header; Copy as JSON on the stored-value card.", best: "Understanding one raw setting: its value, default, meaning, related keys and history." },
      { n: 3, name: "Bento grid", where: "Open data folder and Run diagnostics (primary) top right; every tile has its own small action (Refresh, Run again, Open switcher).", best: "Everything a developer checks first, at a glance." },
      { n: 4, name: "Tabs and toolbar", where: "Build, Test switches, Diagnostics, Settings (raw), Audit log and Version switcher tabs under the title; search, filters, sort and Copy all as JSON in the toolbar.", best: "Scanning every raw setting grouped by area." },
      { n: 5, name: "Inspector", where: "Add a folder with builds and Look again on the On this PC card; each row has Run… or Download; the inspector's foot holds Run… (primary) and Forget data.", best: "Running an older or development build safely next to the installed one." },
      { n: 6, name: "Columns", where: "Filter chips under the header; switches, Run buttons and badges sit at the top right of each card; Run diagnostics (primary) top right.", best: "Seeing health checks, test switches, one-time resets and things to watch side by side." },
      { n: 7, name: "Table first", where: "Kind and date chips, search and sort above the table; the bulk bar copies the selected events as JSON or text; each row has Copy.", best: "Investigating what happened and when, across many audit events." },
      { n: 8, name: "Focus", where: "Breadcrumb top left; the floating bar holds Copy report, Open data folder and Run diagnostics (primary).", best: "Running diagnostics and sharing the result without distractions." },
      { n: 9, name: "Timeline", where: "Calendar and kind filters in the left rail; Run diagnostics (primary) top right.", best: "Reading the audit log as a story, day by day." },
      { n: 10, name: "Workspace", where: "Developer sections and settings prefixes in the tree; raw keys with line numbers in the middle; the selected key, related keys and JSON with Copy on the right.", best: "Inspecting raw settings like a code editor." },
    ],
  };
})();
