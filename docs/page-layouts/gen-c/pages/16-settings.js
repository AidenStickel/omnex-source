// 16 Settings: src/pages/SettingsPage.tsx (groups, cards), components/code/CodeSettings.tsx (looks, menus,
// Code sessions), components/Support.tsx (pay what you want), lib/looks.ts. Mock data only.
(() => {
  const { I, PI, btn, chip, badge, dot, tog, cb, rd, seg, input, sel, meter, kv, h3, link, stat, cal } = window.K;
  const L = window.L;

  const GROUPS = [
    { id: "general", icon: "sliders", title: "General", sum: "About you, mode, workflow autonomy, push-to-talk, desktop and folder access" },
    { id: "appearance", icon: "palette", title: "Appearance", sum: "Theme, logo animation, display and intro" },
    { id: "account", icon: "accounts", title: "Account, sync & server", sum: "Omnex account, cloud sync, API keys, private server and backups" },
    { id: "privacy", icon: "shield", title: "Privacy & spending", sum: "Privacy firewall, offline switch, monthly budget and prices" },
    { id: "devices", icon: "phone", title: "Phone & devices", sum: "Omnex Mobile, linking your phone and your other computers" },
    { id: "updates", icon: "refresh", title: "Updates & about", sum: "Automatic updates, version, what's new, support and feedback" },
    { id: "data", icon: "db", title: "Data", sum: "Delete all conversations and open the data folder" },
    { id: "developer", icon: "terminal", title: "Developer", sum: "Version switcher: run any Omnex version, download or downgrade from GitHub" },
    { id: "advanced", icon: "activity", title: "Advanced", sum: "Multi-AI defaults and diagnostics" },
  ];
  const G = (id) => GROUPS.find((g) => g.id === id);
  const gIcon = (g, s = 36) => `<span class="x-pi" style="width:${s}px;height:${s}px;border-radius:10px;background:#1f1b2e;color:var(--accent-soft)">${I(g.icon, Math.round(s * 0.48))}</span>`;
  const LOOKS = [
    ["Claude Classic", "Closest to the Claude app: icon row on top, environments as headings with their sessions underneath."],
    ["Carbon Rail", "A thin rail on the far left holds Chat, Code and Menu; the panel beside it is all recents."],
    ["Tiles", "Chat | Code as one wide switch; each environment is a card with its folder, branch and sessions."],
    ["Status Board", "Compact environment rows with a live dot (running, waiting for you, idle) and a session count."],
    ["Bottom Tabs", "Chat and Code tabs sit at the bottom of the sidebar like a phone app; the top is all recents."],
    ["Command", "Built for the keyboard: the Menu is a search box with shortcuts."],
    ["Split Panel", "The sidebar splits in two: environments on top, the chosen environment's sessions below."],
    ["Dense", "Tight rows, folder paths in small type and keyboard hints everywhere. Fits the most on screen."],
    ["Workspace Cards", "The Code start screen asks which environment to work in, with big cards."],
    ["Focus", "A quiet rail and a clean start screen; everything else stays out of the way."],
  ];
  const MENUS = ["Grouped list", "Three columns", "Tile grid", "By status", "Bottom sheet", "Search first", "Mega menu", "Compact index", "Favorites first", "Icon launcher"];
  const pad = (n) => String(n).padStart(2, "0");
  const thumb = (kind, n, crop = false) => `<img class="x-thumb" src="/src/assets/looks/${kind}-${pad(n)}.jpg" alt="" style="${kind === "menu" && !crop ? "aspect-ratio:315/240" : ""}">`;
  const lookCard = (n, kind = "look") => { const crop = true; const on = kind === "look" ? n === 7 : n === 10; const name = kind === "look" ? LOOKS[n - 1][0] : MENUS[n - 1]; return `<div class="x-look ${on ? "on" : ""}">${thumb(kind, n, crop)}<b>${n}. ${name}${on ? ` <span class="t-acc" style="font-weight:500">(default)</span>` : ""}</b></div>`; };
  const swatch = (name, note, on, bg, dots) => `<div class="x-gc ${on ? "on" : ""}" style="padding:12px;gap:10px"><div class="x-swatch" style="background:${bg}">${dots.map((d, i) => `<i style="left:${12 + i * 18}px;background:${d}"></i>`).join("")}</div><div class="x-row"><b class="x-grow">${name}</b>${on ? I("check", 15, "t-acc") : ""}</div><small class="x-small" style="margin-top:-8px">${note}</small></div>`;
  const carbon = () => swatch("Carbon Pro", "Default · flat charcoal, line icons, quiet color", true, "linear-gradient(90deg, #141414 0 30%, #111111 30%)", ["#8b5cf6", "#262626", "#ededed"]);
  const light = () => swatch("Light", "Bright", false, "#f6f4fb", ["#7a2be0", "#9a5cf0", "#1c1530"]);
  const toggleRow = (t, s, on) => `<div class="x-tgl"><div><b>${t}</b>${s ? `<small>${s}</small>` : ""}</div>${tog(on)}</div>`;
  const AUTONOMY = [["Ask before each step", "Every workflow step waits in Automation until you approve it.", false], ["Automatic within limits", "Steps run on their own within your budget, privacy firewall and allowed folders (recommended).", true], ["Fully automatic", "Steps run on their own; you review the results afterwards. Budget and privacy firewall still apply.", false]];
  const DEVICES = [["monitor", "Desktop PC", "(this computer) · Windows · 5.10.1", "seen just now", false], ["laptop", "MacBook Air", "macOS · 5.10.1", "seen 2h ago", false], ["phone", "Android phone", "Omnex Mobile · 5.10.0", "seen 14m ago", true]];
  const devRow = ([ic, n, d, seen, upd]) => `<div class="x-row" style="gap:12px;min-height:52px;border-top:1px solid var(--line)">${I(ic, 18)}<div class="x-grow"><b>${n}</b> <span class="x-small">${d}</span>${upd ? ` <span class="t-warn x-small">· needs update</span>` : ""}<div class="x-small">${seen}</div></div>${upd ? btn("Update", { sm: true }) : ""}</div>`;
  const support = (o = {}) => `<div class="x-gap12"><div class="x-row" style="gap:12px;align-items:flex-start"><span class="x-pi" style="width:36px;height:36px;border-radius:10px;background:#2a1b2a;color:#e8a0c8">${I("heart", 18)}</span><div class="x-grow"><b>Omnex is free. Pay what you want.</b><div class="x-small">Every feature stays free for everyone. If Omnex helps you, chip in whatever feels right. Payment opens in your browser; Omnex never sees your card.</div></div>${o.noSeg ? "" : seg(["One time", "Monthly"], "One time")}</div>
    <div class="x-row">${[3, 5, 10, 25].map((a) => `<span class="x-amt ${a === 5 ? "on" : ""}">$${a}</span>`).join("")}<span class="x-amt other">$ <span class="t-dim">Other</span></span></div>
    <div class="x-row">${btn("Support with Ko-fi · $5", { cls: "x-kofi" })}${btn("PayPal · $5")}</div>
    ${o.short ? "" : `<div class="x-row x-small" style="gap:10px">${cb(false)}I supported Omnex (stops the reminders; honor system, nothing is checked)</div><div class="x-row x-small" style="gap:10px">${cb(false)}Don't show support reminders</div>`}</div>`;
  // A QR-like pairing code (decorative; the real app draws the link code).
  const qr = (px = 132) => { const n = 25, c = px / n; let r = 7, out = ""; const fin = (x, y) => `<rect x="${x * c}" y="${y * c}" width="${7 * c}" height="${7 * c}" fill="#ededed"/><rect x="${(x + 1) * c}" y="${(y + 1) * c}" width="${5 * c}" height="${5 * c}" fill="#181818"/><rect x="${(x + 2) * c}" y="${(y + 2) * c}" width="${3 * c}" height="${3 * c}" fill="#ededed"/>`;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { r = (r * 1103515245 + 12345) % 2147483648; const inF = (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9); if (!inF && r % 5 < 2) out += `<rect x="${x * c}" y="${y * c}" width="${c}" height="${c}" fill="#ededed"/>`; }
    return `<svg width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" style="background:#181818;border-radius:8px;padding:8px;box-sizing:content-box;border:1px solid var(--line2)">${out}${fin(0, 0)}${fin(n - 7, 0)}${fin(0, n - 7)}</svg>`; };
  const search = (w = 320) => input("Search settings", { w, kbd: "Ctrl F" });

  const layouts = {
    1: () => {
      const collapsed = (g) => `<div class="x-card" style="display:flex;align-items:center;gap:14px;padding:14px 16px">${gIcon(g)}<div class="x-grow" style="min-width:0"><b style="display:block">${g.title}</b><span class="x-small x-ell" style="display:block">${g.sum}</span></div>${I("chevR", 15, "t-dim")}</div>`;
      return L.command({
        hub: "Setup", title: "Settings", summary: "Everything Omnex can change, in nine groups. Changes save as you make them.",
        actions: search(300) + btn("Expand all", { cls: "lg" }),
        stats: stat("5.10.1", "Omnex version", { icon: "sparkle", sub: "Up to date · checked 9:02", subTone: "ok" }) + stat("Synced", "Account", { icon: "auto", sub: "alex@example.com · 2m ago" }) + stat("$12.40 of $40", "Cloud budget this month", { icon: "usage", meter: 31, meterTone: "acc" }) + stat("3", "Devices", { icon: "phone", sub: "1 needs an update", subTone: "warn" }) + stat("Today 9:02", "Last backup", { icon: "db", sub: "Newest 7 copies kept" }),
        body: `<section class="x-card"><div class="x-card-h" style="border-bottom:1px solid var(--line)"><div class="x-card-t">${gIcon(G("general"))}<div><b>General</b><small>${G("general").sum}</small></div></div>${I("chevD", 15, "t-dim")}</div>
            <div class="x-grid3" style="padding:16px;align-items:start">
              <div class="x-gap8"><b>About you</b><div class="x-textarea" style="min-height:96px">I build small web apps and a budget tracker. Keep answers short and practical; show code, not theory.</div><div class="x-row">${tog(true)}<span class="x-small x-grow">Send About you to every AI</span>${btn("Update", { sm: true })}</div></div>
              <div class="x-gap8"><b>Workflow autonomy</b>${AUTONOMY.map(([t, d, on]) => `<div class="x-opt ${on ? "on" : ""}" style="padding:10px 12px">${rd(on)}<div><b style="font-size:12.5px">${t}</b></div></div>`).join("")}</div>
              <div class="x-gap8"><b>Mode</b>${toggleRow("Advanced mode", "Every page, the chat side panel, more detail and diagnostics. Ctrl+Shift+A.", true)}<div style="height:4px"></div><b>Push-to-talk</b>${seg(["Local (private)", "Cloud (OpenAI)"], "Local (private)")}</div>
            </div></section>
          <div class="x-grid2">${GROUPS.slice(1).map(collapsed).join("")}</div>`,
      });
    },

    2: () => L.listDetail({
      top: { hub: "Setup", title: "Settings", sub: "Appearance", right: btn("Expand all") },
      tools: search(),
      list: GROUPS.map((g) => L.item({ on: g.id === "appearance", lead: gIcon(g, 32), title: g.title, sub: g.sum })).join(""),
      listFoot: `${I("info", 14)}<span>Categories you open or close are remembered on this computer.</span>`,
      detail: `<div class="l2-dhead">${gIcon(G("appearance"), 48)}<div class="x-grow"><h2>Appearance</h2><p>Theme, logo animation, display and intro</p></div><div class="x-acts">${btn("Back to the default (7 with menu 10)", { ghost: true, icon: "undo" })}</div></div>
        <div class="l2-dbody" style="gap:12px">
          <div><div class="x-row"><b style="font-size:14px" class="x-grow">Chat and Code layout</b><span class="x-small">How the side panel looks, and how the big Menu button lists every page</span></div></div>
          <div class="x-gap8"><div class="x-h3" style="margin:0">Look</div><div class="x-grid5">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => lookCard(n)).join("")}</div></div>
          <div class="x-gap8"><div class="x-h3" style="margin:0">Menu</div><div class="x-grid5">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => lookCard(n, "menu")).join("")}</div></div>
          <div class="x-gap8"><div class="x-h3" style="margin:0">Theme</div><div class="x-card" style="display:flex;align-items:center;gap:12px;padding:10px 12px">${[["Carbon Pro", "linear-gradient(90deg, #141414 0 30%, #111111 30%)", true], ["Light", "#f6f4fb", false]].map(([n, bg, on]) => `<span class="x-row" style="gap:10px;padding:6px 12px 6px 6px;border-radius:8px;border:1px solid ${on ? "#4b3c78" : "var(--line2)"};${on ? "background:#1b1924" : ""}"><span style="width:40px;height:26px;border-radius:6px;background:${bg};border:1px solid var(--line2)"></span><b style="font-size:12.5px">${n}</b>${on ? I("check", 14, "t-acc") : ""}</span>`).join("")}<span class="sp"></span><span class="x-row x-small" style="gap:10px">${tog(true)}Animate the logo</span><span class="x-row x-small" style="gap:10px;margin-left:16px">${tog(false)}Reduce motion</span></div></div>
        </div>`,
    }),

    3: () => L.bento({
      top: { hub: "Setup", title: "Settings", sub: "At a glance", right: search(280) },
      grid:
        L.tile({ c: 5, r: 2, title: "Chat and Code layout", icon: "panel", right: link("Change →"), body: `<div style="position:relative;height:250px;overflow:hidden;border-radius:8px">${thumb("look", 7)}<span class="x-b acc" style="position:absolute;left:10px;top:10px">Look 7 · default</span></div><div class="x-row" style="gap:14px;margin-top:14px;align-items:flex-start"><div class="x-grow"><b>7. Split Panel</b><div class="x-small">${LOOKS[6][1]}</div></div><div style="width:112px;flex:none">${thumb("menu", 10, true)}<div class="x-small" style="margin-top:4px">Menu 10 · Icon launcher</div></div></div>` }) +
        L.tile({ c: 3, title: "Theme", icon: "palette", right: "Carbon Pro", body: `<div class="x-grid2" style="gap:10px;flex:1">${["linear-gradient(90deg, #141414 0 30%, #111111 30%)", "#f6f4fb"].map((bg, i) => `<div class="x-swatch" style="height:auto;background:${bg};${i === 0 ? "box-shadow:0 0 0 2px var(--accent-soft)" : ""}"><span style="position:absolute;left:10px;bottom:8px;font-size:11.5px;font-weight:600;color:${i ? "#1c1530" : "#ededed"}">${i ? "Light" : "Carbon Pro"}</span></div>`).join("")}</div>` }) +
        L.tile({ c: 4, title: "Privacy", icon: "shield", right: badge("Firewall on", "ok"), body: `${toggleRow("Privacy firewall", "Ask before sending emails, keys, card numbers or MRNs to a cloud model", true)}${toggleRow("Offline mode", "", false)}` }) +
        L.tile({ c: 3, title: "Mode", icon: "sliders", body: `${toggleRow("Advanced mode", "Every page and more detail", true)}<div class="x-small" style="margin-top:auto">Ctrl+Shift+A · this computer only</div>` }) +
        L.tile({ c: 4, title: "Monthly cloud budget", icon: "usage", right: "Dec", body: `<div class="x-big">$12.40<small>of $40</small></div><div style="margin-top:12px">${meter(31, "acc")}</div><div class="x-small" style="margin-top:auto">Requests that would go over are blocked.</div>` }) +
        L.tile({ c: 4, r: 2, title: "Your devices", icon: "phone", right: "3", body: `<div style="margin-top:-12px">${DEVICES.map(devRow).join("")}</div><p class="x-small" style="margin-top:12px">Last update request: 5.10.1 from Desktop PC, today 9:40.</p><div class="x-gap12" style="margin-top:auto;padding-top:14px;border-top:1px solid var(--line)">${toggleRow("Run prompts from my phone on this computer", "2 waiting · 14 queued as tasks", true)}</div><div class="x-row" style="margin-top:12px">${btn("Update all devices", { sm: true })}${btn("Get the Android app", { sm: true, ghost: true })}</div>` }) +
        L.tile({ c: 5, r: 2, title: "Support Omnex", icon: "heart", right: "Pay what you want", body: support() + `<div class="x-small" style="margin-top:auto">Found a bug or have an idea? ${link("Report a bug or send feedback")}</div>` }) +
        L.tile({ c: 3, title: "Updates", icon: "refresh", right: badge("Up to date", "ok"), body: `<div class="x-big" style="font-size:30px">5.10.1</div><div class="x-small">Skills and connectors per project</div><div class="x-row" style="margin-top:auto">${btn("Check for updates", { sm: true })}</div>` }) +
        L.tile({ c: 3, title: "Backups", icon: "db", right: "7 kept", body: `<b>Today 9:02</b><div class="x-small">Daily copy when Omnex starts. API keys are not in backups.</div><div class="x-row" style="margin-top:auto">${btn("Back up now", { sm: true })}</div>` }),
    }),

    4: () => L.tabs({
      title: "Settings", summary: "Omnex Mobile, linking your phone and your other computers.",
      actions: search(300),
      tabs: [["General"], ["Appearance"], ["Account"], ["Privacy"], ["Phone & devices", true], ["Updates & about"], ["Data"], ["Advanced"]].map(([t, on]) => `<span class="${on ? "on" : ""}">${t}</span>`).join(""),
      toolbar: `${chip("All settings", { on: true })}${chip("Changed from default", { count: 3 })}${chip("This computer only", { count: 4 })}${chip("Synced", { count: 6 })}<span class="sp"></span>${btn("Expand all", { sm: true, ghost: true })}`,
      content: `<div class="x-grid2" style="align-items:start">
        <div class="x-gap16">
          ${L.card({ lead: PI("omnex-mobile", 36), title: "Omnex Mobile", sub: "Queue prompts from the Omnex Android app", body: `<p class="x-small">The phone signs in to the same account and sync server; this computer turns each prompt into an automation task, so it runs here and the answer syncs back.</p>${toggleRow("Run prompts from my phone on this computer", "Turn this on for one computer only. It applies to this computer and does not sync.", true)}<div class="x-row" style="padding-top:12px;border-top:1px solid var(--line)"><span class="x-small x-grow">2 waiting · 14 queued as tasks · 0 rejected · last from phone today 8:41</span>${btn("Get the Android app", { sm: true })}</div>` })}
          ${L.card({ title: "Your devices", sub: "Every computer and phone signed in to this account", right: btn("Update all devices", { sm: true }), body: DEVICES.map(devRow).join("") })}
          ${L.card({ title: "Between your PC and phone", body: `${toggleRow("Hand a chat between PC and phone", "Continue on the other device where you left off", true)}${toggleRow("Send files to your phone", "From any chat or the Documents page", true)}` })}
        </div>
        <div class="x-gap16">
          ${L.card({ title: "Live link", sub: "Your phone talks to this computer directly", right: badge("Running", "ok"), body: kv([["Port", "8765"], ["Tailscale", `<span class="mono">100.88.14.2</span>`], ["Wi-Fi", `<span class="mono">192.168.1.24</span>`], ["Certificate", `<span class="mono">SHA-256 4F:9A:1C:…:E2:07</span>`]], { w: 104 }) + `<div class="x-row" style="margin-top:14px">${input("", { icon: false, value: "8765", w: 96, cls: "sm" })}${btn("Use port", { sm: true })}<span class="x-small">Scan the QR code from the phone to pair</span></div>` })}
          ${L.card({ lead: `<span class="x-pi" style="width:36px;height:36px;border-radius:10px;background:#1f1b2e;color:var(--accent-soft)">${I("sparkle", 17)}</span>`, title: "Phone AI", sub: "An AI that runs on the phone itself", body: `${toggleRow("Allow the AI to use my location", "Off until you turn it on", false)}${toggleRow("Allow the AI to read my calendar", "Off until you turn it on", false)}<div class="x-note" style="margin-top:4px">${I("bell", 14)}<span>Phone notifications are built into Omnex Mobile: it shows this computer's notices as normal Android notifications. No extra app needed.</span></div>` })}
          ${L.card({ title: "Pair a phone", sub: "Open Omnex Mobile and scan this code", body: `<div class="x-row" style="gap:20px;align-items:center">${qr(112)}<div class="x-gap8"><span class="x-small">On the phone: install the APK, turn on Tailscale, then sign in with your Omnex account and scan.</span><span class="x-small mono">Code expires in 4:52</span>${btn("New code", { sm: true, icon: "refresh" })}</div></div>` })}
        </div></div>`,
    }),

    5: () => {
      const r = (t, v, o = {}) => `<div class="x-r ${o.sel ? "sel" : ""}" style="min-height:52px">${I(o.icon ?? "chevR", 16, "t-dim")}<div class="x-r-t"><b>${t}</b></div><span class="x-small" style="margin-right:4px">${v}</span>${I("chevR", 14, "t-dim")}</div>`;
      return L.inspector({
        top: { hub: "Setup", title: "Settings", sub: "General", right: search(260) },
        main: `<section class="x-card flush"><div class="x-card-h"><div class="x-card-t">${gIcon(G("general"), 32)}<div><b>General</b><small>${G("general").sum}</small></div></div></div><div class="x-rows">
            ${r("About you", "On · sent to every AI", { icon: "accounts" })}${r("Mode", "Advanced", { icon: "sliders" })}${r("Workflow autonomy", "Automatic within limits", { icon: "auto" })}${r("Push-to-talk", "Local (private)", { icon: "voice" })}${r("Desktop shortcuts", "4 set · Ctrl+Alt+Space for quick entry", { icon: "monitor" })}${r("Computer actions: folder access", "2 folders", { icon: "folder" })}${r("Code sessions", "Only when a session needs me · 3 at once", { icon: "code", sel: true })}${r("Google Drive", "Connected", { icon: "cloud" })}${r("Office", "Omnex pane in Word, Excel and PowerPoint", { icon: "docs" })}
          </div></section>
          <section class="x-card flush"><div class="x-card-h"><div class="x-card-t">${gIcon(G("appearance"), 32)}<div><b>Appearance</b><small>${G("appearance").sum}</small></div></div></div><div class="x-rows">
            ${r("Chat and Code layout", "7. Split Panel · menu 10. Icon launcher", { icon: "panel" })}${r("Theme", "Carbon Pro", { icon: "palette" })}${r("Startup intro", "On · sound off", { icon: "play" })}
          </div></section>`,
        insp: `<div class="x-insp-head">${gIcon({ icon: "code" }, 40)}<div><b>Code sessions</b><small>General · this computer</small></div></div>
          <div class="x-insp-body">
            ${L.isec("", `<p class="x-small" style="color:#cfcfcf">Claude Code and Codex sessions on the Code page. These settings are for this computer.</p>`)}
            ${L.isec("When a session waits, finishes or fails", `<div class="x-gap8">${[["Only when a session needs me", true], ["At every step (steps go to the Inbox)", false], ["Never", false]].map(([t, on]) => `<div class="x-opt ${on ? "on" : ""}" style="padding:10px 12px;align-items:center">${rd(on)}<span style="font-size:12.5px">${t}</span></div>`).join("")}</div>`)}
            ${L.isec("How many run at once", seg(["3 (others wait in line)", "No limit"], "3 (others wait in line)"))}
            ${L.isec("Environments", `<div class="x-row" style="gap:12px;align-items:flex-start">${cb(true)}<span class="x-small" style="color:#cfcfcf">Add folders Claude Code and Codex used in the last two weeks as environments, and keep them in sync</span></div>`)}
            ${L.isec("Applies to", kv([["Scope", "This computer (does not sync)"], ["Default", "Needs me · no limit"], ["Changed", "Run at once → 3, Dec 4"]], { w: 76 }))}
            ${L.isec("Related", `<div class="x-gap8">${[["code", "Code page: session board and limits"], ["inbox", "Inbox: Allow / Deny cards for sessions"], ["phone", "Phone & devices: approve from your phone"]].map(([ic, t]) => `<span class="x-link" style="font-weight:500">${I(ic, 14)}${t}</span>`).join("")}</div>`)}
          </div>
          <div class="x-insp-foot">${btn("Reset to default", { icon: "undo" })}</div>`,
      });
    },

    6: () => {
      const sc = (t, g, on, extra = "") => L.kcard({ title: t, sub: g, act: on === null ? "" : tog(on), body: extra });
      return L.columns({
        top: { hub: "Setup", title: "Settings", sub: "Switches by state", right: search(280) },
        toolbar: `${chip("All groups", { on: true, chev: true })}${chip("This computer", { count: 9 })}${chip("Synced", { count: 12 })}<span class="sp"></span><span class="x-small">Changes save as you make them.</span>`,
        cols: [
          { title: "Needs you", count: "3", dot: dot("warn"), cards: L.kcard({ lead: PI("docker", 30), title: "Docker Desktop is stopped", sub: "Account, sync & server", body: `If Docker isn't running, sync fails with "502 Bad Gateway".`, foot: `${btn("Start Docker Desktop", { sm: true })}${btn("Open the guide", { sm: true, ghost: true })}` }) + L.kcard({ lead: `<span class="x-pi" style="width:30px;height:30px;background:#212121;color:var(--muted)">${I("phone", 15)}</span>`, title: "Phone needs an update", sub: "Phone & devices · runs 5.10.0", body: "Omnex Mobile on the Android phone is one version behind this computer.", foot: btn("Update all devices", { sm: true }) }) + L.kcard({ lead: PI("gemini-cli", 30), title: "Gemini needs a sign-in", sub: "Connections", body: "Installed · Sign in needed. Finish signing in in your browser.", foot: btn("Sign in…", { sm: true }) }), foot: `${I("info", 13)} Fix these and the column empties` },
          { title: "On", count: "8", dot: dot("ok"), cards: [["Privacy firewall", "Privacy & spending"], ["Check for updates automatically", "Updates & about"], ["Advanced mode", "General · this computer"], ["Show the logo intro", "Appearance"], ["Run prompts from my phone", "Phone & devices · this computer"], ["Open Docker with Omnex", "Account, sync & server"], ["Send About you to every AI", "General"], ["Animate the Omnex logo", "Appearance"]].map(([t, g]) => sc(t, g, true)).join("") },
          { title: "Off", count: "6", dot: dot(), cards: [["Offline mode", "Block every cloud request"], ["Full screen", "Appearance · this computer"], ["Reduce motion", "Appearance · this computer"], ["Play the intro sound", "Appearance"], ["Flagged messages: local only", "Privacy & spending"], ["Fully automatic workflows", "General · workflow autonomy"]].map(([t, g]) => sc(t, g, false)).join("") },
          { title: "Changed from default", count: "4", dot: dot("acc"), cards: sc("Monthly cloud budget", "Privacy & spending", null, `<div class="x-row"><b style="color:var(--text)" class="x-grow">$40</b><span>default: none</span></div>`) + sc("Push-to-talk", "General", null, `<div class="x-row"><b style="color:var(--text)" class="x-grow">Local (private)</b><span>default: Cloud</span></div>`) + sc("Intro volume", "Appearance", null, `<div class="x-row" style="gap:10px">${meter(35, "acc")}<b style="color:var(--text)">35%</b></div>`) + sc("Model prices", "Privacy & spending", null, `<div class="x-row"><b style="color:var(--text)" class="x-grow">2 overrides</b><span>openai, openrouter</span></div>`), foot: `${I("undo", 13)} Reset all to default` },
        ],
      });
    },

    7: () => {
      const rows = [
        ["Theme", "Appearance", "Carbon Pro", "Synced", "—"], ["Chat and Code layout", "Appearance", "7. Split Panel · menu 10", "Synced", "—"], ["Advanced mode", "General", "On", "This computer", "Dec 1"], ["Workflow autonomy", "General", "Automatic within limits", "Synced", "—"],
        ["Push-to-talk", "General", "Local (private)", "This computer", "Dec 2"], ["Code sessions: notifications", "General", "Only when a session needs me", "This computer", "—"], ["Code sessions: at once", "General", "3 (others wait in line)", "This computer", "—"],
        ["Privacy firewall", "Privacy & spending", "On", "Synced", "—"], ["Offline mode", "Privacy & spending", "Off", "This computer", "—"], ["Monthly cloud budget (USD)", "Privacy & spending", "$40", "Synced", "Dec 4"],
        ["Run prompts from my phone", "Phone & devices", "On", "This computer", "Nov 29"], ["Check for updates automatically", "Updates & about", "On", "Synced", "—"], ["Full screen", "Appearance", "Off", "This computer", "—"], ["Intro volume", "Appearance", "35%", "Synced", "Dec 3"],
      ];
      const sel3 = new Set([4, 9, 13]);
      return L.tableFirst({
        top: { hub: "Setup", title: "Settings", sub: "Every setting in one table", right: btn("Expand all") },
        chips: `${chip("Changed from default", { count: 5 })}${chip("Group: All", { chev: true })}${chip("Applies to: All", { chev: true })}${chip("Add filter", { icon: "plus", dashed: true })}<span class="sp"></span>${search(300)}`,
        bulk: `${cb(true)}<b>3 selected</b><span class="x-small">all changed from default</span><span class="sp"></span>${btn("Reset to default", { sm: true, icon: "undo" })}${btn("Copy as text", { sm: true, icon: "copy" })}${btn("Clear", { sm: true, ghost: true })}`,
        table: L.table(
          [{ t: cb(false), w: 44 }, { t: "Setting", w: 290 }, { t: "Group", w: 190 }, { t: "Value" }, { t: "Applies to", w: 150 }, { t: "Changed", w: 110 }, { t: "", w: 156, r: true }],
          rows.map((r, i) => ({ sel: sel3.has(i), cells: [cb(sel3.has(i)), `<b>${r[0]}</b>`, `<span class="x-row" style="gap:8px">${I(GROUPS.find((g) => g.title === r[1])?.icon ?? "sliders", 14, "t-dim")}${r[1]}</span>`, r[2] === "On" ? `<span class="x-row" style="gap:8px">${tog(true)}On</span>` : r[2] === "Off" ? `<span class="x-row" style="gap:8px">${tog(false)}Off</span>` : r[2], r[3] === "Synced" ? badge("Synced", "acc") : badge("This computer"), r[4] === "—" ? `<span class="t-dim">Default</span>` : r[4], `<span class="x-row" style="justify-content:flex-end">${r[4] === "—" ? "" : btn("Reset", { sm: true, ghost: true })}${btn("Open", { sm: true })}</span>`] })),
        ),
        foot: `<span>Showing 14 of 86 settings · Synced settings follow your account to every device; the others stay on this computer.</span><div class="x-pager"><span>${I("chevL", 14)}</span><span class="on">1</span><span>2</span><span>…</span><span>7</span><span>${I("chevR", 14)}</span></div>`,
      });
    },

    8: () => L.focus({
      crumb: `<div class="x-crumb"><span>Settings</span><span class="sl">/</span><b>Updates &amp; about</b></div>`,
      right: search(240),
      body: `<h1>Updates &amp; about</h1><p class="l8-lead">Automatic updates, version, what's new, support and feedback.</p>
        ${L.card({ body: `<div class="x-row" style="gap:16px;padding-top:16px"><span class="x-logo" style="width:40px;height:44px;background-size:69.5px;background-position:-15.8px -6.5px"></span><div class="x-grow"><b style="font-size:16px">Omnex version 5.10.1</b><div class="x-small t-ok">Up to date · Skills and connectors per project</div></div>${btn("What's new", { sm: true, icon: "sparkle" })}${btn("? Feature tutorial", { sm: true })}</div>` })}
        ${L.card({ title: "Updates", body: `${toggleRow("Check GitHub for updates automatically", "On startup and every hour", true)}<p class="x-small" style="padding-top:12px;border-top:1px solid var(--line)">Each update is signature-checked before it installs. Last checked today 9:02. Need to go back? Every earlier version stays on GitHub; your data is kept. ${link("Previous versions…")}</p>` })}
        ${L.card({ title: "Release channel, crash reports and speed", body: `<div class="x-row" style="gap:12px"><span class="x-small" style="width:110px">Update channel</span>${seg(["Stable", "Beta"], "Stable")}<span class="x-small x-grow">Set on each computer. Both are signature-checked.</span></div><div class="x-row" style="gap:12px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line)"><span class="x-small x-grow">No crashes recorded. Reports never include chats, notes or files.</span>${btn("Email to the developer…", { sm: true, ghost: true })}</div>` })}
        ${L.card({ body: `<div style="padding-top:16px">${support()}</div>` })}`,
      bar: `<span class="x-ftxt">${I("okc", 14)}You're on the newest version</span><span class="x-fsep"></span>${btn("Report a bug or send feedback", { icon: "chat" })}${btn("Check for updates", { pri: true, icon: "refresh" })}`,
    }),

    9: () => L.timeline({
      top: { hub: "Setup", title: "Settings", sub: "What changed", right: search(260) },
      rail: `${cal({ marks: [1, 2, 3, 4, 5] })}<div><div class="x-rail-h">Groups</div>${[["General", 4, true], ["Appearance", 3, true], ["Account, sync & server", 2, true], ["Privacy & spending", 2, true], ["Phone & devices", 1, true], ["Updates & about", 2, false]].map(([n, c, on]) => `<div class="x-filt">${cb(on)}<span>${n}</span><em>${c}</em></div>`).join("")}</div><div><div class="x-rail-h">Applies to</div>${seg(["All", "This PC", "Synced"], "All")}</div><div class="x-note">${I("info", 14)}<span>Synced changes show the device they came from. Undo works for 7 days.</span></div>`,
      feed: L.day("Today", "Saturday, December 5") +
        L.ev({ time: "09:12", icon: "auto", tone: "acc", title: "Workflow autonomy: Automatic within limits", badge: badge("General"), body: "Was Ask before each step. Steps run on their own within your budget, privacy firewall and allowed folders.", foot: btn("Undo", { sm: true, icon: "undo" }) }) +
        L.ev({ time: "09:02", icon: "db", tone: "ok", title: "Backup created", badge: badge("Account"), body: "Daily copy when Omnex starts. The newest 7 copies are kept." }) +
        L.day("Yesterday", "Friday, December 4") +
        L.ev({ time: "21:15", icon: "panel", tone: "acc", title: "Look 7 Split Panel with menu 10 Icon launcher", badge: badge("Appearance"), body: "Synced from MacBook Air. The default for everyone in 5.10." }) +
        L.ev({ time: "18:40", icon: "usage", title: "Monthly cloud budget: $30 → $40", badge: badge("Privacy & spending"), body: "Requests that would go over are blocked." }) +
        L.ev({ time: "09:40", icon: "sparkle", tone: "ok", title: "Updated to Omnex 5.10.1", badge: badge("Updates"), body: "Skills and connectors per project. Signature checked before it installed." }) +
        L.day("Thursday, December 3") +
        L.ev({ time: "16:22", icon: "shield", tone: "ok", title: "Privacy firewall turned on", badge: badge("Privacy & spending"), body: "Omnex asks before sending emails, phone numbers, keys, card numbers or MRNs to a cloud model." }) +
        L.day("Wednesday, December 2") +
        L.ev({ time: "11:05", icon: "voice", title: "Push-to-talk: Local (private)", badge: badge("General"), body: "Words are typed by whisper.cpp on this computer. This computer only." }) +
        L.ev({ time: "10:20", icon: "phone", title: "Run prompts from my phone: on", badge: badge("Phone & devices"), body: "This computer turns each prompt from the phone into an automation task." }),
    }),

    10: () => L.workspace({
      top: { hub: "Setup", title: "Settings", sub: "Appearance › Chat and Code layout", right: btn("Back to the default (7 with menu 10)", { ghost: true, icon: "undo" }) },
      cols: "248px 1fr 420px",
      tree: `<div class="x-tree-h"><span>Settings</span>${I("search", 14)}</div>
        ${L.node({ t: "General", chev: "closed", icon: I("sliders", 14) })}
        ${L.node({ t: "Appearance", chev: "open", icon: I("palette", 14) })}${["Chat and Code layout", "Appearance", "Display", "Startup intro"].map((n, i) => L.node({ d: 1, t: n, on: i === 0, sub: i !== 0 })).join("")}
        ${GROUPS.slice(2).map((g) => L.node({ t: g.title, chev: "closed", icon: I(g.icon, 14) })).join("")}
        <div style="margin-top:auto" class="x-note">${I("info", 14)}<span>Ctrl+F jumps to the settings search.</span></div>`,
      main: `<div class="x-mhead"><div class="x-grow"><h2>Chat and Code layout</h2><div class="x-small">How the side panel on the Chat and Code pages looks, and how the big Menu button lists every page.</div></div></div>
        <div class="x-mbody">
          <div class="x-field"><label>Look</label><div class="x-grid2" style="gap:6px 12px">${LOOKS.map(([n], i) => `<div class="x-row" style="gap:10px;min-height:30px;padding:0 10px;border-radius:7px;${i === 6 ? "background:#1b1924;box-shadow:inset 0 0 0 1px #3b2f63" : ""}">${rd(i === 6)}<span class="x-grow">${i + 1}. ${n}</span>${i === 6 ? badge("default", "acc") : ""}</div>`).join("")}</div></div>
          <div class="x-field"><label>Menu</label><div class="x-grid2" style="gap:6px 12px">${MENUS.map((n, i) => `<div class="x-row" style="gap:10px;min-height:30px;padding:0 10px;border-radius:7px;${i === 9 ? "background:#1b1924;box-shadow:inset 0 0 0 1px #3b2f63" : ""}">${rd(i === 9)}<span class="x-grow">${i + 1}. ${n}</span>${i === 9 ? badge("default", "acc") : ""}</div>`).join("")}</div></div>
          <div class="x-field"><label>Change parts of this look</label><div class="x-grid2" style="gap:10px 12px">${[["Chat / Code switch", "Icons on top"], ["Environments in the sidebar", "Split: environments, then sessions"], ["Choose environment sits in the", "Top bar"], ["New environment opens as", "Tall drawer"]].map(([l, v]) => `<div class="x-gap8"><span class="x-small">${l}</span>${sel(v)}</div>`).join("")}</div></div>
          <div class="x-row" style="gap:24px">${[["Dense rows (fits more on screen)", false], ["Quiet colors (darker, fewer lines)", false]].map(([t, on]) => `<span class="x-row" style="gap:10px">${tog(on)}${t}</span>`).join("")}</div>
          <div class="x-field" style="padding-top:16px;border-top:1px solid var(--line)"><label>Theme</label><div class="x-row" style="gap:12px">${[["Carbon Pro", "Default · flat charcoal, line icons, quiet color", "linear-gradient(90deg, #141414 0 30%, #111111 30%)", true], ["Light", "Bright", "#f6f4fb", false]].map(([n, d, bg, on]) => `<div class="x-opt ${on ? "on" : ""}" style="flex:1;align-items:center"><span style="width:48px;height:32px;border-radius:6px;background:${bg};border:1px solid var(--line2);flex:none"></span><div class="x-grow"><b>${n}</b><small>${d}</small></div>${rd(on)}</div>`).join("")}</div></div>
        </div>`,
      preview: `<div class="x-phead">${I("eye", 15)}Preview<span class="sp"></span><span class="x-small" style="font-weight:500">Code page with the Menu open</span></div>
        <div class="x-pbody">
          ${thumb("look", 7)}
          <div><b>7. Split Panel</b> ${badge("default", "acc")}<p class="x-small" style="margin-top:4px">${LOOKS[6][1]} Best for environments with many sessions each.</p></div>
          <div class="x-row" style="gap:14px;align-items:flex-start;padding-top:14px;border-top:1px solid var(--line)"><div style="width:150px;flex:none">${thumb("menu", 10)}</div><div><b>10. Icon launcher</b><p class="x-small" style="margin-top:4px">A quiet grid of icons with small labels and a search box, opening beside the sidebar.</p></div></div>
          <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><b>Where things sit</b><p class="x-small">Chat / Code icons on top. Choose environment in the top bar. New environment opens as a tall drawer.</p></div>
          <div class="x-note">${I("info", 14)}<span>Any menu works with any look. The default for everyone is 7 with menu 10. This choice syncs to MacBook Air.</span></div>
        </div>`,
      status: `<span>${I("palette", 12)} Carbon Pro</span><span>Look 7 · Menu 10</span><span>Synced to every device</span><span class="sp"></span><span>Changes save as you make them</span>`,
    }),
  };

  window.PAGES[16] = {
    folder: "16-settings",
    layouts,
    manifest: [
      { n: 1, name: "Command header", where: "Search settings (Ctrl F) and Expand all sit top right; the open General group shows its controls inline, and every other group is one click below.", best: "Opening Settings and seeing version, sync, budget, devices and backups before changing anything." },
      { n: 2, name: "List and detail", where: "Search and the nine groups on the left; Back to the default sits at the right of the Appearance header; looks, menus and themes are clickable cards.", best: "Picking a look, a menu and a theme with real thumbnails side by side." },
      { n: 3, name: "Bento grid", where: "Search top right; each tile has its own control (Change →, toggles, Update all devices, Ko-fi, Check for updates, Back up now).", best: "The most-used settings and their state at a glance, including support." },
      { n: 4, name: "Tabs and toolbar", where: "Group tabs under the title; filter chips (Changed from default, This computer only, Synced) and Expand all in the toolbar; search top right.", best: "Working through one group, here Phone & devices, with filters for what was changed." },
      { n: 5, name: "Inspector", where: "Search top right; settings listed as rows in the center; the inspector edits the selected setting and ends with Reset to default.", best: "Changing one setting with its full options, scope and default in view." },
      { n: 6, name: "Columns", where: "Group and scope chips under the header; each card has its own switch or fix button; Reset all to default at the foot of the last column.", best: "Seeing every switch by state: what needs you, what is on, off or changed." },
      { n: 7, name: "Table first", where: "Filter chips and search above the table; the bulk bar resets or copies the selected settings; each row ends with Reset and Open.", best: "Auditing or resetting many settings at once." },
      { n: 8, name: "Focus", where: "Breadcrumb top left and search top right; the floating bar holds Report a bug or send feedback and Check for updates (primary).", best: "Reading About, updates and the pay-what-you-want card calmly." },
      { n: 9, name: "Timeline", where: "Calendar, group filters and an applies-to switch in the left rail; Undo appears inside the change that can be undone.", best: "Finding when and where a setting changed, including changes synced from another device." },
      { n: 10, name: "Workspace", where: "Groups and cards in the tree; look, menu and part pickers in the middle; a live preview of the chosen look and menu on the right; Back to the default top right.", best: "Designing the Chat and Code panel with an instant preview." },
    ],
  };
})();
