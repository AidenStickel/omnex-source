// 14 Installs (Installs → Apps, AI models, AI skills): src/pages/InstallsPage.tsx, lib/installCatalog.ts,
// components/SkillsStore.tsx. Mock data only; "Get" opens each maker's page in the real app.
(() => {
  const { I, PI, btn, chip, badge, dot, tog, cb, rd, seg, input, sel, meter, kv, h3, link, stat, ring, spark, cal } = window.K;
  const L = window.L;

  const CAT = { local: ["Local AI", "run models on this computer"], sync: ["Sync & devices", "your server, your phone and the Omnex window"], coding: ["Subscriptions & coding", "Claude Code, Codex and the tools they need"] };
  const LEVEL = { required: "Required", recommended: "Recommended", optional: "Optional" };
  const APPS = [
    { id: "ollama", name: "Ollama", cat: "local", level: "recommended", st: "running", ver: "0.13.1", tag: "Runs AI models on your own computer: free, private, works offline.", page: "Open Local AI Center", cmd: "winget install Ollama.Ollama", path: "C:\\Users\\Alex\\AppData\\Local\\Programs\\Ollama\\ollama.exe" },
    { id: "lmstudio", name: "LM Studio", cat: "local", level: "optional", st: "missing", ver: null, tag: "Desktop app for local models with its own model browser.", page: "Open Local AI Center", cmd: "winget install ElementLabs.LMStudio" },
    { id: "omniroute", name: "OmniRoute", cat: "local", level: "optional", st: "missing", ver: null, tag: "AI gateway: one endpoint that routes to 60+ providers with fallback.", page: "Open Local AI Center", cmd: "npm install -g omniroute" },
    { id: "webview2", name: "Microsoft Edge WebView2", cat: "sync", level: "required", st: "installed", ver: "131.0.2903", tag: "The web engine that draws the Omnex window on Windows.", cmd: "winget install Microsoft.EdgeWebView2Runtime" },
    { id: "tailscale", name: "Tailscale", cat: "sync", level: "recommended", st: "running", ver: "1.78.1", tag: "Private network that connects your PC, Mac and phone to your Omnex server.", page: "Open sync settings", cmd: "winget install Tailscale.Tailscale" },
    { id: "docker", name: "Docker Desktop", cat: "sync", level: "required", st: "stopped", ver: "4.37.1", tag: "Runs your private Omnex sync server. Required on the computer that hosts it.", page: "Open the private server guide", cmd: "winget install Docker.DockerDesktop", path: "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe" },
    { id: "omnex-mobile", name: "Omnex Mobile (Android)", cat: "sync", level: "optional", st: "phone", ver: null, tag: "Queue prompts and watch tasks from your phone.", page: "Open Omnex Mobile settings" },
    { id: "git", name: "Git", cat: "coding", level: "recommended", st: "installed", ver: "2.47.1", tag: "Version control for your code projects.", page: "Open Developer Studio", cmd: "winget install Git.Git" },
    { id: "claude-cli", name: "Claude Code", cat: "coding", level: "optional", st: "installed", ver: "2.1.4", tag: "Use your Claude Pro or Max subscription in Omnex, no API key.", page: "Open Connections", cmd: "winget install Anthropic.ClaudeCode" },
    { id: "codex-cli", name: "Codex CLI", cat: "coding", level: "optional", st: "installed", ver: "0.63.0", tag: "Use your ChatGPT Plus or Pro subscription in Omnex, no API key.", page: "Open Connections", cmd: "npm install -g @openai/codex" },
    { id: "node", name: "Node.js", cat: "coding", level: "optional", st: "installed", ver: "22.12.0", tag: "JavaScript runtime that some add-on tools need.", cmd: "winget install OpenJS.NodeJS.LTS" },
  ];
  const by = (id) => APPS.find((a) => a.id === id);
  const ST = { running: ["● Running", "ok"], installed: ["✓ Installed", "ok"], stopped: ["Installed · not running", "warn"], missing: ["Not installed", "mut"], phone: ["Check on your phone", "mut"] };
  const stLine = (a) => `<span class="t-${ST[a.st][1]}">${ST[a.st][0]}</span>`;
  const act = (a, pri = false) => (a.st === "missing" ? btn("Get", { sm: true, pri }) : a.st === "phone" || !a.page ? btn("Details", { sm: true }) : btn("Open", { sm: true }));
  const insCard = (a, o = {}) => `<div class="x-gc ${o.on ? "on" : ""}" style="gap:14px"><div class="x-gc-h">${PI(a.id, 36)}<div><b>${a.name}</b><small>${o.withCat ? CAT[a.cat][0] + " · " : ""}${LEVEL[a.level]}</small></div></div><div class="x-row"><span class="x-grow x-small">${stLine(a)}</span>${act(a)}</div></div>`;
  const SKILLS = [
    { n: "pdf", repo: "anthropics/skills", d: "Read, fill and make PDF files: extract text and tables, merge, split and add forms.", stars: "18.2k", up: "3d ago", who: "Claude + ChatGPT", inst: true },
    { n: "frontend-design", repo: "anthropics/skills", d: "Build polished web pages with real layouts, type scales and accessible color.", stars: "15.9k", up: "1w ago", who: "Claude + ChatGPT", inst: true },
    { n: "release-notes", repo: "agent-kit/writing-skills", d: "Turn merged pull requests and commits into plain release notes for users.", stars: "2.4k", up: "2d ago", who: "Claude + ChatGPT", inst: false },
    { n: "code-review", repo: "devtools-lab/skills", d: "Review a diff for bugs, missing tests and unclear names before you merge.", stars: "9.7k", up: "5d ago", who: "Claude + ChatGPT", inst: true },
    { n: "webapp-testing", repo: "anthropics/skills", d: "Test a local web app in a real browser: click through flows and capture screenshots.", stars: "11.3k", up: "2w ago", who: "Claude Code only", inst: false },
    { n: "systematic-debugging", repo: "superpowers/skills", d: "Find the root cause first: reproduce, isolate, then fix with a failing test.", stars: "7.8k", up: "4d ago", who: "Claude + ChatGPT", inst: true },
    { n: "changelog-writer", repo: "agent-kit/writing-skills", d: "Keep CHANGELOG.md in the Keep a Changelog style from your commits.", stars: "1.9k", up: "6d ago", who: "Codex only", inst: false },
    { n: "docx", repo: "anthropics/skills", d: "Make and edit Word documents with headings, tables, comments and tracked changes.", stars: "14.1k", up: "3d ago", who: "Claude + ChatGPT", inst: true },
    { n: "mcp-builder", repo: "anthropics/skills", d: "Plan and build a new MCP server with tools, tests and a clear README.", stars: "8.6k", up: "1w ago", who: "Claude + ChatGPT", inst: false },
    { n: "commit-message", repo: "devtools-lab/skills", d: "Write a short, clear commit message from the staged diff, in your repo's style.", stars: "3.1k", up: "2d ago", who: "Claude + ChatGPT", inst: false },
  ];
  const skTile = (n, s = 36) => `<span class="x-pi" style="width:${s}px;height:${s}px;border-radius:9px;background:#1f1b2e;color:var(--accent-soft)">${I("puzzle", Math.round(s * 0.5))}</span>`;
  const hubSeg = (on) => seg(["Apps", "AI models", "AI skills"], on);
  const noteOmnex = `Omnex only checks what's on this computer; it never downloads or installs anything itself. Get opens each maker's official page.`;

  const layouts = {
    1: () => {
      const lm = by("lmstudio");
      const row = (cat) => `<section>${h3(`${CAT[cat][0]} <span style="text-transform:none;letter-spacing:0;color:var(--dim);font-weight:500;margin-left:6px">${CAT[cat][1]}</span>`, link("See all →"))}<div class="x-grid4">${APPS.filter((a) => a.cat === cat).map((a) => insCard(a)).join("")}${cat === "local" ? `<div class="x-gc" style="gap:14px;border-style:dashed;background:transparent"><div class="x-gc-h">${PI("ollama", 36)}<div><b>Models for these apps</b><small>Popular for Ollama + Hugging Face</small></div></div><div class="x-row"><span class="x-grow"></span>${btn("AI models →", { sm: true })}</div></div>` : ""}</div></section>`;
      return L.command({
        hub: "Installs", title: "Apps for this computer", summary: "8 of 11 installed. All required and recommended items are installed.",
        actions: hubSeg("Apps") + btn("Check again", { pri: true, icon: "refresh", cls: "lg" }),
        stats: stat("8 of 11", "Installed", { icon: "installs", meter: 73, meterTone: "acc" }) + stat("2 running", "Background services", { icon: "server", sub: "Ollama and Tailscale" }) + stat("1 stopped", "Needs attention", { icon: "alert", sub: "Docker Desktop", subTone: "warn" }) + stat("2", "Optional to add", { icon: "plus", sub: "LM Studio, OmniRoute" }) + stat("Free", "Price", { icon: "heart", sub: "Omnex never charges" }),
        body: `<section class="x-card" style="background:linear-gradient(120deg,#1c1830,#181818 60%);border-color:#2d2545"><div class="x-row" style="padding:20px 24px;gap:20px;align-items:center">${PI("lmstudio", 56)}<div class="x-grow"><div class="x-row" style="gap:10px">${chip("★ Recommended next for this computer", { on: true })}${badge("Optional")}</div><div style="font-size:20px;font-weight:650;margin-top:8px">${lm.name}</div><p class="x-small" style="margin-top:4px">${lm.tag} An alternative to Ollama with a graphical app; Omnex manages its models through the lms tool.</p></div><div class="x-gap8" style="align-items:flex-end">${btn("↓ Get LM Studio", { icon: false })}<div class="x-row">${btn("Details", { sm: true })}${btn(`⧉ ${lm.cmd}`, { sm: true, cls: "mono" })}</div></div></div></section>
          ${row("local")}${row("sync")}${row("coding")}`,
      });
    },

    2: () => {
      const a = by("docker");
      const li = (x, on) => L.item({ on, lead: PI(x.id, 32), title: x.name, sub: `${LEVEL[x.level]} · ${stLine(x)}` });
      return L.listDetail({
        top: { hub: "Installs", title: "Apps", sub: "8 of 11 installed", mid: `<span style="margin-left:8px">${hubSeg("Apps")}</span>`, right: btn("Check again", { icon: "refresh" }) },
        tools: input("Search installs, e.g. docker or local AI") + `<div class="x-row">${chip("All categories", { chev: true })}${chip("Hide installed")}</div>`,
        list: ["local", "sync", "coding"].map((c) => L.group(CAT[c][0], APPS.filter((x) => x.cat === c).map((x) => li(x, x.id === "docker")), `${APPS.filter((x) => x.cat === c && ["installed", "running", "stopped"].includes(x.st)).length} of ${APPS.filter((x) => x.cat === c).length}`)).join(""),
        detail: `<div class="l2-dhead">${PI(a.id, 56)}<div class="x-grow"><h2>${a.name} ${badge("Required", "acc")}</h2><p>Sync &amp; devices · ${a.tag}</p></div><div class="x-acts">${btn("Official download page", { icon: "external" })}${btn("Start Docker Desktop", { pri: true, icon: "play" })}</div></div>
          <div class="l2-dbody">
            <div class="x-note warn">${I("alert", 15)}<span><b style="color:var(--text)">Installed · not running.</b> Your own sync server runs in Docker Desktop. If Docker isn't running, sync fails with "502 Bad Gateway".</span></div>
            <div class="x-stats">${stat("2", "Features unlocked")}${stat("Required", "Level")}${stat("v4.37.1", "Installed version")}${stat("Stopped", "Background service", { sub: "Starts with Omnex: on" })}</div>
            <div class="x-grid2" style="align-items:start">
              <div class="x-gap12">${h3("What it unlocks in Omnex")}${["Your own Omnex sync server: accounts, sync, files and live sync", "Nightly server backups (2:30 AM)"].map((u) => `<div class="x-card" style="padding:14px 16px;display:flex;gap:10px">${I("check", 15, "t-ok")}<span>${u}</span></div>`).join("")}
                ${h3("Tip")}<div class="x-card" style="padding:14px 16px"><p class="x-small">If sync stops working with 502 Bad Gateway, Docker Desktop isn't running on the server computer. Omnex opens it at startup; turn that off in the guide if you don't host a server here.</p></div></div>
              <div class="x-gap12">${h3("How to install")}<div class="x-card" style="padding:16px"><ol class="x-bul sm num">${["Only on the PC that hosts the server.", "Install Docker Desktop and let it start with Windows.", "The server's containers start automatically; Settings → Sync server → Check server confirms they're live."].map((s) => `<li>${s}</li>`).join("")}</ol><div class="x-code" style="margin-top:14px"><span class="t-dim" style="flex:none">PowerShell</span><span>${a.cmd}</span>${btn("Copy", { sm: true })}</div><p class="x-small mono" style="margin-top:12px">Found at ${a.path}</p></div></div>
            </div>
            ${L.card({ title: "On this computer", sub: "Settings → Account, sync & server → Private server (Docker)", right: btn("Open the private server guide", { sm: true, icon: "book" }), body: `<div class="x-tgl" style="padding-top:12px;border-top:1px solid var(--line)"><div><b>Open Docker Desktop when Omnex opens</b><small>This computer only. Other computers and your phone don't need Docker; they reach the server through Tailscale.</small></div>${tog(true)}</div><div class="x-tgl"><div><b>Nightly server backups</b><small>2:30 AM, newest 7 kept on the server PC.</small></div>${tog(true)}</div>` })}
          </div>`,
      });
    },

    3: () => L.bento({
      top: { hub: "Installs", title: "Apps", sub: "8 of 11 installed", mid: `<span style="margin-left:8px">${hubSeg("Apps")}</span>`, right: btn("Check again", { pri: true, icon: "refresh" }) },
      grid:
        L.tile({ c: 4, r: 2, cls: "hero", title: "This computer", icon: "monitor", right: "Checked just now", body: `<div class="x-row" style="justify-content:center;flex:1">${ring(73, 168, 12, "8 of 11", "installed")}</div><div class="x-gap8">${[["Required", "2 of 2", 100], ["Recommended", "3 of 3", 100], ["Optional", "3 of 6", 50]].map(([n, v, p]) => `<div class="x-row"><span class="x-small" style="width:104px">${n}</span>${meter(p, "acc")}<b style="width:44px;text-align:right">${v}</b></div>`).join("")}</div>` }) +
        L.tile({ c: 5, r: 2, title: "Recommended next", icon: "star", right: badge("Optional"), body: `<div class="x-row" style="gap:14px">${PI("lmstudio", 52)}<div><div style="font-size:20px;font-weight:650">LM Studio</div><div class="x-small">Local AI · Desktop app for local models with its own model browser.</div></div></div>
          <div class="x-gap8" style="margin-top:18px">${["Local AI chat through LM Studio", "Local AI Center model management and downloads for LM Studio", "Server start and stop from Omnex (with the lms CLI)"].map((u) => `<div class="x-row" style="gap:10px">${I("check", 14, "t-ok")}<span>${u}</span></div>`).join("")}</div>
          <div class="x-note" style="margin-top:auto">${I("info", 14)}<span>Tip: using a different port? Set it in Connections → LM Studio so Omnex finds the server.</span></div><div class="x-code" style="margin-top:12px"><span class="t-dim" style="flex:none">PowerShell</span><span>winget install ElementLabs.LMStudio</span>${I("copy", 14)}</div><div class="x-row" style="margin-top:12px">${btn("↓ Get LM Studio")}${btn("Details", { ghost: true })}</div>` }) +
        L.tile({ c: 3, r: 2, title: "Needs attention", icon: "alert", right: "2", body: `<div class="x-gap12">${[["docker", "Docker Desktop", "Installed · not running", "warn", "Start"], ["omnex-mobile", "Omnex Mobile", "Check on your phone", "mut", "Details"]].map(([id, n, s, t, a]) => `<div class="x-gap8" style="padding-bottom:12px;border-bottom:1px solid var(--line)"><div class="x-row" style="gap:10px">${PI(id, 30)}<div class="x-grow"><b>${n}</b><div class="x-small t-${t}">${s}</div></div></div>${btn(a, { sm: true })}</div>`).join("")}</div><p class="x-small" style="margin-top:auto">If Docker stops, sync stops ("502 Bad Gateway"). Omnex opens Docker Desktop when it starts.</p>` }) +
        L.tile({ c: 4, r: 2, title: "Background services", icon: "server", right: "2 of 4 running", body: `<div class="x-gap12">${["ollama", "tailscale", "docker", "lmstudio"].map((id) => { const a = by(id); return `<div class="x-row" style="gap:12px;min-height:48px">${PI(id, 32)}<div class="x-grow"><b>${a.name}</b><div class="x-small">${a.ver ? "v" + a.ver : "Not installed"}</div></div>${a.st === "running" ? badge("Running", "ok") : a.st === "stopped" ? badge("Stopped", "warn") : btn("Get", { sm: true })}</div>`; }).join("")}</div>` }) +
        L.tile({ c: 4, title: "AI models", icon: "layers", right: link("Open →"), body: `<div class="x-big">6<small>on this PC · 29.3 GB</small></div><div class="x-small" style="margin-top:8px">Recommended for your PC: qwen3:8b fits in 18.4 GB free memory.</div><div class="x-row" style="margin-top:auto;gap:8px">${["qwen3:8b", "gemma3:12b", "llama3.2:3b"].map((m) => chip(m)).join("")}<span class="x-small">+3</span></div>` }) +
        L.tile({ c: 4, title: "AI skills", icon: "puzzle", right: link("Browse →"), body: `<div class="x-big">14<small>installed · Claude + ChatGPT</small></div><div class="x-small" style="margin-top:8px">3 of them load in one project only (Omnex).</div><div class="x-row" style="margin-top:auto;gap:8px">${["pdf", "code-review", "frontend-design"].map((m) => chip(m)).join("")}<span class="x-small">+11</span></div>` }) +
        L.tile({ c: 4, title: "Subscriptions & coding", icon: "code", right: "4 of 4", body: `<div class="x-grid2" style="gap:10px 16px">${["claude-cli", "codex-cli", "git", "node"].map((id) => { const a = by(id); return `<div class="x-row" style="gap:10px">${PI(id, 26)}<div class="x-grow"><b class="x-ell" style="display:block">${a.name}</b><div class="x-small">v${a.ver}</div></div></div>`; }).join("")}</div>` }) +
        L.tile({ c: 4, title: "How Installs works", icon: "info", body: `<p class="x-small">${noteOmnex}</p><div class="x-row" style="margin-top:auto">${badge("Free", "ok")}<span class="x-small">Omnex never charges for anything here.</span></div>` }),
    }),

    4: () => {
      const card = (s) => `<div class="x-gc"><div class="x-gc-h">${skTile(s.n, 38)}<div><b class="mono" style="font-size:13px">${s.n}</b><small>${s.repo}</small></div>${s.inst ? badge("✓ Installed", "ok") : ""}</div><p>${s.d}</p><div class="x-gc-f"><span class="x-small">★ ${s.stars} · ${s.up}</span><span class="sp"></span>${badge(s.who)}${s.inst ? btn("Manage", { sm: true }) : btn("Install", { sm: true })}</div></div>`;
      const f = SKILLS[2];
      return L.tabs({
        title: "Installs", summary: "Skills for your coding AIs: over a million, live from skillsmp.com. Files come straight from GitHub.",
        actions: btn("skillsmp.com key", { icon: "key" }) + btn("Open skillsmp.com", { icon: "external" }),
        tabs: [["Apps", 11], ["AI models", 6], ["AI skills", 14, true]].map(([t, n, on]) => `<span class="${on ? "on" : ""}">${t}<em>${n}</em></span>`).join(""),
        toolbar: input("Search 1,000,000+ skills, e.g. pdf, code review, release notes", { w: 440 }) + sel("All categories", { w: 170 }) + sel("★ Most stars", { icon: "sort", w: 160 }) + `<span class="sp"></span>` + seg(["Claude + ChatGPT", "Claude", "ChatGPT"], "Claude + ChatGPT"),
        content: `<div class="x-gap16"><div class="x-card" style="background:linear-gradient(120deg,#1c1830,#181818 60%);border-color:#2d2545"><div class="x-row" style="padding:18px 20px;gap:18px">${skTile(f.n, 52)}<div class="x-grow"><div class="x-row" style="gap:10px">${chip("★ Featured", { on: true })}<span class="x-small">${f.repo} · ★ ${f.stars} · updated ${f.up}</span></div><div class="mono" style="font-size:18px;font-weight:650;margin-top:8px">${f.n}</div><p class="x-small" style="margin-top:2px">${f.d} Installs for Claude Code and Codex, everywhere or in one project only.</p></div>${btn("View on skillsmp.com", { icon: "external" })}${btn("Install", { pri: true, icon: "installs" })}</div></div>
          <div class="x-grid3">${SKILLS.filter((s) => s !== f).map(card).join("")}</div>
          <p class="x-small">No key: 50 free searches a day. Results are kept for 6 hours, so browsing back and forth doesn't use searches. Installing skills never uses searches.</p></div>`,
      });
    },

    5: () => {
      const a = by("ollama");
      const cc = (x) => `<div class="x-gc ${x.id === "ollama" ? "on" : ""}" style="padding:14px"><div class="x-gc-h">${PI(x.id, 36)}<div><b style="white-space:normal;line-height:1.3">${x.name}</b><small>${stLine(x)}</small></div>${act(x)}</div></div>`;
      const sec = (cat) => `<section>${h3(CAT[cat][0], `<span class="x-small">${CAT[cat][1]}</span>`)}<div class="x-grid3">${APPS.filter((x) => x.cat === cat).map(cc).join("")}${cat === "local" ? `<div class="x-gc" style="padding:14px;border-style:dashed;background:transparent"><div class="x-gc-h">${skTile("s", 36)}<div><b style="white-space:normal;line-height:1.3">Skills for your coding AIs</b><small>1M+ skills</small></div>${btn("AI skills →", { sm: true })}</div></div>` : ""}</div></section>`;
      return L.inspector({
        top: { hub: "Installs", title: "Apps", sub: "8 of 11 installed", mid: `<span style="margin-left:8px">${hubSeg("Apps")}</span>`, right: btn("Check again", { icon: "refresh" }) },
        main: `<div class="x-row">${input("Search installs, e.g. docker or local AI", { w: 360 })}${sel("All categories", { w: 170 })}${chip("Hide installed")}<span class="sp"></span></div>
          <div class="x-row" style="gap:14px"><b style="white-space:nowrap">8 of 11 installed</b>${meter(73, "acc")}<span class="x-small" style="white-space:nowrap">All required and recommended items are installed</span></div>
          ${sec("local")}${sec("sync")}${sec("coding")}`,
        insp: `<div class="x-insp-head">${PI(a.id, 44)}<div><b>Ollama</b><small>Local AI · Recommended</small></div>${badge("Running", "ok")}</div>
          <div class="x-insp-body">
            ${L.isec("Status", kv([["Status", `<span class="t-ok">● Running</span>`], ["Version", "v0.13.1"], ["Service", "Background, on localhost:11434"], ["Found at", `<span class="mono">…\\Programs\\Ollama\\ollama.exe</span>`]], { w: 84 }))}
            ${L.isec("What it unlocks", `<div class="x-gap8">${["Local AI chat with no usage limits or per-message cost", "Local AI Center: browse, download, load and benchmark models", "Knowledge meaning search (with nomic-embed-text)", "Offline projects and the emergency offline switch"].map((u) => `<div class="x-row" style="gap:8px;align-items:flex-start">${I("check", 14, "t-ok")}<span class="x-small" style="color:#cfcfcf">${u}</span></div>`).join("")}</div>`)}
            ${L.isec("Install command", `<div class="x-code"><span>${a.cmd}</span>${I("copy", 14)}</div>`)}
            ${L.isec("Tip", `<p class="x-small">Models are large (1–20 GB each). The Local AI Center shows which ones fit your memory.</p>`)}
            ${L.isec("Models in Ollama", `<div class="x-row x-wrap" style="gap:6px">${["qwen3:8b", "gemma3:12b", "llama3.2:3b", "deepseek-r1:14b"].map((m) => chip(m)).join("")}<span class="x-small">+2 · 29.3 GB</span></div>`)}
          </div>
          <div class="x-insp-foot">${btn("Open Local AI Center", { pri: true, icon: "cpu" })}${btn("Official download page", { icon: "external" })}</div>`,
      });
    },

    6: () => {
      const kc = (a, extra = "") => L.kcard({ lead: PI(a.id, 32), title: a.name, sub: `${LEVEL[a.level]} · ${CAT[a.cat][0].replace("Subscriptions & coding", "Coding")}`, body: extra || `<span>${a.tag}</span>`, foot: `<span class="x-small x-grow">${stLine(a)}${a.ver ? ` <span class="t-dim">· v${a.ver}</span>` : ""}</span>${act(a)}` });
      return L.columns({
        top: { hub: "Installs", title: "Apps", sub: "Grouped by status", mid: `<span style="margin-left:8px">${hubSeg("Apps")}</span>`, right: btn("Check again", { pri: true, icon: "refresh" }) },
        toolbar: `${input("Search installs, e.g. docker or local AI", { w: 340, cls: "sm" })}${chip("All categories", { chev: true })}${chip("All levels", { chev: true })}<span class="sp"></span><span class="x-small">${noteOmnex.split(";")[0]}.</span>`,
        cols: [
          { title: "Needs attention", count: "2", dot: dot("warn"), cards: kc(by("docker"), `Runs your private sync server. Sync fails with "502 Bad Gateway" until it starts.`) + kc(by("omnex-mobile")) + `<div class="x-note warn">${I("info", 14)}<span>Omnex opens Docker Desktop whenever Omnex starts. Turn that off in the private server guide if you don't host a server here.</span></div>` },
          { title: "Running", count: "2", dot: dot("ok"), cards: kc(by("ollama")) + kc(by("tailscale")) + `<div class="x-note">${I("server", 14)}<span>Background services start with Windows. Omnex only stops a server it started itself.</span></div>` },
          { title: "Installed", count: "5", dot: dot(), cards: ["webview2", "git", "claude-cli", "codex-cli", "node"].map((id) => kc(by(id))).join("") },
          { title: "Not installed", count: "2", dot: dot(), cards: kc(by("lmstudio")) + kc(by("omniroute"), `<span class="t-warn">Needs Node.js first.</span> Some OmniRoute "free" providers may break those providers' terms.`) + L.kcard({ lead: skTile("m", 32), title: "Models for these apps", sub: "Popular for Ollama + Hugging Face", foot: `<span class="x-grow"></span>${btn("AI models →", { sm: true })}` }) + L.kcard({ lead: skTile("s", 32), title: "Skills for your coding AIs", sub: "1M+ skills for Claude and ChatGPT", foot: `<span class="x-grow"></span>${btn("AI skills →", { sm: true })}` }) },
        ],
      });
    },

    7: () => {
      const sel3 = new Set(["lmstudio", "omniroute"]);
      return L.tableFirst({
        top: { hub: "Installs", title: "Apps", sub: "11 items · 8 installed", mid: `<span style="margin-left:8px">${hubSeg("Apps")}</span>`, right: btn("Check again", { pri: true, icon: "refresh" }) },
        chips: `${chip("Category: All", { chev: true })}${chip("Level: All", { chev: true })}${chip("Hide installed")}${chip("Add filter", { icon: "plus", dashed: true })}<span class="sp"></span><div class="x-row" style="gap:12px;width:360px"><b style="white-space:nowrap">8 of 11</b>${meter(73, "acc")}</div>${input("Search installs", { w: 220, cls: "sm" })}`,
        bulk: `${cb(true)}<b>2 selected</b><span class="x-small">both optional · not installed</span><span class="sp"></span>${btn("Copy install commands", { sm: true, icon: "copy" })}${btn("Official download pages", { sm: true, icon: "external" })}${btn("Clear", { sm: true, ghost: true })}`,
        table: L.table(
          [{ t: cb(false), w: 44 }, { t: "Name", w: 300 }, { t: "Category", w: 182 }, { t: "Level", w: 132 }, { t: "Status", w: 158 }, { t: "Version", w: 96 }, { t: "Install command" }, { t: "", w: 88, r: true }],
          APPS.map((a) => ({ sel: sel3.has(a.id), cells: [cb(sel3.has(a.id)), `<span class="x-cell">${PI(a.id, 30)}<span style="display:flex;flex-direction:column;min-width:0"><b>${a.name}</b><small class="t-mut x-ell" style="font-size:11.5px">${a.tag}</small></span></span>`, CAT[a.cat][0], badge(LEVEL[a.level], a.level === "required" ? "acc" : ""), stLine(a), a.ver ? `<span class="mono">${a.ver}</span>` : `<span class="t-dim">—</span>`, a.cmd ? `<span class="mono t-mut">${a.cmd}</span>` : `<span class="t-dim">Get the APK in Settings</span>`, `<span class="x-row" style="justify-content:flex-end">${act(a)}</span>`] })),
          { cls: "tall" },
        ),
        foot: `<span>${noteOmnex}</span>`,
      });
    },

    8: () => {
      const a = by("lmstudio");
      return L.focus({
        crumb: `<span class="x-link">${I("back", 14)}Back to Installs</span>`,
        right: btn("Official download page", { sm: true, icon: "external" }),
        body: `<div class="x-row" style="gap:18px">${PI(a.id, 64)}<div><h1>LM Studio</h1><div class="t-mut" style="margin-top:4px">Local AI · Optional</div></div></div>
          <p class="l8-lead" style="margin-top:0">Desktop app for local models with its own model browser. An alternative to Ollama with a graphical app. Omnex talks to LM Studio's local server and can manage its models through the lms command-line tool.</p>
          <div class="x-stats">${stat("3", "Features unlocked")}${stat("Optional", "Level")}${stat("—", "Installed version")}${stat("—", "Background service")}</div>
          ${L.card({ title: "What it unlocks in Omnex", body: `<div class="x-gap8">${["Local AI chat through LM Studio", "Local AI Center model management and downloads for LM Studio", "Server start and stop from Omnex (with the lms CLI)"].map((u) => `<div class="x-row" style="gap:10px">${I("check", 15, "t-ok")}<span>${u}</span></div>`).join("")}</div>` })}
          ${L.card({ title: "How to install", body: `<ol class="x-bul num">${["Install LM Studio and open it once.", "Download a model in LM Studio, or from Omnex's Local AI Center.", "Turn on its local server (Developer tab → Start server, port 1234).", "In Omnex, Connections → LM Studio → Test."].map((s) => `<li>${s}</li>`).join("")}</ol><div class="x-code" style="margin-top:14px"><span class="t-dim" style="flex:none">PowerShell</span><span>${a.cmd}</span>${btn("Copy", { sm: true })}</div>` })}
          <div class="x-note acc">${I("info", 14)}<span><b style="color:var(--text)">Tip</b> Using a different port? Set it in Connections → LM Studio so Omnex finds the server.</span></div>`,
        bar: `<span class="x-ftxt">${I("installs", 14)}Not installed</span><span class="x-fsep"></span>${btn("Copy command", { icon: "copy" })}${btn("Open Local AI Center", { icon: "cpu" })}${btn("↓ Get LM Studio", { pri: true })}`,
      });
    },

    9: () => L.timeline({
      top: { hub: "Installs", title: "History", sub: "What changed on this computer", right: btn("Check again", { pri: true, icon: "refresh" }) },
      rail: `${cal({ marks: [2, 3, 4, 5] })}<div><div class="x-rail-h">Show</div>${[["Apps", 7, true], ["AI models", 4, true], ["AI skills", 3, true], ["Updates", 3, true], ["Checks", 5, false]].map(([n, c, on]) => `<div class="x-filt">${cb(on)}<span>${n}</span><em>${c}</em></div>`).join("")}</div><div><div class="x-rail-h">Right now</div>${kv([["Installed", "8 of 11"], ["Running", "Ollama, Tailscale"], ["Stopped", `<span class="t-warn">Docker Desktop</span>`]], { w: 76 })}</div><div class="x-note">${I("info", 14)}<span>${noteOmnex}</span></div>`,
      feed: L.day("Today", "Saturday, December 5") +
        L.ev({ time: "10:02", icon: "refresh", tone: "ok", title: "Checked this computer: 8 of 11 installed", badge: badge("Check"), body: "All required and recommended items are installed. Docker Desktop is installed but not running." }) +
        L.ev({ time: "09:40", icon: "puzzle", tone: "acc", title: "Skill installed: code-review", badge: badge("AI skills"), body: "For Claude Code and Codex, in one project only: Omnex. Kept in Omnex's data folder, so the repository stays untouched." }) +
        L.ev({ time: "09:12", icon: "installs", tone: "ok", title: "Model downloaded: qwen3:8b (5.2 GB)", badge: badge("AI models"), body: "Downloaded to Ollama. Fits your PC: 18.4 GB free memory." }) +
        L.day("Yesterday", "Friday, December 4") +
        L.ev({ time: "21:40", icon: "alert", tone: "warn", title: "Docker Desktop stopped", badge: badge("Apps"), body: `Sync fails with "502 Bad Gateway" until it starts again.`, foot: btn("Start Docker Desktop", { sm: true }) + btn("Open the private server guide", { sm: true, ghost: true }) }) +
        L.ev({ time: "16:20", icon: "up", title: "Codex CLI updated: 0.62.0 → 0.63.0", badge: badge("Updates"), body: "Found by Check again. Session Sync keeps working." }) +
        L.day("Thursday, December 3") +
        L.ev({ time: "11:05", icon: "check", tone: "ok", title: "Claude Code found: v2.1.4", badge: badge("Apps"), body: "Claude (your subscription) is ready in AI Chat, Multi-AI and Automation." }) +
        L.ev({ time: "10:40", icon: "check", tone: "ok", title: "Node.js found: v22.12.0", badge: badge("Apps"), body: "Codex CLI can now be installed with npm." }) +
        L.day("Wednesday, December 2") +
        L.ev({ time: "18:30", icon: "puzzle", tone: "acc", title: "Skill installed: pdf", badge: badge("AI skills"), body: "Everywhere: every Claude Code and Codex session on this computer." }),
    }),

    10: () => {
      const s = SKILLS[2];
      return L.workspace({
        top: { hub: "Installs", title: "AI skills", sub: "Skills for Claude Code and Codex", mid: `<span style="margin-left:8px">${hubSeg("AI skills")}</span>`, right: btn("skillsmp.com key", { icon: "key" }) },
        tree: `<div class="x-tree-h"><span>Installs</span>${I("search", 14)}</div>
          ${L.node({ t: "Apps", chev: "closed", icon: I("installs", 14), right: "8/11" })}
          ${L.node({ t: "AI models", chev: "open", icon: I("layers", 14), right: "6" })}${["Hugging Face", "Popular for Ollama", "On this PC"].map((n) => L.node({ d: 1, t: n, sub: true })).join("")}
          ${L.node({ t: "AI skills", chev: "open", icon: I("puzzle", 14), right: "14" })}
          ${L.node({ d: 1, t: "Featured", sub: true, icon: I("star", 13) })}
          ${L.node({ d: 1, t: "Installed", chev: "open", right: "14" })}${["pdf", "frontend-design", "code-review", "systematic-debugging", "docx"].map((n) => L.node({ d: 2, t: `<span class="mono">${n}</span>`, sub: true })).join("")}
          ${L.node({ d: 1, t: "Results for “release”", chev: "open", right: "38" })}${["release-notes", "release-checklist", "semver-bump"].map((n) => L.node({ d: 2, t: `<span class="mono">${n}</span>`, on: n === "release-notes", sub: n !== "release-notes" })).join("")}
          ${L.node({ d: 1, t: "Browse categories", sub: true, icon: I("overview", 13) })}`,
        main: `<div class="x-etabs"><span class="on">${I("docs", 14)}SKILL.md</span><span>${I("folder", 14)}Files · 4</span><span>${I("book", 14)}README</span></div>
          <div class="x-mhead">${skTile(s.n, 40)}<div class="x-grow"><h2 class="mono">${s.n}</h2><div class="x-small">${s.repo} · ★ ${s.stars} · updated ${s.up} · License in repo</div></div>${btn("GitHub source", { icon: "external" })}${btn("Install", { pri: true, icon: "installs" })}</div>
          <div class="x-mbody"><pre class="x-pre"><span class="c">---</span>
<span class="k">name</span>: <span class="s">release-notes</span>
<span class="k">description</span>: <span class="s">Turn merged pull requests and commits into plain</span>
  <span class="s">release notes for users. Use when preparing a release.</span>
<span class="c">---</span>

<span class="n"># Release notes</span>

Write notes a user can read in one minute.

<span class="n">## Steps</span>
1. List merged pull requests since the last tag (<span class="s">git log v1.4.0..HEAD</span>).
2. Group them: New, Improved, Fixed. Drop internal chores.
3. One line per change, starting with what the user can now do.
4. Link each line to its pull request.
5. Put breaking changes first, with what to do about them.

<span class="n">## Style</span>
- Plain words. No jargon, no ticket numbers in the text.
- Past tense for fixes ("Fixed …"), present tense for features.
- Keep the whole note under 300 words.

<span class="n">## Output</span>
Save as <span class="s">RELEASE_NOTES.md</span> and show it before committing.</pre><div class="x-row" style="margin-top:auto;padding-top:14px;border-top:1px solid var(--line);gap:16px">${["SKILL.md", "templates/notes.md", "scripts/collect.sh", "LICENSE"].map((f) => `<span class="x-row x-small mono" style="gap:6px">${I("docs", 13)}${f}</span>`).join("")}<span class="sp"></span><span class="x-small">4 files · 6 KB</span></div></div>`,
        preview: `<div class="x-phead">${I("installs", 15)}Where it installs<span class="sp"></span></div>
          <div class="x-pbody">
            <div class="x-gap8">${[["Everywhere", "Every Claude Code and Codex session on this computer", false], ["One project only…", "Loads only in that project's sessions (5.10.1)", true]].map(([n, d, on]) => `<div class="x-opt ${on ? "on" : ""}">${rd(on)}<div><b>${n}</b><small>${d}</small></div></div>`).join("")}</div>
            <div class="x-field"><label>Project</label>${sel("Omnex", { icon: "laptop" })}</div>
            <div class="x-field"><label>For</label><div class="x-row">${chip("Claude Code", { on: true, icon: "check" })}${chip("Codex", { on: true, icon: "check" })}</div></div>
            <div class="x-gap8"><b>Kept in</b><div class="x-code" style="white-space:normal"><span style="word-break:break-all">%APPDATA%\\com.omnex.app\\projects\\omnex\\skills\\release-notes</span></div><p class="x-small">Project skills live in Omnex's data folder, so your repository stays untouched. Removing the environment removes them.</p></div>
            <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><div class="x-row"><b class="x-grow">Skills in Omnex</b><span class="x-small">on for this project</span></div>${[["code-review", true], ["systematic-debugging", true], ["docx", false]].map(([n, on]) => `<div class="x-row" style="min-height:32px">${skTile(n, 24)}<span class="mono x-grow" style="font-size:12px">${n}</span>${tog(on)}</div>`).join("")}</div>
            <div class="x-note">${I("info", 14)}<span>Installing skills never uses searches. Turn any skill off for one project on the Code page (plug button).</span></div>
          </div>`,
        status: `<span>${I("puzzle", 12)} 14 skills installed</span><span>3 in Omnex only</span><span>Searches left today: 41 of 50</span><span class="sp"></span><span>Live from skillsmp.com · files come straight from GitHub</span>`,
      });
    },
  };

  window.PAGES[14] = {
    folder: "14-installs",
    layouts,
    manifest: [
      { n: 1, name: "Command header", where: "Apps / AI models / AI skills switch and Check again (primary) sit top right; the recommended app's Get and Details buttons sit in its banner, and each card has Open or Get.", best: "Seeing what this computer has and what to add next, category by category." },
      { n: 2, name: "List and detail", where: "Search and filter chips top left; the selected app's Start or Get (primary) and Official download page sit at the right of its detail header.", best: "Fixing one app at a time with its unlocks, install steps, command and tip in view." },
      { n: 3, name: "Bento grid", where: "Check again (primary) top right; tiles carry their own small actions (Get LM Studio, Start, Open →, Browse →).", best: "A one-glance picture of installs, services, models and skills." },
      { n: 4, name: "Tabs and toolbar", where: "Apps, AI models and AI skills tabs under the title; search, category, sort and Claude/ChatGPT switch in the toolbar; Install (primary) in the featured banner.", best: "Browsing and installing skills for Claude Code and Codex." },
      { n: 5, name: "Inspector", where: "Search, category and Hide installed above the cards; the inspector's foot holds Open Local AI Center (primary) and Official download page.", best: "Browsing the store while reading one app's status, unlocks and command." },
      { n: 6, name: "Columns", where: "Search and filters in the bar under the header; each card has its action at the top right; Check again (primary) top right.", best: "Spotting at once what needs attention, what runs, what is installed and what is missing." },
      { n: 7, name: "Table first", where: "Filter chips, progress and search above the table; the bulk bar copies install commands or opens download pages; each row ends with Open, Get or Details.", best: "Setting up a new PC: copy every missing command in one go." },
      { n: 8, name: "Focus", where: "Back to Installs top left and Official download page top right; the floating bar holds Copy command, Open Local AI Center and Get (primary).", best: "Reading one install page calmly before getting it." },
      { n: 9, name: "Timeline", where: "Calendar, Show filters and a Right now summary in the left rail; fixes such as Start Docker Desktop appear inside the event; Check again top right.", best: "Knowing when something was installed, updated or stopped, and what it affected." },
      { n: 10, name: "Workspace", where: "Tree of apps, models and skills on the left; GitHub source and Install (primary) in the skill header; where it installs (everywhere or one project) on the right.", best: "Reading a skill's SKILL.md and choosing exactly where it goes before installing." },
    ],
  };
})();
