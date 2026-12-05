// 13 Connections (AI & Setup → Connections): src/pages/ConnectionsPage.tsx, components/Connectors.tsx,
// ConnectionAccounts.tsx, SlackPage.tsx. Mock data only.
(() => {
  const { I, PI, btn, chip, badge, dot, tog, cb, seg, input, sel, meter, kv, h3, link, stat, ring, spark, cal } = window.K;
  const L = window.L;

  // ---- data ----
  const SUBS = [
    { id: "claude-cli", name: "Claude (your subscription)", short: "Claude", kind: "Cloud", live: true, tone: "ok", status: "Connected · Opus 5.5 +3 more · 312 requests this month", brief: "Connected · 312 req", action: "Start chat", models: "Opus 5.5 +3", req: 312, ep: "Claude Code CLI" },
    { id: "codex-cli", name: "ChatGPT (your subscription)", short: "ChatGPT", kind: "Cloud", live: true, tone: "ok", status: "Connected · gpt-5.5 +3 more · 148 requests this month", brief: "Connected · 148 req", action: "Start chat", models: "gpt-5.5 +3", req: 148, ep: "Codex CLI" },
    { id: "gemini-cli", name: "Gemini (your Google account)", short: "Gemini", kind: "Cloud", live: false, tone: "warn", status: "Installed · Sign in needed", brief: "Sign in needed", action: "Sign in…", models: "—", req: 0, ep: "Gemini CLI" },
  ];
  const LOCAL = [
    { id: "ollama", name: "Ollama", kind: "Local", live: true, tone: "ok", status: "Running · qwen3:8b +5 more · localhost:11434 · 86 requests this month", brief: "Running · 6 models", action: "Test", models: "qwen3:8b +5", req: 86, ep: "http://localhost:11434" },
    { id: "lmstudio", name: "LM Studio", kind: "Local", live: false, tone: "mut", status: "Not detected at http://localhost:1234/v1", brief: "Not detected", action: "Test", models: "—", req: 0, ep: "http://localhost:1234/v1" },
    { id: "llamacpp", name: "llama.cpp server", kind: "Local", live: false, tone: "mut", status: "Not detected at http://localhost:8080/v1", brief: "Not detected", action: "Test", models: "—", req: 0, ep: "http://localhost:8080/v1" },
    { id: "jan", name: "Jan", kind: "Local", live: false, tone: "mut", status: "Not detected at http://localhost:1337/v1", brief: "Not detected", action: "Test", models: "—", req: 0, ep: "http://localhost:1337/v1" },
    { id: "gpt4all", name: "GPT4All", kind: "Local", live: false, tone: "mut", status: "Not detected at http://localhost:4891/v1", brief: "Not detected", action: "Test", models: "—", req: 0, ep: "http://localhost:4891/v1" },
    { id: "local-openai", name: "Other local server (OpenAI-compatible)", kind: "Local", live: false, tone: "mut", status: "Not detected at http://localhost:8000/v1", brief: "Not detected", action: "Test", models: "—", req: 0, ep: "http://localhost:8000/v1" },
  ];
  const CLOUD = [
    { id: "anthropic", name: "Claude (Anthropic API)", short: "Anthropic API", kind: "Cloud", live: true, tone: "ok", status: "Connected · claude-opus-5-5 +6 more · 41 requests this month", brief: "Connected · 41 requests", action: "Test", models: "claude-opus-5-5 +6", req: 41, ep: "https://api.anthropic.com" },
    { id: "openai", name: "ChatGPT (OpenAI API)", short: "OpenAI API", kind: "Cloud", live: false, tone: "warn", status: "Needs API key", brief: "Needs API key", action: "Add key", models: "—", req: 0, ep: "https://api.openai.com/v1" },
    { id: "gemini", name: "Gemini", kind: "Cloud", live: true, tone: "ok", status: "Connected · gemini-3-pro +11 more · 9 requests this month", brief: "Connected · 9 requests", action: "Test", models: "gemini-3-pro +11", req: 9, ep: "generativelanguage.googleapis.com" },
    { id: "openrouter", name: "OpenRouter", kind: "Cloud", live: true, tone: "ok", status: "Connected · 320 models · 22 requests this month", brief: "Connected · 22 requests", action: "Test", models: "320 models", req: 22, ep: "https://openrouter.ai/api/v1" },
    { id: "mistral", name: "Mistral", kind: "Cloud", live: false, tone: "warn", status: "Needs API key", brief: "Needs API key", action: "Add key", models: "—", req: 0, ep: "https://api.mistral.ai/v1" },
    { id: "deepseek", name: "DeepSeek", kind: "Cloud", live: false, tone: "warn", status: "Needs API key", brief: "Needs API key", action: "Add key", models: "—", req: 0, ep: "https://api.deepseek.com/v1" },
    { id: "groq", name: "Groq", kind: "Cloud", live: true, tone: "ok", status: "Connected · llama-3.3-70b +8 more · Never used", brief: "Connected · never used", action: "Test", models: "llama-3.3-70b +8", req: 0, ep: "https://api.groq.com/openai/v1" },
    { id: "xai", name: "Grok (xAI API)", short: "Grok (xAI)", kind: "Cloud", live: false, tone: "warn", status: "Needs API key", brief: "Needs API key", action: "Add key", models: "—", req: 0, ep: "https://api.x.ai/v1" },
  ];
  const SYNC = [
    { id: "sync-server", name: "Sync server", kind: "Self-host", live: true, tone: "ok", status: "Connected · 100.88.14.2:8000 · Last synced 2m ago", brief: "Connected · 2m ago", action: "Sync now", models: "—", req: 0, ep: "http://100.88.14.2:8000" },
    { id: "session-sync", name: "Session Sync", kind: "Claude Code · Codex", live: true, tone: "ok", status: "Syncing 3 of 5 folders · 41 sessions · last activity 4m ago", brief: "3 of 5 folders synced", action: "Sync now", models: "—", req: 0, ep: "Every 30 seconds" },
  ];
  const MOCK = { id: "mock", name: "Mock AI (offline test)", kind: "Test", live: true, tone: "mut", status: "Built-in offline test provider · always available", brief: "Always available", action: "Test", models: "mock", req: 0, ep: "built in" };
  const CONNECTORS = [
    { id: "github", name: "GitHub", note: "Repos, issues and pull requests.", cc: "connected", cx: "connected" },
    { id: "notion", name: "Notion", note: "Pages and databases.", cc: "needs sign-in", cx: "added" },
    { id: "fetch", name: "Web pages", note: "Read any web page.", cc: "connected", cx: "connected" },
    { id: "files", name: "A folder", note: "C:\\Users\\Alex\\Projects", cc: "connected", cx: "can't connect" },
  ];
  const stTone = (s) => (s === "connected" ? "ok" : s === "can't connect" ? "bad" : s === "needs sign-in" ? "warn" : "");

  // ---- pieces ----
  const more = `<span class="btn sm" style="padding:0 8px">${I("more", 14)}</span>`;
  const connRow = (c, o = {}) => `<div class="x-r ${o.sel ? "sel" : ""}">${PI(c.id, 36, c.live)}<div class="x-r-t"><b>${c.name} ${badge(c.kind)}</b><small class="t-${c.tone}">${c.status}</small></div><div class="x-r-a">${o.noAction ? "" : btn(c.action, { sm: true })}${more}</div></div>`;
  const group = (title, hint, active, total, rows, unit = "active") => `<section class="x-card flush"><div class="x-card-h"><div class="x-card-t"><div><b>${title} <span class="t-mut" style="font-weight:500">· ${hint}</span></b></div></div><span class="x-small">${active} of ${total} ${unit}</span></div><div class="x-rows">${rows}</div></section>`;
  const conState = (who, s) => badge(`${who}: ${s}`, stTone(s));
  const connector = (c) => `<div class="x-r">${PI(c.id, 32)}<div class="x-r-t"><b>${c.name}</b><small>${c.note}</small></div><div class="x-r-a">${conState("Claude Code", c.cc)}${conState("Codex", c.cx)}</div></div>`;
  const presets = ["GitHub", "Notion", "Linear", "Web pages", "A folder", "Custom"].map((p) => chip(`+ ${p}`)).join("");
  const hub = "AI &amp; Setup";

  const layouts = {
    1: () => L.command({
      hub, title: "Connections", summary: "You have 9 connections active. Click a name for details and settings.",
      actions: btn("Accounts", { icon: "accounts", cls: "lg" }) + btn("Detect again", { pri: true, icon: "refresh", cls: "lg" }),
      stats: stat("9 of 19", "Active connections", { icon: "plug", meter: 47, meterTone: "acc" }) + stat("2 of 3", "Subscriptions", { icon: "star", sub: "Gemini needs sign-in", subTone: "warn" }) + stat("1 running", "Local models", { icon: "cpu", sub: "Ollama · 6 models" }) + stat("4 of 8", "Cloud API keys", { icon: "key", sub: "4 need a key" }) + stat("4", "Connectors", { icon: "mcp", sub: "Claude Code and Codex" }),
      body: `${group("Your subscriptions", "no API key needed", 2, 3, SUBS.map((c) => connRow(c)).join(""))}
        <section class="x-card flush"><div class="x-card-h"><div class="x-card-t"><div><b>Connectors <span class="t-mut" style="font-weight:500">· tools for Claude Code and Codex on every account</span></b></div></div><span class="x-small">Tokens stay in Windows' credential vault</span></div>
          <div class="x-rows" style="display:grid;grid-template-columns:1fr 1fr">${CONNECTORS.map(connector).join("")}</div>
          <div class="x-row x-wrap" style="padding:12px 16px;border-top:1px solid var(--line)"><span class="x-small" style="margin-right:4px">Add a connector</span>${presets}</div></section>
        ${group("Local models", "stay on this PC", 1, 6, connRow(LOCAL[0]) + `<div class="x-r"><span class="x-pi" style="width:36px;height:36px;background:#1d1d1d;color:var(--dim)">${I("laptop", 16)}</span><div class="x-r-t"><b>LM Studio, llama.cpp server, Jan, GPT4All and 1 more</b><small>Not detected on this PC. Start the app's local server, then Detect again.</small></div><div class="x-r-a">${btn("Show all 5", { sm: true, chev: true })}</div></div>`)}`,
    }),

    2: () => {
      const li = (c, on) => L.item({ on, lead: PI(c.id, 32, c.live), title: c.short ?? c.name, sub: `<span class="t-${c.tone === "mut" ? "mut" : c.tone}">${c.brief}</span>`, right: c.tone === "warn" ? badge(c.action === "Add key" ? "Key" : "Sign in", "warn") : "" });
      const c = SUBS[0];
      return L.listDetail({
        top: { hub, title: "Connections", sub: "9 of 19 active", right: btn("Detect again", { icon: "refresh" }) },
        tools: input("Search connections", { kbd: "Ctrl F" }) + `<div class="x-row">${chip("All", { on: true, count: 20 })}${chip("Active", { count: 9 })}${chip("Needs you", { count: 5 })}</div>`,
        list: L.group("Subscriptions", SUBS.map((x, i) => li(x, i === 0)), "2 of 3") + L.group("Local", [li(LOCAL[0]), li(LOCAL[1])], "1 of 6") + L.group("Cloud API", [CLOUD[0], CLOUD[2], CLOUD[3], CLOUD[1]].map((x) => li(x)), "4 of 8") + L.group("Sync", SYNC.map((x) => li(x)), "2 of 2"),
        listFoot: `${I("listv", 14)}<span>8 more below: Groq, Mistral, DeepSeek, Grok and 4 local servers</span>`,
        detail: `<div class="l2-dhead">${PI(c.id, 52, true)}<div class="x-grow"><h2>${c.name} ${badge("Cloud")}</h2><p class="t-ok">${c.status}</p></div><div class="x-acts">${btn("Check again", { icon: "refresh" })}${more}</div></div>
          <div class="l2-dbody">
            <div class="x-note ok" style="align-items:center">${I("okc", 16)}<span class="x-grow"><b style="color:var(--text)">Connected</b> with your Claude plan. No API key needed.</span>${btn("Start a chat with Claude", { pri: true, icon: "chat" })}</div>
            <div class="x-grid2">
              ${L.card({ title: "Status", body: kv([["Detail", "Claude Code 2.1.4 · signed in"], ["Models", "Opus 5.5, Sonnet 5.5, Haiku 5 +1"], ["Default context", "200,000 tokens"], ["This month", "312 requests"], ["Sandbox", "Read-only, tools off"], ["Last check", "Just now"]]) })}
              ${L.card({ title: "Accounts", sub: "Pick which sign-in handles new requests", body: `<div class="x-gap8">${[["Default", "This computer's Claude Code sign-in", true], ["Work profile", "Isolated CLI profile · signed in", false]].map(([n, s, a]) => `<div class="x-opt ${a ? "on" : ""}" style="align-items:center"><span class="x-rd ${a ? "on" : ""}"></span><div class="x-grow"><b>${n}</b><small>${s}</small></div>${a ? badge("Active", "acc") : btn("Sign in again", { sm: true })}</div>`).join("")}<span class="x-link" style="margin-top:4px">${I("plus", 13)}Sign in with a different account…</span></div>` })}
            </div>
            <div class="x-grid2">
              ${L.card({ title: "Requests this month", right: `<span class="x-small">312 total · 14 today</span>`, body: spark([4, 6, 9, 7, 12, 10, 14, 11, 9, 13, 16, 12, 18, 15, 17, 14, 19, 22, 18, 16, 20, 24, 19, 21, 26, 23, 14], 400, 72) })}
              ${L.card({ title: "Plan limits", right: `<span class="x-small">Live from your plan</span>`, body: `<div class="x-gap12">${[["5-hour window", 38, "resets in 2h 14m"], ["This week", 61, "resets Monday 9:00"]].map(([n, v, r]) => `<div class="x-gap8"><div class="x-row"><span class="x-grow">${n}</span><b>${v}%</b><span class="x-small">${r}</span></div>${meter(v, v > 60 ? "warn" : "acc")}</div>`).join("")}</div>` })}
            </div>
            ${L.card({ title: "How it works", body: `<p class="x-small">Omnex runs the official CLI in the background with tools turned off and a read-only sandbox, sends the conversation over stdin and streams the reply back. Your sign-in stays inside the CLI; Omnex never sees it, and API-key variables are removed so your plan is always what's used. Usage counts toward your plan's limits.</p><div class="x-row" style="margin-top:12px">${badge("Advanced")}<span class="x-small">Endpoint: default (the installed CLI)</span><span class="sp"></span>${link("Edit endpoint…")}</div>` })}
          </div>`,
      });
    },

    3: () => {
      const brk = [["Subscriptions", 2, 3], ["Local models", 1, 6], ["Cloud API", 4, 8], ["Sync", 2, 2]];
      return L.bento({
        top: { hub, title: "Connections", sub: "9 of 19 active", right: btn("Accounts", { icon: "accounts" }) + btn("Detect again", { pri: true, icon: "refresh" }) },
        grid:
          L.tile({ c: 5, r: 2, cls: "hero", title: "Active connections", icon: "plug", right: "Updated just now", body: `<div class="x-row" style="gap:28px;align-items:center;flex:1">${ring(47, 150, 12, "9", "of 19 active")}<div class="x-grow x-gap16">${brk.map(([n, a, t]) => `<div class="x-gap8"><div class="x-row"><span class="x-grow">${n}</span><b>${a}<span class="t-mut" style="font-weight:500"> / ${t}</span></b></div>${meter((a / t) * 100, "acc")}</div>`).join("")}</div></div><div class="x-small" style="margin-top:12px">Detect again re-checks local apps, keys and sign-ins.</div>` }) +
          L.tile({ c: 4, r: 2, title: "Your subscriptions", icon: "star", right: "no API key needed", body: `<div class="x-gap12">${SUBS.map((c) => `<div class="x-row" style="gap:12px">${PI(c.id, 36, c.live)}<div class="x-grow"><b>${c.short}</b><div class="x-small t-${c.tone}">${c.brief}</div></div>${btn(c.action, { sm: true })}</div>`).join("")}</div>
            <div class="x-gap12" style="margin-top:auto;padding-top:16px;border-top:1px solid var(--line)"><div class="x-small" style="font-weight:600;color:#a3a3a3">Plan limits</div>${[["Claude · 5h", 38], ["Claude · week", 61], ["ChatGPT · 5h", 12]].map(([n, v]) => `<div class="x-row"><span class="x-small" style="width:104px">${n}</span>${meter(v, v > 60 ? "warn" : "acc")}<b style="width:36px;text-align:right">${v}%</b></div>`).join("")}</div>` }) +
          L.tile({ c: 3, r: 2, title: "Needs you", icon: "alert", right: "5", body: `<div class="x-gap8">${[SUBS[2], CLOUD[1], CLOUD[4], CLOUD[5], CLOUD[7]].map((c) => `<div class="x-row" style="gap:10px;min-height:44px">${PI(c.id, 28)}<div class="x-grow"><b class="x-ell" style="display:block">${c.short ?? c.name.replace(/ \(.*/, "")}</b><div class="x-small t-warn">${c.brief}</div></div>${btn(c.action === "Add key" ? "Add key" : "Sign in", { sm: true })}</div>`).join("")}</div>` }) +
          L.tile({ c: 4, r: 2, title: "Connectors", icon: "mcp", right: "4 added", body: `<div class="x-row x-small" style="padding:0 0 8px 40px;gap:0"><span class="x-grow"></span><span style="width:84px;text-align:center">Claude Code</span><span style="width:52px;text-align:center">Codex</span></div><div class="x-gap8">${CONNECTORS.map((c) => `<div class="x-row" style="gap:12px;min-height:44px">${PI(c.id, 28)}<div class="x-grow"><b>${c.name}</b><div class="x-small x-ell">${c.note}</div></div><span style="width:84px;text-align:center">${dot(stTone(c.cc))}</span><span style="width:52px;text-align:center">${dot(stTone(c.cx))}</span></div>`).join("")}</div><div class="x-row x-wrap" style="margin-top:auto;gap:6px">${["GitHub", "Notion", "Linear", "Custom"].map((p) => chip(`+ ${p}`)).join("")}</div>` }) +
          L.tile({ c: 4, title: "Ollama", icon: "cpu", right: `<span class="t-ok">● Running</span>`, body: `<div class="x-row" style="gap:12px">${PI("ollama", 36, true)}<div class="x-grow"><b>6 models · localhost:11434</b><div class="x-small">86 requests this month</div></div>${btn("Test", { sm: true })}</div><div style="margin-top:auto">${spark([3, 5, 4, 6, 8, 5, 7, 9, 6, 8, 10, 7, 9, 12], 330, 56)}</div>` }) +
          L.tile({ c: 4, title: "Slack", icon: "hash", right: "Signed in", body: `<div class="x-row" style="gap:12px">${PI("slack", 36, true)}<div class="x-grow"><b>Acme Studio</b><div class="x-small">Your Slack sign-in in Omnex · no token</div></div></div><div class="x-row x-small" style="gap:16px;margin-top:12px"><span># general <b class="t-acc">3 new</b></span><span># design</span><span># releases</span></div><div class="x-row" style="margin-top:auto">${btn("Catch me up", { sm: true })}${btn("Summarize", { sm: true })}${btn("Draft reply", { sm: true })}</div>` }) +
          L.tile({ c: 4, title: "Sync", icon: "auto", right: "2 of 2", body: `<div class="x-gap12">${SYNC.map((c) => `<div class="x-row" style="gap:12px">${PI(c.id, 32, true)}<div class="x-grow"><b>${c.name}</b><div class="x-small t-ok x-ell">${c.brief}</div></div>${btn("Sync now", { sm: true })}</div>`).join("")}</div>` }) +
          L.tile({ c: 4, title: "ElevenLabs", icon: "voice", right: "Creator", body: `<div class="x-row" style="gap:12px">${PI("elevenlabs", 36, true)}<div class="x-grow"><b>Connected in Omnex</b><div class="x-small">Instant cloning included</div></div></div><div class="x-gap8" style="margin-top:auto"><div class="x-row x-small"><span class="x-grow">Voice slots</span><span>3 of 30 used</span></div>${meter(10, "acc")}</div><div class="x-row" style="margin-top:12px">${btn("Open Voice Studio", { sm: true, icon: "voice" })}</div>` }),
      });
    },

    4: () => {
      const card = (c) => `<div class="x-gc"><div class="x-gc-h">${PI(c.id, 40, c.live)}<div><b>${c.name}</b><small class="mono">${c.ep.replace("https://", "")}</small></div>${badge("Cloud")}</div>
        <div class="x-small t-${c.tone}" style="min-height:20px">${c.status}</div>
        ${kv([["API key", c.live ? `Saved · ends ${({ anthropic: "7Q2c", gemini: "k9Lm", openrouter: "a3F9", groq: "Wd41" })[c.id]}` : `<span class="t-dim">Not set</span>`], ["Last test", c.live ? `<span class="t-ok">✓ ${({ anthropic: "2h ago", gemini: "yesterday", openrouter: "3h ago", groq: "yesterday" })[c.id]}</span>` : `<span class="t-dim">Never</span>`]], { w: 96 })}
        <div class="x-row"><span class="x-small" style="width:96px">This month</span>${meter(Math.min(100, c.req * 2), "acc")}<span class="x-small" style="width:64px;text-align:right">${c.req} req</span></div>
        <div class="x-gc-f">${btn(c.action === "Add key" ? "Add key" : "Test", { sm: true, icon: c.action === "Add key" ? "key" : "bolt" })}${c.live ? btn("Replace key…", { sm: true, ghost: true }) : `<span class="x-small">Billed per use</span>`}<span class="sp"></span>${more}</div></div>`;
      return L.tabs({
        title: "Connections", summary: "API keys are stored in Windows Credential Manager. Omnex keeps only a reference and never shows a stored key again.",
        actions: btn("Accounts", { icon: "accounts" }) + btn("Detect again", { pri: true, icon: "refresh" }),
        tabs: [["All", 20], ["Subscriptions", 3], ["Local", 6], ["Cloud API", 8, true], ["Other", 3]].map(([t, n, on]) => `<span class="${on ? "on" : ""}">${t}<em>${n}</em></span>`).join(""),
        toolbar: input("Search cloud providers", { w: 320 }) + sel("Status: Any", { icon: "filter", w: 170 }) + sel("Sort: Name", { icon: "sort", w: 160 }) + `<span class="sp"></span><span class="x-small">4 of 8 active · billed per use</span>` + seg(["Grid", "List"], "Grid"),
        content: `<div class="x-grid3">${CLOUD.map(card).join("")}<div class="x-gc" style="border-style:dashed;background:transparent"><div class="x-gc-h">${PI("custom", 40)}<div><b>Other API key accounts</b><small>Several keys for one AI</small></div></div><p>Gemini · Work key (active) and OpenRouter · Personal. Pick which key handles new requests.</p><div class="x-note">${I("info", 14)}<span>A ChatGPT Plus or Claude Pro subscription does not include API access: keys come from platform.openai.com and platform.claude.com.</span></div><div class="x-gc-f">${btn("Manage accounts", { sm: true })}</div></div></div>`,
      });
    },

    5: () => {
      const c = LOCAL[0];
      return L.inspector({
        top: { hub, title: "Connections", sub: "9 of 19 active", right: btn("Detect again", { icon: "refresh" }) },
        main: `<div class="x-row">${seg(["All", "Subscriptions", "Local", "Cloud API", "Other"], "All")}<span class="sp"></span><span class="x-small">Click a name for details and settings.</span></div>
          ${group("Local models", "stay on this PC", 1, 6, LOCAL.map((x, i) => connRow(x, { sel: i === 0 })).join(""))}
          ${group("Sync", "your server and terminal sessions", 2, 2, SYNC.map((x) => connRow(x)).join(""))}
          ${group("Testing", "offline, no account", 1, 1, connRow(MOCK))}`,
        insp: `<div class="x-insp-head">${PI(c.id, 44, true)}<div><b>Ollama</b><small class="t-ok">Local · Running</small></div>${more}</div>
          <div class="x-insp-body">
            ${L.isec("Endpoint", `<div class="x-gap8">${input("", { icon: "link", value: "http://localhost:11434", mono: true, cls: "grow" })}<div class="x-row">${btn("Save", { sm: true, cls: "" })}${btn("Reset", { sm: true, ghost: true })}<span class="x-small">Default endpoint</span></div></div>`)}
            ${L.isec("Status", kv([["Detail", "Ollama 0.13.1 · 6 models"], ["Models", "qwen3:8b, llama3.2:3b +4"], ["This month", "86 requests"], ["Context", "8,192 tokens"], ["Blocked offline", "No · local"]], { w: 112 }))}
            ${L.isec("Last test", `<div class="x-note ok">${I("okc", 14)}<span>Connected · 6 models: qwen3:8b, llama3.2:3b, gemma3:12b, deepseek-r1:14b…</span></div>`)}
            ${L.isec("Requests this month", `${spark([2, 3, 2, 4, 6, 3, 5, 7, 4, 6, 8, 5, 7, 9, 6, 8], 320, 56)}<div class="x-row x-small" style="margin-top:8px"><span class="x-grow">86 requests</span><span>about $0 · runs on this PC</span></div>`)}
            ${L.isec("Used by", `<div class="x-row x-wrap" style="gap:6px">${chip("AI Chat")}${chip("Multi-AI")}${chip("Knowledge search")}</div>`)}
          </div>
          <div class="x-insp-foot">${btn("Test connection", { pri: true, icon: "bolt" })}${btn("Open Local AI Center", { icon: "cpu" })}</div>`,
      });
    },

    6: () => {
      const kc = (c) => L.kcard({ lead: PI(c.id, 30, c.live), title: c.short ?? c.name.replace(" (OpenAI-compatible)", ""), sub: `<span class="t-${c.tone}">${c.brief}</span>`, act: btn(c.action, { sm: true }) });
      const mini = (who, s) => `<span class="x-row x-small" style="gap:6px">${dot(stTone(s))}${who}</span>`;
      return L.columns({
        top: { hub, title: "Connections", sub: "Grouped by kind", right: btn("Accounts", { icon: "accounts" }) + btn("Detect again", { pri: true, icon: "refresh" }) },
        toolbar: `${chip("All", { on: true, count: 20 })}${chip("Active", { count: 9 })}${chip("Needs you", { count: 5 })}${chip("Not detected", { count: 5 })}<span class="sp"></span>${input("Search connections", { w: 280, cls: "sm" })}`,
        cols: [
          { title: "Subscriptions", count: "2 / 3", dot: dot("ok"), cards: SUBS.map(kc).join("") + L.kcard({ title: "Plan limits", sub: "Live from your plans", body: `<div class="x-gap12" style="margin-top:2px">${[["Claude · 5h", 38], ["Claude · week", 61], ["ChatGPT · 5h", 12], ["ChatGPT · week", 30]].map(([n, v]) => `<div class="x-row"><span style="width:100px">${n}</span>${meter(v, v > 60 ? "warn" : "acc")}<b style="width:34px;text-align:right;color:var(--text)">${v}%</b></div>`).join("")}</div>` }) + `<div class="x-note">${I("info", 14)}<span>No API key needed. Omnex runs the official CLI and your sign-in stays inside it.</span></div>`, foot: `${I("plus", 13)} Sign in with another account` },
          { title: "Local", count: "1 / 6", dot: dot("ok"), cards: LOCAL.map(kc).join("") + `<div class="x-note">${I("info", 14)}<span>In LM Studio, load a model and start the local server (Developer tab). Default port 1234.</span></div>`, foot: `${I("cpu", 13)} Open Local AI Center` },
          { title: "Cloud API", count: "4 / 8", dot: dot("warn"), cards: CLOUD.map(kc).join(""), foot: `${I("key", 13)} Keys in Windows Credential Manager` },
          { title: "Sync and tools", count: "6", dot: dot("ok"), cards: SYNC.map((c) => L.kcard({ lead: PI(c.id, 30, true), title: c.name, sub: `<span class="t-ok">${c.brief}</span>`, act: btn("Sync now", { sm: true }) })).join("") + CONNECTORS.map((c) => L.kcard({ lead: PI(c.id, 30), title: c.name, sub: c.note, foot: mini("Claude Code", c.cc) + `<span style="width:8px"></span>` + mini("Codex", c.cx) })).join(""), foot: `${I("plus", 13)} Add connector` },
        ],
      });
    },

    7: () => {
      const rows = [...SUBS, LOCAL[0], ...CLOUD, ...SYNC, MOCK];
      const selIds = new Set(["openai", "mistral", "deepseek"]);
      return L.tableFirst({
        top: { hub, title: "Connections", sub: "20 connections · 9 active", right: btn("Accounts", { icon: "accounts" }) + btn("Detect again", { pri: true, icon: "refresh" }) },
        chips: `${chip("Hide not detected", { on: true, x: true })}${chip("Kind: All", { chev: true })}${chip("Status: Any", { chev: true })}${chip("Add filter", { icon: "plus", dashed: true })}<span class="sp"></span>${input("Search connections", { w: 260, cls: "sm" })}${sel("Sort: Status", { icon: "sort", cls: "sm", w: 150 })}`,
        bulk: `${cb(true)}<b>3 selected</b><span class="x-small">all need an API key</span><span class="sp"></span>${btn("Add keys…", { sm: true, icon: "key" })}${btn("Edit endpoint…", { sm: true })}${btn("Test connection", { sm: true, icon: "bolt" })}${btn("Clear", { sm: true, ghost: true })}`,
        table: L.table(
          [{ t: cb(false), w: 44 }, { t: "Name", w: 290 }, { t: "Kind", w: 96 }, { t: "Status", w: 200 }, { t: "Models", w: 170 }, { t: "This month", w: 104, r: true }, { t: "Endpoint" }, { t: "", w: 120, r: true }],
          rows.map((c) => ({ sel: selIds.has(c.id), cells: [cb(selIds.has(c.id)), `<span class="x-cell">${PI(c.id, 26, c.live)}<span><b>${c.name}</b></span></span>`, badge(c.id === "session-sync" ? "Sync" : c.kind),`<span class="t-${c.tone}">${c.brief}</span>`, `<span class="${c.models === "—" ? "t-dim" : ""}">${c.models}</span>`, c.req ? `${c.req} req` : `<span class="t-dim">—</span>`, `<span class="mono t-mut">${c.ep.replace("https://", "").replace("http://", "").replace("generativelanguage.googleapis.com", "googleapis.com/v1beta")}</span>`, `<span class="x-row" style="justify-content:flex-end">${btn(c.action, { sm: true })}</span>`] })),
        ),
        foot: `<span>Showing 15 of 20 · 5 local servers not detected are hidden</span><div class="x-pager"><span>${I("chevL", 14)}</span><span class="on">1</span><span>${I("chevR", 14)}</span></div>`,
      });
    },

    8: () => L.focus({
      crumb: `<div class="x-crumb"><span>${hub}</span><span class="sl">/</span><b>Connections</b></div>`,
      right: `<span class="x-small">9 of 19 active</span>`,
      body: `<h1>Connect your AIs</h1><p class="l8-lead">Use the plans you already pay for, run models on this PC, or add an API key. Omnex finds what's installed and keeps every key in Windows Credential Manager.</p>
        ${L.card({ lead: `<span class="x-b acc">1</span>`, title: "Your subscriptions", sub: "No API key needed", cls: "flush", body: `<div class="x-rows">${SUBS.map((c) => connRow(c)).join("")}</div>` })}
        ${L.card({ lead: `<span class="x-b acc">2</span>`, title: "Models on this PC", sub: "Free, private, work offline", cls: "flush", body: `<div class="x-rows">${connRow(LOCAL[0])}<div class="x-r"><span class="x-small x-grow">LM Studio, llama.cpp server, Jan, GPT4All and other OpenAI-compatible servers are not running.</span>${link("How to start one")}</div></div>` })}
        ${L.card({ lead: `<span class="x-b acc">3</span>`, title: "Add an API key", sub: "Billed per use by the provider", body: `<div class="x-row">${sel("ChatGPT (OpenAI API)", { w: 230 })}${input("Paste API key", { icon: "key", cls: "grow" })}${btn("Save key")}</div><p class="x-small" style="margin-top:12px">A ChatGPT Plus or Claude Pro subscription does not include API access: keys come from platform.openai.com and platform.claude.com.</p>` })}`,
      bar: `<span class="x-ftxt">${dot("ok")}9 active · 5 need you</span><span class="x-fsep"></span>${btn("Accounts", { icon: "accounts" })}${btn("Connectors", { icon: "mcp" })}${btn("Detect again", { pri: true, icon: "refresh" })}`,
    }),

    9: () => L.timeline({
      top: { hub, title: "Connections", sub: "Activity", right: btn("Detect again", { pri: true, icon: "refresh" }) },
      rail: `${cal({ marks: [1, 2, 3, 4, 5] })}<div><div class="x-rail-h">Show</div>${[["Subscriptions", 6, true], ["Local models", 4, true], ["Cloud API", 5, true], ["Connectors", 3, true], ["Sync", 4, true], ["Slack", 2, false]].map(([n, c, on]) => `<div class="x-filt">${cb(on)}<span>${n}</span><em>${c}</em></div>`).join("")}</div><div><div class="x-rail-h">Needs you</div><div class="x-gap8">${[["gemini-cli", "Gemini", "Sign in…"], ["openai", "ChatGPT API", "Add key"]].map(([id, n, a]) => `<div class="x-row" style="gap:10px">${PI(id, 24)}<span class="x-grow">${n}</span>${btn(a, { sm: true })}</div>`).join("")}</div></div><div class="x-note">${I("info", 14)}<span>This week: 24 events, 1 sync error (fixed), 1 sign-in waiting.</span></div>`,
      feed: L.day("Today", "Saturday, December 5") +
        L.ev({ time: "10:42", icon: "check", tone: "ok", title: "Ollama passed a connection test", badge: badge("Local"), body: "✓ Connected · 6 models: qwen3:8b, llama3.2:3b, gemma3:12b, deepseek-r1:14b…" }) +
        L.ev({ time: "10:15", icon: "plus", tone: "acc", title: "Connector added: GitHub", badge: badge("Connector"), body: "Added to Claude Code and Codex on every account.", foot: conState("Claude Code", "connected") + conState("Codex", "connected") }) +
        L.ev({ time: "09:30", icon: "alert", tone: "warn", title: "Gemini (your Google account) needs a sign-in", badge: badge("Subscription"), body: "Installed · Sign in needed. Finish signing in in your browser; this row updates by itself.", foot: btn("Sign in…", { sm: true }) }) +
        L.day("Yesterday", "Friday, December 4") +
        L.ev({ time: "18:05", icon: "key", title: "Key saved for Groq", badge: badge("Cloud API"), body: "Saved to Windows Credential Manager." }) +
        L.ev({ time: "14:22", icon: "auto", tone: "ok", title: "Session Sync finished", badge: badge("Sync"), body: "Sync done: 3 sessions updated from Claude Code and Codex." }) +
        L.day("Thursday, December 3") +
        L.ev({ time: "21:46", icon: "check", tone: "ok", title: "Sync server: connected again", badge: badge("Sync"), body: "Docker Desktop started on the server PC. 12 changes that were waiting synced." }) +
        L.ev({ time: "21:40", icon: "xc", tone: "bad", title: "Sync server: sync error", badge: badge("Fixed", "ok"), body: "502 Bad Gateway. Docker Desktop wasn't running on the server PC." }) +
        L.day("Wednesday, December 2") +
        L.ev({ time: "16:08", icon: "auto", title: "Session Sync turned on for 3 folders", badge: badge("Sync"), body: "Omnex, Budget app and Scripts. Sessions from Claude Code and Codex show up as read-only chats." }),
    }),

    10: () => L.workspace({
      top: { hub, title: "Connections", sub: "Connectors", right: btn("Detect again", { icon: "refresh" }) },
      tree: `<div class="x-tree-h"><span>Connections</span>${I("plus", 14)}</div>
        ${L.node({ t: "Subscriptions", chev: "open", right: "2/3" })}${SUBS.map((c) => L.node({ d: 1, icon: PI(c.id, 18), t: c.short, right: dot(c.live ? "ok" : "warn") })).join("")}
        ${L.node({ t: "Local", chev: "open", right: "1/6" })}${L.node({ d: 1, icon: PI("ollama", 18), t: "Ollama", right: dot("ok") })}${L.node({ d: 1, icon: PI("lmstudio", 18), t: "LM Studio", sub: true })}${L.node({ d: 1, icon: I("more", 14), t: "4 more not detected", sub: true })}
        ${L.node({ t: "Cloud API", chev: "closed", right: "4/8" })}
        ${L.node({ t: "Connectors", chev: "open", right: "5" })}${CONNECTORS.map((c) => L.node({ d: 1, icon: PI(c.id, 18), t: c.name, right: dot(stTone(c.cc)) })).join("")}${L.node({ d: 1, icon: PI("linear", 18), t: "Linear", on: true, right: badge("New", "acc") })}
        ${L.node({ t: "Slack", chev: "closed", right: "Acme Studio" })}${L.node({ t: "Sync", chev: "closed", right: "2/2" })}${L.node({ t: "Testing", chev: "closed", right: "1" })}`,
      main: `<div class="x-etabs"><span>${I("mcp", 14)}GitHub</span><span class="on">${I("mcp", 14)}Linear</span><span>${I("plus", 14)}</span></div>
        <div class="x-mhead">${PI("linear", 36)}<div class="x-grow"><h2>New connector: Linear</h2><div class="x-small">Issues and projects. Sign in from Claude Code the first time (/mcp).</div></div>${btn("Cancel", { ghost: true })}${btn("Add connector", { pri: true })}</div>
        <div class="x-mbody">
          <div class="x-field"><label>Preset</label><div class="x-row x-wrap">${["GitHub", "Notion", "Linear", "Web pages", "A folder", "Custom"].map((p) => chip(p, { on: p === "Linear" })).join("")}</div></div>
          <div class="x-grid2"><div class="x-field"><label>Name</label>${input("", { icon: false, value: "linear", mono: true })}</div><div class="x-field"><label>Connection</label>${seg(["Command", "Web address"], "Web address")}</div></div>
          <div class="x-field"><label>Address</label>${input("", { icon: "globe", value: "https://mcp.linear.app/mcp", mono: true })}</div>
          <div class="x-field"><label>Applies to</label><div class="x-gap8">${[["Claude Code", "This computer's sign-in and 1 saved account", true], ["Codex", "This computer's sign-in", true]].map(([n, s, on]) => `<div class="x-opt ${on ? "on" : ""}" style="align-items:center">${cb(on)}<div class="x-grow"><b>${n}</b><small>${s}</small></div></div>`).join("")}</div></div>
          <div class="x-field"><label>Projects <span class="t-dim" style="font-weight:500">· turn it off for one project (5.10.1)</span></label><div class="x-card" style="padding:4px 16px">${[["Omnex", true], ["Budget app", true], ["Game prototype", false], ["Website", true]].map(([n, on]) => `<div class="x-tgl" style="padding:10px 0">${I("laptop", 15)}<div><b>${n}</b></div><span class="x-small">${on ? "On" : "Off for this project"}</span>${window.K.tog(on)}</div>`).join("")}</div></div>
          <div class="x-note acc">${I("lock", 14)}<span>Tokens are kept in Windows' credential vault. Linear asks you to sign in from Claude Code the first time you use it (/mcp).</span></div>
        </div>`,
      preview: `<div class="x-phead">${I("eye", 15)}Preview<span class="sp"></span><span class="x-small" style="font-weight:500">What each agent gets</span></div>
        <div class="x-pbody">
          <div class="x-gap8"><div class="x-row"><b class="x-grow">Claude Code</b>${badge("every account")}</div><pre class="x-pre x-code" style="display:block;white-space:pre"><span class="k">"mcpServers"</span>: {
  <span class="k">"github"</span>: { <span class="k">"command"</span>: <span class="s">"npx"</span>, … },
  <span class="k">"linear"</span>: {
    <span class="k">"type"</span>: <span class="s">"http"</span>,
    <span class="k">"url"</span>: <span class="s">"https://mcp.linear.app/mcp"</span>
  }
}</pre></div>
          <div class="x-gap8"><div class="x-row"><b class="x-grow">Codex</b>${badge("this computer")}</div><pre class="x-pre x-code" style="display:block;white-space:pre"><span class="c"># config.toml</span>
<span class="k">[mcp_servers.linear]</span>
url = <span class="s">"https://mcp.linear.app/mcp"</span></pre></div>
          <div class="x-gap8"><b>After adding</b>${kv([["Claude Code", `<span class="t-warn">needs sign-in</span>`], ["Codex", "added"], ["Projects", "3 of 4 (off in Game prototype)"]], { w: 96, cls: "wrap" })}</div>
          <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><b>Accounts it goes to</b>${[["Default", "This computer's sign-in", "Claude Code · Codex"], ["Work profile", "Saved Claude account", "Claude Code"]].map(([n, s, a]) => `<div class="x-row" style="gap:10px;min-height:44px">${I("accounts", 15)}<div class="x-grow"><div>${n}</div><div class="x-small">${s}</div></div>${badge(a)}</div>`).join("")}</div>
        </div>`,
      status: `<span>${dot("ok")} 9 active</span><span>${I("mcp", 12)} 4 connectors</span><span>Claude Code 2.1.4</span><span>Codex 0.63</span><span class="sp"></span><span>${I("lock", 12)} Keys in Windows Credential Manager</span>`,
    }),
  };

  window.PAGES[13] = {
    folder: "13-connections",
    layouts,
    manifest: [
      { n: 1, name: "Command header", where: "Detect again (primary) and Accounts sit top right of the big header; each connection row keeps its own action and ⋯ menu at its right edge.", best: "A quick health check of every AI you use, subscriptions first, with the totals in one strip." },
      { n: 2, name: "List and detail", where: "Search and filter chips top left; the selected connection's Start a chat button sits in its green status banner, with Check again and ⋯ in the detail header.", best: "Setting up one connection at a time: its accounts, usage, endpoint and how it works side by side." },
      { n: 3, name: "Bento grid", where: "Detect again and Accounts sit top right; each tile carries its own small action (Sign in, Add key, Sync now, Catch me up).", best: "Seeing at a glance what is active, what needs you and how Ollama, Slack and sync are doing." },
      { n: 4, name: "Tabs and toolbar", where: "Tabs (All, Subscriptions, Local, Cloud API, Other) under the title; search, status filter and sort in the toolbar; Detect again top right.", best: "Managing many API keys: one card per provider with its endpoint, monthly use and key actions." },
      { n: 5, name: "Inspector", where: "Group switch above the list; the inspector on the right holds the endpoint field and, at its foot, Test connection (primary) and Open Local AI Center.", best: "Editing endpoints and testing local servers without leaving the list." },
      { n: 6, name: "Columns", where: "Filter chips and search in a bar under the header; every card has its action bottom left; Detect again top right.", best: "Comparing subscriptions, local servers, cloud keys and sync tools side by side." },
      { n: 7, name: "Table first", where: "Filter chips and sort above the table; the purple bulk bar holds Add keys, Edit endpoint and Test connection for the selected rows; each row ends with its action.", best: "Fixing many connections at once, for example adding several missing API keys." },
      { n: 8, name: "Focus", where: "Everything sits in one centered column; the floating bar at the bottom holds Accounts, Connectors and Detect again (primary).", best: "First-time setup: three plain steps from subscriptions to local models to an API key." },
      { n: 9, name: "Timeline", where: "Calendar and Show filters in the left rail; actions such as Sign in appear inside the event that needs them; Detect again top right.", best: "Finding out when a key was saved, a connector added or sync broke, and what fixed it." },
      { n: 10, name: "Workspace", where: "Tree of every connection on the left; Cancel and Add connector (primary) in the editor header; a live preview of what Claude Code and Codex get on the right.", best: "Adding and checking connectors (MCP servers) like a pro tool, with the resulting config in view." },
    ],
  };
})();
