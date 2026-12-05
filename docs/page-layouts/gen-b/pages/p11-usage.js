// 11 Usage & Stats (src/pages/UsagePage.tsx, AnalyticsPage.tsx, AiStatusPage.tsx, components/Insights.tsx,
// PlanUsage.tsx): plan meters per account with exact resets and pace, spending and tokens, AI status.
(() => {
  const K = window.K;
  const { I, btn, chip, badge, seg, search, select, kv, table, check, ib, cal, meter, mrow, toggle, tabs, bars, spark, heat, prov, pvDot } = K;

  const PLANS = [
    { id: "claude", n: "Claude", acct: "Personal", plan: "Max plan", src: "Live from Anthropic · 15 s ago", w: [["5-hour window", 38, "Resets today 6:30 PM", "At this pace: about 64% by the reset"], ["Weekly", 61, "Resets Mon 9:00 AM", "On pace to finish the week near 92%"], ["Weekly · Opus", 44, "Resets Mon 9:00 AM", ""]], extra: ["Extra usage this month", "$3.20 of $50", 6] },
    { id: "claude", n: "Claude", acct: "Work", plan: "Team plan", src: "Live from Anthropic · 15 s ago", w: [["5-hour window", 12, "Resets today 7:05 PM", "Plenty of room"], ["Weekly", 30, "Resets Tue 10:00 AM", ""]] },
    { id: "chatgpt", n: "ChatGPT", acct: "Personal", plan: "Plus plan", src: "From Codex logs · 2 min ago", w: [["5-hour window", 100, "Back today 4:10 PM · 1h 29m", "1 queued task waits for it"], ["Weekly", 48, "Resets Mon 6:00 AM", ""]] },
    { id: "gemini", n: "Gemini", acct: "API key", plan: "Pay as you go", src: "Counted by Omnex · estimated", w: [["Requests today", 21, "312 of 1,500 · resets 12:00 AM", ""], ["Tokens per minute", 21, "Headroom 79%", ""]] },
    { id: "openrouter", n: "OpenRouter", acct: "API key", plan: "Soft budget", src: "From OpenRouter · 1 h ago", w: [["This month", 31, "$12.40 of $40", ""]] },
    { id: "eleven", n: "ElevenLabs", acct: "Creator", plan: "Creator plan", src: "From ElevenLabs · 5 min ago", w: [["Characters", 23, "23,410 of 100,000 · resets Dec 18", ""]] },
  ];
  const STATUS = [
    { m: "Claude Opus 5.5", pv: "claude", st: "ok", ans: 142, err: "1 (0.7%)", t: "6.8 s", sp: "54 tok/s", hd: "See Limits", today: "1.9M tok" },
    { m: "Claude Sonnet 5.5", pv: "claude", st: "ok", ans: 96, err: "0", t: "3.9 s", sp: "88 tok/s", hd: "See Limits", today: "0.8M tok" },
    { m: "GPT-5.5 · Codex", pv: "chatgpt", st: "limited", ans: 88, err: "0", t: "4.2 s", sp: "71 tok/s", hd: "See Limits", today: "1.1M tok" },
    { m: "Gemini 3 Pro", pv: "gemini", st: "ok", ans: 41, err: "2 (4.9%)", t: "3.1 s", sp: "96 tok/s", hd: 79, today: "0.4M tok · $1.62" },
    { m: "Gemini 3 Flash", pv: "gemini", st: "failing", ans: 9, err: "4 (44%)", t: "1.4 s", sp: "140 tok/s", hd: 92, today: "0.1M tok · $0.04" },
    { m: "DeepSeek V4 · OpenRouter", pv: "openrouter", st: "slow", ans: 12, err: "0", t: "9.4 s", sp: "22 tok/s", hd: 64, today: "0.2M tok · $0.31" },
    { m: "Llama 4 Scout · local", pv: "local", st: "ok", ans: 63, err: "0", t: "2.2 s", sp: "38 tok/s", hd: "No limit", today: "0.3M tok" },
  ];
  const STL = { ok: ["Working", "ok"], slow: ["Slow", "warn"], failing: ["Failing", "bad"], limited: ["Near its limit", "warn"], unused: ["Not used today", ""] };
  const VENDORS = [["Anthropic", "All good", "ok"], ["OpenAI", "Minor problems", "warn"], ["OpenRouter", "All good", "ok"], ["ElevenLabs", "All good", "ok"], ["GitHub", "All good", "ok"], ["Google Gemini", "No public status feed", ""]];
  const D30 = [4.2, 5.1, 2.0, 1.6, 6.3, 7.4, 5.8, 6.9, 4.4, 1.9, 2.2, 7.8, 8.6, 6.1, 7.2, 5.5, 2.4, 1.8, 6.6, 9.1, 7.7, 8.2, 6.4, 2.6, 2.1, 6.1, 8.45, 5.2, 9.75, 5.1];
  const L30 = D30.map((_, i) => (i % 5 === 0 ? (i < 25 ? `Nov ${6 + i}` : `Dec ${i - 24}`) : ""));
  const MONTH = [6.1, 8.45, 5.2, 9.75, 5.1];
  const split = (v, r) => +(v * r).toFixed(2);
  const STACK = (vals) => [{ v: vals.map((v) => split(v, 0.41)), c: "var(--c-gpt)" }, { v: vals.map((v) => split(v, 0.28)), c: "var(--c-gem)" }, { v: vals.map((v) => split(v, 0.14)), c: "var(--c-claude)" }, { v: vals.map((v) => split(v, 0.17)), c: "#6d6d6d" }];
  const LEG = `<div class="k-legend"><span><i style="background:var(--c-gpt)"></i>OpenAI</span><span><i style="background:var(--c-gem)"></i>Gemini</span><span><i style="background:var(--c-claude)"></i>Anthropic API</span><span><i style="background:#6d6d6d"></i>Other</span></div>`;
  const HEAT = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => { const wk = d < 5; let v = h >= 9 && h <= 18 ? (wk ? 0.55 + 0.4 * Math.abs(Math.sin(h * 1.3 + d)) : 0.15 + 0.2 * Math.abs(Math.sin(h + d))) : h >= 19 && h <= 23 ? 0.25 + 0.3 * Math.abs(Math.sin(h * 0.7 + d * 2)) : h < 2 ? 0.1 : 0; return Math.min(1, v); }));
  const MODELS = [
    ["GPT-5.5", "chatgpt", "OpenAI key", 214, "3.1M", "0.82M", "$14.20"],
    ["Gemini 3 Pro", "gemini", "Gemini key", 312, "1.9M", "0.50M", "$9.56"],
    ["Claude Sonnet 5.5", "claude", "Anthropic API", 58, "0.9M", "0.21M", "$4.90"],
    ["DeepSeek V4", "openrouter", "OpenRouter", 96, "2.6M", "0.60M", "$4.10"],
    ["Images and video", "openai", "OpenAI key", 10, "–", "–", "$1.84"],
    ["Claude Opus 5.5", "claude", "Max plan", 2840, "31.2M", "6.8M", "Plan"],
    ["GPT-5.5 · Codex", "chatgpt", "Plus plan", 1960, "19.1M", "4.9M", "Plan"],
    ["Llama 4 Scout", "local", "This PC", 1204, "4.8M", "1.3M", "Free"],
  ];
  const usd = (v) => "$" + (Number.isInteger(v) ? v : v.toFixed(0));
  const pvS = (id) => prov(id, "", 12).replace('class="k-pv ', 'style="width:22px;height:22px;border-radius:6px" class="k-pv ');
  const planCard = (p, o = {}) => `<div class="k-card" style="display:flex;flex-direction:column;gap:14px;${o.style ?? ""}"><div class="row" style="gap:10px">${prov(p.id)}<div class="grow" style="min-width:0"><div class="row" style="gap:6px"><b>${p.n}</b><span class="mut">· ${p.acct}</span></div><div class="t11 dim">${p.plan}</div></div>${p.w[0][1] >= 100 ? badge("Out of usage", "bad") : ""}</div>${p.w.slice(0, o.max ?? 3).map(([l, v, r, pace]) => `<div class="col" style="gap:4px">${mrow(l, v, r)}${pace && o.pace !== false ? `<span class="t11" style="color:${v >= 100 ? "var(--warn)" : "var(--muted)"}">${pace}</span>` : ""}</div>`).join("")}${p.extra && o.extra !== false ? mrow(p.extra[0], p.extra[2], "", { val: p.extra[1] }) : ""}${o.src !== false ? `<span class="sp"></span><span class="t11 dim row" style="gap:6px">${K.dot(p.src.includes("estimated") ? "need" : "run")}${p.src}</span>` : ""}</div>`;
  const hub = (on, sm = true) => seg(["Limits & resets", "Spending & charts", "AI status", "Weekly report"], on, { sm });
  const stRow = (s) => `<div class="row t13" style="gap:10px;height:34px">${pvS(s.pv)}<span class="grow ell">${s.m}</span>${badge(STL[s.st][0], STL[s.st][1])}</div>`;
  const hbars = (rows, max) => `<div class="col" style="gap:12px">${rows.map(([l, v]) => `<div class="col" style="gap:5px"><div class="row t12"><span class="grow">${l}</span><b>$${v.toFixed(2)}</b></div><div class="k-meter h6"><i class="acc" style="width:${(v / max) * 100}%"></i></div></div>`).join("")}</div>`;
  const RESETS = [["Today", "4:10 PM", "chatgpt", "ChatGPT · Personal", "5-hour window", 100], ["Today", "6:30 PM", "claude", "Claude · Personal", "5-hour window", 38], ["Today", "7:05 PM", "claude", "Claude · Work", "5-hour window", 12], ["Sat", "12:00 AM", "gemini", "Gemini · API key", "Requests today", 21], ["Mon", "6:00 AM", "chatgpt", "ChatGPT · Personal", "Weekly", 48], ["Mon", "9:00 AM", "claude", "Claude · Personal", "Weekly", 61], ["Tue", "10:00 AM", "claude", "Claude · Work", "Weekly", 30], ["Dec 18", "", "eleven", "ElevenLabs · Creator", "Characters", 23]];
  const resetRowC = ([d, t, id, a, w, v]) => `<div class="row t12" style="gap:10px;height:38px"><b style="width:44px">${d}</b><span class="dim" style="width:64px">${t || "all day"}</span>${pvDot(id)}<span class="grow" style="font-weight:600">${a.split(" · ")[0]}</span><span class="mut">${w === "Weekly" ? "week" : w === "5-hour window" ? "5h" : "day"} · ${v}%</span></div>`;
  const resetRow = ([d, t, id, a, w, v]) => `<div class="row" style="gap:12px;height:44px"><div class="col" style="width:64px;line-height:1.2"><b class="t12">${d}</b><span class="t11 dim">${t || "all day"}</span></div>${pvS(id)}<div class="grow" style="min-width:0"><div class="t13 ell" style="font-weight:600">${a}</div><div class="t11 mut">${w} · ${v}% used now</div></div>${I("bell", 14, v >= 90 ? "" : "dim")}</div>`;

  window.PAGES["11"] = {
    title: "Usage & Stats",
    manifest: [
      ["Hub tabs sit above the title; Export CSV and the primary Export report are top right, with Refresh on the Your plans section.", "Opening Usage & Stats to see how much of every plan is left and what this month costs."],
      ["Account search sits above the list of every AI account; Notify me, View queue and It's back sit in the selected account's detail.", "Checking one account at a time: its windows, pace, resets and models."],
      ["Refresh and the primary Export report are top right; each tile links to its full view.", "A one-screen dashboard of limits, money, tokens and AI health."],
      ["Hub tabs sit under the title; range, metric, Export CSV and Save as PDF are in the toolbar, with charts and tables in the grid below.", "Digging into spending and token charts over a chosen range."],
      ["Range and Export CSV are in the top bar; the selected model's numbers with the primary Set a soft budget button are in the right inspector.", "Understanding what one model costs and setting a budget for it."],
      ["Hub tabs and the primary Check now are top right; each AI card sits in its state column with its own action.", "Seeing at a glance which AIs are working, slow, near a limit or failing."],
      ["Range and the primary Export CSV are top right; filter chips sit above the bulk bar (Compare, Set budget, Hide) and the usage table.", "Comparing usage and cost across every model and account in detail."],
      ["Week arrows are top left; Email me every Monday and the primary Save as PDF float at the bottom.", "Reading last week's summary like a short report."],
      ["AI filter and the primary Notify me button are top right; the calendar and filters sit in the right rail.", "Planning around resets and seeing when limits and budgets were hit."],
      ["Sections are in the left tree, limits and the reset calendar in the middle, and smart alerts and data health with the primary Save alerts in the right pane.", "Setting alerts and checking that every usage source is fresh."],
    ],
    L: {
      // 1. Command header
      1: () => ({
        eyebrow: hub(0),
        title: "Usage & Stats",
        summary: "How much of every plan you've used, the same numbers the real apps show, plus what you spend on API keys and how each AI is doing today.",
        actions: btn("Export CSV", { icon: "download", out: true }) + btn("Export report", { icon: "upload", pri: true }),
        stats: [["Claude 5-hour", "38%", "Resets 6:30 PM"], ["ChatGPT 5-hour", "100%", "Back at 4:10 PM", "bad"], ["Spent this month", "$34.60", "API keys · plans cost nothing extra"], ["Month-end forecast", "$214", "Budget $250 · day 5 of 31", "ok"], ["Tokens this month", "78.7M", "62.4M in · 16.3M out"]],
        body: K.sec("Your plans", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${PLANS.slice(0, 4).map((p) => planCard(p, { max: 2, extra: false, style: "height:270px" })).join("")}</div>`, { n: "6 accounts", extra: `<span class="k-link">${I("refresh", 13)}Refresh</span>` }) +
          `<div style="display:grid;grid-template-columns:1.7fr 1fr;gap:24px;flex:1;min-height:0">
            ${K.sec("Daily spend", `<div class="k-card" style="flex:1;display:flex;flex-direction:column;gap:12px"><div class="row"><span class="t12 mut grow">Last 30 days · API keys only</span>${seg(["Spend", "Tokens"], 0, { sm: true })}</div><div style="flex:1;position:relative">${bars({ w: 740, h: 262, values: D30, labels: L30, max: 10, ticks: 4, fmt: (v) => "$" + v, hl: 29, fill: 0.6 })}</div></div>`, { n: "$186 in 30 days", style: "display:flex;flex-direction:column;min-height:0" })}
            ${K.sec("AI status", `<div class="k-card" style="flex:1;padding:8px 16px;display:flex;flex-direction:column"><div class="k-lines">${STATUS.map(stRow).join("")}</div><span class="sp"></span><div class="row t12 mut" style="gap:8px;border-top:1px solid var(--line);margin:0 -16px;padding:10px 16px 2px">${K.dot("need")}<span class="grow">OpenAI status page: minor problems</span><span class="dim">3 min ago</span></div></div>`, { n: "last 24 hours", extra: `<span class="k-link">Details</span>`, style: "display:flex;flex-direction:column;min-height:0" })}
          </div>`,
      }),

      // 2. List and detail
      2: () => {
        const p = PLANS[0];
        return {
          listHead: `<div class="row"><span class="k-title">Accounts</span><span class="dim t12">7</span><span class="sp"></span>${btn("", { sm: true, ghost: true, icon: "refresh" })}</div>${search("Search accounts and AIs")}<div class="row" style="gap:6px">${chip("All", { on: true, n: 7 })}${chip("Plans", { n: 3 })}${chip("API keys", { n: 3 })}${chip("Local", { n: 1 })}</div>`,
          items: PLANS.map((x, i) => `<div class="l2-it ${i === 0 ? "on" : ""}">${prov(x.id)}<div class="grow" style="min-width:0"><div class="row"><span class="t grow">${x.n} · ${x.acct}</span><span class="m">${x.w[0][1]}%</span></div><div class="s" style="margin-bottom:8px">${x.w[0][0]} · ${x.w[0][2].replace(/ · .*/, "")}</div>${meter(x.w[0][1])}</div></div>`).join("") + `<div class="l2-it">${prov("local")}<div class="grow" style="min-width:0"><div class="row"><span class="t grow">Local AI · Ollama</span><span class="m">No limit</span></div><div class="s">RTX 4070 · 12 GB · saved $18.60 this month</div></div></div>`,
          listFoot: `${I("info", 13)}<span class="grow">Queued tasks wait for resets automatically</span>`,
          detailHead: `<header class="k-bar" style="padding:0 32px">${prov("claude")}<b class="t15">Claude · Personal</b>${badge("Max plan", "acc")}<span class="t12 mut row" style="gap:6px">${K.dot("run")}Live from Anthropic · 15 s ago</span><span class="sp"></span>${btn("View queue", { sm: true, ghost: true, icon: "auto" })}${btn("It's back", { sm: true, ghost: true })}</header>`,
          detail: `<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${p.w.slice(0, 2).map(([l, v, r, pace]) => `<div class="k-card" style="display:flex;flex-direction:column;gap:10px"><span class="k-cap">${l}</span><div class="row" style="align-items:baseline;gap:8px"><span style="font-size:34px;font-weight:700;letter-spacing:-.03em">${v}%</span><span class="mut">used</span><span class="sp"></span><span class="t12 mut">${r}</span></div>${meter(v, null, "h8")}<span class="t12 mut">${pace}</span></div>`).join("")}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${K.card("Weekly · Opus", `${mrow("Opus models", 44, "Resets Mon 9:00 AM")}<div style="height:14px"></div>${mrow("Extra usage this month", 6, "Billed by Anthropic at API prices", { val: "$3.20 of $50" })}`)}${K.card("Pace this week", `<div class="row" style="align-items:flex-end;gap:12px">${bars({ w: 300, h: 110, values: [9, 14, 12, 16, 10, 0, 0], ghost: [0, 0, 0, 0, 0, 13, 9], labels: ["M", "T", "W", "T", "F", "S", "S"], max: 20, ticks: 2, pl: 30, fmt: (v) => v + "%", hl: 4 })}<span class="t12 mut" style="padding-bottom:22px;line-height:1.5">Dashed bars: forecast for the weekend at your usual pace.</span></div>`)}</div>
            ${K.card("Models on this account · this week", table([{ h: "Model" }, { h: "Requests", w: "110px", num: true }, { h: "Tokens", w: "110px", num: true }, { h: "Share", w: "200px" }], [
              { c: [`<span class="row" style="gap:8px">${pvS("claude")}Claude Opus 5.5</span>`, "612", "8.4M", `<span class="row" style="gap:8px">${meter(68, "acc", "grow")}<span class="t12 mut">68%</span></span>`] },
              { c: [`<span class="row" style="gap:8px">${pvS("claude")}Claude Sonnet 5.5</span>`, "388", "3.6M", `<span class="row" style="gap:8px">${meter(29, "acc", "grow")}<span class="t12 mut">29%</span></span>`] },
              { c: [`<span class="row" style="gap:8px">${pvS("claude")}Claude Haiku 5</span>`, "74", "0.4M", `<span class="row" style="gap:8px">${meter(3, "acc", "grow")}<span class="t12 mut">3%</span></span>`] },
            ], { cls: "compact" }))}
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${K.card("Subscription value · December", `<div class="row" style="align-items:baseline;gap:8px"><span style="font-size:26px;font-weight:700;letter-spacing:-.02em">$412</span><span class="t12 mut">at API list prices</span></div><span class="t12 mut">for a $200 plan · 2.1× its price so far</span>`)}${K.card("Next resets", `<div class="col" style="gap:8px">${[["Today 6:30 PM", "5-hour window"], ["Mon 9:00 AM", "Weekly and Opus"]].map(([a, b]) => `<div class="row t12"><b style="width:110px">${a}</b><span class="mut grow">${b}</span>${I("bell", 13)}</div>`).join("")}</div>`)}</div>
            <div class="row t13" style="gap:12px;padding:0 4px"><span class="row grow" style="gap:10px">${toggle(true)}Notify me when Claude resets</span><span class="row" style="gap:10px">${toggle(true)}Offer my Work account at 80%</span></div>`,
        };
      },

      // 3. Bento
      3: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Usage & Stats</span><span class="k-sub">ChatGPT is out until 4:10 PM. Everything else has room, and you're on track for $214 this month.</span></div>`,
        right: btn("Refresh", { icon: "refresh", ghost: true }) + btn("Export report", { icon: "upload", pri: true }),
        cols: "repeat(4, 1fr)", rows: "1.2fr 1fr 0.85fr",
        tiles: [
          { c: "1 / 3", r: "1 / 3", title: "Your plans", extra: `<span class="t12 dim">Same numbers as the real apps</span>`, html: `<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px 28px;flex:1">${PLANS.map((p) => `<div class="col" style="gap:10px;min-width:0"><div class="row" style="gap:8px">${pvS(p.id)}<b class="t13">${p.n}</b><span class="t12 mut">· ${p.acct}</span></div>${p.w.slice(0, 2).map(([l, v, r]) => mrow(l, v, r)).join("")}</div>`).join("")}</div>` },
          { c: "3 / 4", r: "1 / 2", title: "Spent this month", html: `<div style="font-size:34px;font-weight:700;letter-spacing:-.03em">$34.60</div><span class="t12 mut">API keys · day 5 of 31</span><span class="sp"></span>${spark([6.1, 8.45, 5.2, 9.75, 5.1], 250, 70)}` },
          { c: "4 / 5", r: "1 / 2", title: "Forecast", html: `<div style="font-size:34px;font-weight:700;letter-spacing:-.03em">$214</div><span class="t12 mut">by Dec 31 at this pace</span><div class="col" style="gap:8px;margin-top:18px">${[["November", "$188"], ["Highest day", "Dec 4 · $9.75"], ["Daily average", "$6.92"]].map(([a, b]) => `<div class="row t12"><span class="mut grow">${a}</span><b>${b}</b></div>`).join("")}</div><span class="sp"></span>${mrow("Monthly budget", 86, "Warns at 80% and 100%", { val: "$214 of $250", t: "warn" })}` },
          { c: "3 / 5", r: "2 / 3", title: "AI status · last 24 hours", extra: `<span class="k-link">Details</span>`, html: `<div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 24px">${STATUS.slice(0, 6).map(stRow).join("")}</div><span class="sp"></span><div class="row t12 mut" style="gap:16px;border-top:1px solid var(--line);padding-top:12px"><span class="row" style="gap:6px">${K.dot("run")}Anthropic all good</span><span class="row" style="gap:6px">${K.dot("need")}OpenAI minor problems</span><span class="row" style="gap:6px">${K.dot("run")}OpenRouter all good</span></div>` },
          { c: "1 / 2", r: "3 / 4", title: "Tokens", html: `<div style="font-size:28px;font-weight:700;letter-spacing:-.02em">78.7M</div><span class="t12 mut">62.4M in · 16.3M out</span><div class="col" style="gap:6px;margin-top:14px">${[["Plans", "62.1M"], ["API keys", "10.6M"], ["Local", "6.1M"]].map(([a, b]) => `<div class="row t12"><span class="mut grow">${a}</span><b>${b}</b></div>`).join("")}</div><span class="sp"></span>${mrow("Through your plans", 79, "", { val: "79%", t: "acc" })}` },
          { c: "2 / 4", r: "3 / 4", title: "Next resets", extra: `<span class="k-link">Calendar</span>`, html: `<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 32px">${RESETS.slice(0, 6).map(resetRowC).join("")}</div>` },
          { c: "4 / 5", r: "3 / 4", title: "Saved by local AI", html: `<div style="font-size:28px;font-weight:700;letter-spacing:-.02em;color:var(--ok)">$18.60</div><span class="t12 mut">vs. GPT-5.5 for the same work</span><div class="col" style="gap:6px;margin-top:14px">${[["Share of work", "18%"], ["GPU", "RTX 4070 · 12 GB"]].map(([a, b]) => `<div class="row t12"><span class="mut grow">${a}</span><b>${b}</b></div>`).join("")}</div><span class="sp"></span><span class="t12 dim">Llama 4 Scout · 1,204 requests</span>` },
        ],
      }),

      // 4. Tabs and toolbar (Spending & charts)
      4: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Usage & Stats</span><span class="k-sub">What each AI cost, how much local models saved and your busiest hours.</span></div>`,
        right: btn("Set a budget", { icon: "dollar", pri: true }),
        tabs: tabs([{ l: "Limits & resets", i: "clock" }, { l: "Spending & charts", i: "usage" }, { l: "AI status", i: "gauge" }, { l: "Weekly report", i: "doc" }], 1),
        toolbar: seg(["This month", "7 days", "30 days", "All time"], 2) + seg(["Spend", "Tokens"], 0) + select("Every account", { icon: "user" }) + `<span class="sp"></span>` + btn("Export CSV", { sm: true, icon: "download" }) + btn("Save as PDF", { sm: true, icon: "doc" }),
        cols: "repeat(3, 1fr)", gridStyle: "grid-template-rows:auto 1.2fr 1fr",
        body: `<div style="grid-column:1/4">${K.stats([["Spent", "$186", "API usage, 30 days"], ["Requests", "6,684", "4,800 through plans"], ["Tokens", "78.7M", "62.4M in · 16.3M out"], ["Subscriptions", "$262/mo", "Claude, ChatGPT, Gemini, ElevenLabs"], ["Saved by local AI", "$18.60", "vs. GPT-5.5", "ok"]])}</div>
          <div class="k-card" style="grid-column:1/3;display:flex;flex-direction:column;gap:10px;position:relative"><div class="row"><span class="k-cap grow">Daily spend by AI</span>${LEG}</div><div style="flex:1">${bars({ w: 790, h: 262, series: STACK(D30), labels: L30, max: 10, ticks: 4, fmt: (v) => "$" + v, fill: 0.6, hl: 21 })}</div><div class="k-tip" style="left:400px;top:64px;line-height:1.6"><b>Thu, Nov 27 · $8.20</b><span class="row" style="gap:6px">${pvDot("chatgpt")}OpenAI<span class="sp"></span>$3.36</span><span class="row" style="gap:6px">${pvDot("gemini")}Gemini<span class="sp"></span>$2.30</span><span class="row" style="gap:6px">${pvDot("claude")}Anthropic API<span class="sp" style="min-width:16px"></span>$1.15</span><span class="row" style="gap:6px">${pvDot("local").replace("#bdbdbd", "#6d6d6d")}Other<span class="sp"></span>$1.39</span></div></div>
          <div class="k-card" style="display:flex;flex-direction:column;gap:12px"><span class="k-cap">When you use AI</span><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${[["Peak hour", "11 AM"], ["Busiest day", "Thursday"], ["Late nights", "6%"]].map(([a, b]) => `<div class="col" style="gap:2px;padding:8px 10px;border:1px solid var(--line);border-radius:8px"><span class="t11 dim">${a}</span><b class="t14">${b}</b></div>`).join("")}</div><div style="flex:1;display:flex;align-items:center;justify-content:center">${heat(HEAT, { cs: 11 })}</div><div class="row t11 dim"><span class="grow">Busiest: weekdays 10 AM to noon</span><span>Less</span>${["#2d2547", "#46367a", "#6a4fb8", "#9a7ff0"].map((c) => `<i style="width:10px;height:10px;border-radius:2px;background:${c};display:inline-block"></i>`).join("")}<span>More</span></div></div>
          <div class="k-card" style="display:flex;flex-direction:column;gap:12px"><span class="k-cap">By project</span>${hbars([["Omnex", 14.8], ["RovePlay", 9.4], ["NestEgg Finance", 5.2], ["Personal", 3.1], ["No project", 2.1]], 16)}</div>
          <div class="k-card" style="grid-column:2/4;padding:12px 0 0;display:flex;flex-direction:column"><div class="row" style="padding:0 16px 8px"><span class="k-cap grow">By model</span><span class="t12 dim">This range</span></div>${table([{ h: "Model" }, { h: "Requests", w: "100px", num: true }, { h: "Tokens in", w: "110px", num: true }, { h: "Tokens out", w: "110px", num: true }, { h: "Cost", w: "100px", num: true }], MODELS.slice(0, 7).map(([m, pv, a, r, ti, to, c]) => ({ c: [`<span class="row" style="gap:8px">${pvS(pv)}${m} <span class="dim">· ${a}</span></span>`, r.toLocaleString(), ti, to, `<b>${c}</b>`] })), { cls: "compact" }).replace(/<td class=""/g, '<td style="height:34px" class=""').replace(/<td class="num"/g, '<td style="height:34px" class="num"')}</div>`,
      }),

      // 5. Inspector
      5: () => ({
        bar: `<b class="t15">Spending & charts</b>${hub(1)}<span class="sp"></span>${seg(["This month", "7 days", "30 days", "All time"], 0, { sm: true })}${btn("Export CSV", { sm: true, icon: "download" })}`,
        mainStyle: "padding:24px 28px;gap:20px",
        main: `<div class="k-card" style="display:flex;flex-direction:column;gap:12px"><div class="row"><div class="col grow" style="gap:2px"><span class="k-cap">Daily spend · December</span><span class="t12 mut">$34.60 so far · forecast $214 of your $250 budget</span></div>${LEG}</div>${bars({ w: 880, h: 260, series: STACK([...MONTH, ...Array(9).fill(0)]), ghost: [0, 0, 0, 0, 0, 7.1, 6.8, 3.0, 2.6, 7.2, 7.4, 7.0, 3.1, 2.7], labels: ["Dec 1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14"], max: 12, ticks: 4, fmt: (v) => "$" + v, fill: 0.56 })}<span class="t11 dim">Dashed bars: forecast at your usual pace.</span></div>
          <div class="k-card" style="padding:12px 0 0;flex:1;display:flex;flex-direction:column"><div class="row" style="padding:0 16px 8px"><span class="k-cap grow">By model</span><span class="t12 dim">December</span></div>${table([{ h: "Model" }, { h: "Account", w: "124px" }, { h: "Requests", w: "88px", num: true }, { h: "Tokens", w: "176px", num: true }, { h: "Cost", w: "90px", num: true }], MODELS.slice(0, 6).map(([m, pv, a, r, ti, to, c], i) => ({ sel: i === 0, c: [`<span class="row" style="gap:8px">${pvS(pv)}<b>${m}</b></span>`, `<span class="mut">${a}</span>`, r.toLocaleString(), `${ti} in · ${to} out`, `<b>${c}</b>`] })), { cls: "compact" })}</div>`,
        insp: `<div class="l5-ih"><div class="row" style="gap:10px">${prov("chatgpt")}<div class="col grow"><b class="t14">GPT-5.5</b><span class="t11 dim">OpenAI key · December</span></div></div></div>
          <div class="l5-is"><div class="row" style="align-items:baseline;gap:8px"><span style="font-size:30px;font-weight:700;letter-spacing:-.02em">$14.20</span><span class="t12 mut">41% of API spend</span></div>${kv([["Requests", "214"], ["Tokens in", "3.1M"], ["Tokens out", "0.82M"], ["Avg answer time", "4.2 s"], ["Price", "$1.25 in · $10 out per 1M"]])}</div>
          <div class="l5-is"><span class="k-cap">Soft budget · OpenAI</span>${mrow("This month", 71, "Omnex warns at 80% and 100%. Nothing is blocked.", { val: "$14.20 of $20" })}</div>
          <div class="l5-is"><span class="k-cap">Cheaper for the same work</span>${[["gemini", "Gemini 3 Pro", "$9.80"], ["openrouter", "DeepSeek V4", "$3.90"], ["local", "Llama 4 Scout · local", "Free"]].map(([pv, m, c]) => `<div class="row t12" style="gap:8px">${pvS(pv)}<span class="grow">${m}</span><b>${c}</b></div>`).join("")}<span class="t11 dim">Estimated from list prices for December's GPT-5.5 work.</span></div>
          <div class="l5-is">${btn("Set a soft budget", { pri: true, icon: "dollar", style: "justify-content:center" })}${btn("Compare model prices", { ghost: true, style: "justify-content:center" })}</div>`,
      }),

      // 6. Columns (AI status)
      6: () => {
        const ac = (s, extra = "") => `<div class="l6-k"><div class="row" style="gap:10px">${pvS(s.pv)}<span class="t grow">${s.m}</span></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 12px" class="t12">${[["Answers", s.ans], ["Errors", s.err], ["Avg time", s.t], ["Speed", s.sp]].map(([a, b]) => `<div class="col"><span class="t11 dim">${a}</span><b>${b}</b></div>`).join("")}</div>${typeof s.hd === "number" ? `<div class="row t11 mut" style="gap:8px"><span>Headroom</span>${meter(s.hd, "", "grow")}<span>${s.hd}%</span></div>` : `<span class="t11 dim">Headroom: ${s.hd}</span>`}${extra}</div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">AI status</span><span class="k-sub">How each AI did over the last 24 hours, with its rate-limit headroom.</span></div>`,
          right: hub(2) + btn("Check now", { icon: "refresh", pri: true }),
          sub: `<div class="row" style="gap:8px;padding:0 32px 16px">${VENDORS.map(([v, t, tn]) => `<span class="k-chip" style="height:28px">${K.dot(tn === "ok" ? "run" : tn === "warn" ? "need" : "off")}<b style="font-weight:600;color:var(--text)">${v}</b>${t}</span>`).join("")}<span class="sp"></span><span class="t12 dim">Company status pages · checked 3 min ago</span></div>`,
          cols: [
            { title: "Working", n: 4, lead: K.dot("run"), cards: [STATUS[0], STATUS[1], STATUS[3], STATUS[6]].map((s) => ac(s)).join("") },
            { title: "Slow", n: 1, lead: K.dot("need"), cards: ac(STATUS[5], `<p class="t12 mut" style="line-height:1.5">Answers take about 3× longer than its usual 3.1 s. OpenRouter routes to a busy provider right now.</p>`) },
            { title: "Near its limit", n: 1, lead: K.dot("need"), cards: ac(STATUS[2], `<div class="col" style="gap:8px">${mrow("5-hour window", 100, "Back at 4:10 PM")}${btn("View queue", { xs: true, ghost: true, style: "align-self:flex-start" })}</div>`) },
            { title: "Failing", n: 1, lead: K.dot("bad"), cards: ac(STATUS[4], `<div class="mono" style="background:#1d1414;border:1px solid #4a2626;border-radius:8px;padding:8px 10px;color:#f0b0b0;line-height:1.5;font-size:11px">503 · The model is overloaded. Please try again later.</div><span class="t11 dim">Last error 6 min ago · Omnex retries with backoff</span>`) },
          ],
        };
      },

      // 7. Table first (usage by model and account)
      7: () => {
        const rows = [
          ["Claude Opus 5.5", "claude", "Claude · Personal", "Plan", 2840, "31.2M", "6.8M", "4.1M", "$412 value"],
          ["Claude Sonnet 5.5", "claude", "Claude · Work", "Plan", 420, "3.9M", "0.9M", "0.6M", "$48 value"],
          ["GPT-5.5 · Codex", "chatgpt", "ChatGPT · Personal", "Plan", 1960, "19.1M", "4.9M", "2.2M", "$214 value"],
          ["GPT-5.5", "chatgpt", "OpenAI key", "API", 214, "3.1M", "0.82M", "0.4M", "$14.20"],
          ["Gemini 3 Pro", "gemini", "Gemini key", "API", 312, "1.9M", "0.50M", "–", "$9.56"],
          ["Claude Sonnet 5.5", "claude", "Anthropic key", "API", 58, "0.9M", "0.21M", "0.1M", "$4.90"],
          ["DeepSeek V4", "openrouter", "OpenRouter key", "API", 96, "2.6M", "0.60M", "–", "$4.10"],
          ["GPT image", "openai", "OpenAI key", "API", 9, "–", "–", "–", "$1.24"],
          ["Sora", "openai", "OpenAI key", "API", 1, "–", "–", "–", "$0.60"],
          ["Gemini 3 Flash", "gemini", "Gemini key", "API", 44, "0.3M", "0.08M", "–", "$0.21"],
          ["Llama 4 Scout", "local", "This PC · Ollama", "Local", 1204, "4.8M", "1.3M", "–", "Free"],
          ["Qwen 3 14B", "local", "This PC · Ollama", "Local", 210, "0.6M", "0.2M", "–", "Free"],
          ["Multilingual v3", "eleven", "ElevenLabs · Creator", "Plan", 46, "23.4k chars", "–", "–", "Plan"],
          ["Claude Haiku 5", "claude", "Claude · Personal", "Plan", 74, "0.4M", "0.1M", "–", "$6 value"],
          ["GPT-5.5 mini", "chatgpt", "OpenAI key", "API", 120, "0.8M", "0.2M", "–", "$0.40"],
        ];
        const sel = [3, 4, 6];
        return {
          head: `<span class="k-h2">Usage by model</span>${badge("December", "solid")}${hub(1)}`,
          right: seg(["This month", "30 days", "All time"], 0) + btn("Export CSV", { icon: "download", pri: true }),
          chips: chip("Every account", { caret: true }) + chip("API keys", { on: true, x: true }) + chip("Plans", {}) + chip("Local", {}) + chip("Has cost", {}) + chip("Filter", { icon: "plus" }) + `<span class="sp"></span><span class="t12 mut">API total $34.60 · plans $262/mo</span>`,
          bulk: `${check(true)}<b>3 selected</b>${btn("Compare", { sm: true, icon: "usage" })}${btn("Set a soft budget", { sm: true, icon: "dollar" })}${btn("Notify me at 80%", { sm: true, icon: "bell" })}${btn("Hide", { sm: true, ghost: true, icon: "eye" })}<span class="sp"></span>${btn("Clear selection", { sm: true, ghost: true })}`,
          table: table([{ h: check(false, true), w: "44px" }, { h: "Model" }, { h: "Account", w: "180px" }, { h: "Kind", w: "80px" }, { h: "Requests", w: "96px", num: true }, { h: "Input", w: "104px", num: true }, { h: "Output", w: "96px", num: true }, { h: "Cache read", w: "100px", num: true }, { h: "Cost or value", w: "120px", num: true }], rows.map((r, i) => ({ sel: sel.includes(i), c: [check(sel.includes(i)), `<span class="row" style="gap:8px">${pvS(r[1])}<b class="ell">${r[0]}</b></span>`, `<span class="mut">${r[2]}</span>`, badge(r[3], r[3] === "API" ? "info" : r[3] === "Local" ? "" : "acc"), r[4].toLocaleString(), r[5], r[6], r[7], `<b style="${String(r[8]).includes("value") ? "color:var(--muted);font-weight:500" : ""}">${r[8]}</b>`] })), { cls: "roomy" }),
          foot: `<span class="grow">Value: what plan usage would cost at API list prices. Spending counts paid API use only.</span>`,
        };
      },

      // 8. Focus (Weekly report)
      8: () => ({
        top: `${btn("", { icon: "chevL", ghost: true })}<span class="k-crumb"><b>Nov 28 – Dec 4</b></span>${btn("", { icon: "chevR", ghost: true })}<span class="sp"></span><span class="t12 mut">Weekly report · ready every Monday</span>`,
        style: "width:720px;padding-top:28px;gap:22px",
        body: `<div class="col" style="gap:6px"><span class="k-cap">Your week in AI</span><span style="font-size:30px;font-weight:700;letter-spacing:-.02em;line-height:1.2">A busy week: 1,612 chats and tasks, mostly on Claude.</span></div>
          <p style="font-size:15px;line-height:1.7;color:#dcdcdc">You used AI on all 7 days, with Thursday the busiest. Automation finished 61 tasks on its own, waited out 4 usage limits without losing anything, and local AI did 18% of the work for free.</p>
          ${K.stats([["Chats and tasks", "1,612", "+12% on last week", "ok"], ["API spend", "$41.20", "Budget pace: on track"], ["Saved locally", "$4.80", "Llama 4 Scout"]])}
          <div class="col" style="gap:12px"><span class="k-cap">Who did the work</span>${[["claude", "Claude", 54], ["chatgpt", "ChatGPT", 22], ["local", "Local AI", 18], ["gemini", "Gemini", 6]].map(([pv, n, v]) => `<div class="row t13" style="gap:12px">${pvS(pv)}<span style="width:90px">${n}</span><div class="k-meter h8 grow"><i class="acc" style="width:${v}%"></i></div><b style="width:40px;text-align:right">${v}%</b></div>`).join("")}</div>
          <div class="col" style="gap:10px"><span class="k-cap">Worth knowing</span>${[["alert", "ChatGPT ran out of its 5-hour window twice, both on Thursday afternoon."], ["dollar", "OpenAI spend is at 71% of its $20 soft budget."], ["checkc", "No failed tasks needed you; 2 were retried automatically."]].map(([ic, t]) => `<div class="row t13" style="gap:10px;align-items:flex-start">${I(ic, 15, "mut")}<span style="line-height:1.5">${t}</span></div>`).join("")}</div>
          <div class="col" style="gap:10px"><span class="k-cap">Busiest chats</span>${[["5.10 coding cockpit build", "Claude Opus 5.5", "312 messages"], ["RovePlay store listing", "GPT-5.5", "96 messages"], ["Budget charts refactor", "Claude Sonnet 5.5", "74 messages"]].map(([a, b, c]) => `<div class="row t13" style="gap:10px">${I("chat", 14, "mut")}<b class="grow">${a}</b><span class="t12 mut" style="width:140px">${b}</span><span class="t12 dim" style="width:96px;text-align:right">${c}</span></div>`).join("")}</div>`,
        fab: `<span class="tb">${toggle(true)}<span style="margin-left:4px">Email me every Monday</span></span><span class="sep"></span><span class="tb">${I("copy", 14)}Copy</span><span class="tb">${I("chat", 14)}Discuss in a chat</span>${btn("Save as PDF", { pri: true, icon: "doc" })}`,
      }),

      // 9. Timeline (resets and limits)
      9: () => {
        const ev = (tm, dotc, pv, t, s, extra = "") => `<div class="k-ev"><span class="tm">${tm}</span><span class="ln"><i class="${dotc}"></i></span><div class="bd"><div class="bx">${pvS(pv)}<div class="grow" style="min-width:0"><div class="t">${t}</div><div class="s">${s}</div>${extra}</div></div></div></div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Resets and limits</span><span class="k-sub">Upcoming resets first, then the limits and budgets you hit.</span></div>`,
          right: seg(["All AIs", "Claude", "ChatGPT", "Gemini", "API keys"], 0) + btn("Notify me on every reset", { icon: "bell", pri: true }),
          feed: `<div class="k-day">Coming up<span class="n">Today, Fri, Dec 5</span></div>
            ${ev("4:10 PM", "warn", "chatgpt", "ChatGPT · Personal: 5-hour window resets", "100% used now · 1 queued task resumes then", `<div class="row" style="gap:10px;margin-top:8px;width:420px">${meter(100, null, "grow")}<span class="t11 dim nowrap">in 1h 29m</span></div>`)}
            ${ev("6:30 PM", "acc", "claude", "Claude · Personal: 5-hour window resets", "38% used now · at this pace about 64% by then")}
            ${ev("7:05 PM", "acc", "claude", "Claude · Work: 5-hour window resets", "12% used now")}
            <div class="k-day" style="margin-top:12px">Earlier today</div>
            ${ev("2:15 PM", "bad", "chatgpt", "ChatGPT · Personal hit its 5-hour limit", "Summarize RovePlay tester feedback is waiting for the reset", `<div class="row" style="margin-top:8px">${btn("View queue", { xs: true })}${btn("It's back", { xs: true, ghost: true })}</div>`)}
            ${ev("11:00 AM", "warn", "openai", "OpenAI soft budget at 71%", "$14.20 of $20 this month · warns again at 80%")}
            ${ev("9:12 AM", "", "claude", "Omnex asked to switch to Claude · Work", "Personal reached 80% of its 5-hour window · you chose Keep Personal")}
            <div class="k-day" style="margin-top:12px">Thursday<span class="n">Dec 4</span></div>
            ${ev("3:40 PM", "bad", "chatgpt", "ChatGPT · Personal hit its 5-hour limit", "Back at 8:10 PM · 2 tasks waited and finished after the reset")}
            ${ev("9:00 AM", "ok", "claude", "Claude · Personal: weekly window reached 55%", "Pace forecast: about 92% by Monday's reset")}`,
          rail: cal({ ev: { 1: true, 4: "w", 5: "w", 6: true, 8: "a", 9: "a", 18: "a" } }) +
            `<div class="col" style="gap:10px"><span class="k-cap">Accounts</span>${[["claude", "Claude · Personal", true], ["claude", "Claude · Work", true], ["chatgpt", "ChatGPT · Personal", true], ["gemini", "Gemini · API key", true], ["eleven", "ElevenLabs", false]].map(([pv, t, on]) => `<div class="row t13" style="gap:8px">${check(on)}${pvDot(pv)}<span class="grow">${t}</span></div>`).join("")}</div>` +
            `<div class="col" style="gap:10px"><span class="k-cap">Show</span>${[["Resets", true], ["Limits hit", true], ["Budget warnings", true], ["Switch offers", true]].map(([t, on]) => `<div class="row t13">${check(on)}<span class="grow">${t}</span></div>`).join("")}</div>` + `<div class="k-card" style="margin-top:auto;display:flex;flex-direction:column;gap:8px"><span class="k-cap">This week</span>${[["Limits hit", "3"], ["Tasks that waited", "5 · all finished"], ["Switch offers", "1"]].map(([a, b]) => `<div class="row t12"><span class="mut grow">${a}</span><b>${b}</b></div>`).join("")}</div>`,
        };
      },

      // 10. Workspace (limits + alerts + data health)
      10: () => ({
        top: `<span class="k-crumb">${I("usage", 14)}Usage & Stats<span class="sl">/</span><b>Limits & resets</b></span><span class="sp"></span>${hub(0)}${btn("Refresh", { sm: true, ghost: true, icon: "refresh" })}`,
        tree: `<div class="tr-g">Limits & resets</div>${[["claude", "Claude · Personal", "38%", 1], ["claude", "Claude · Work", "12%"], ["chatgpt", "ChatGPT · Personal", "100%"], ["gemini", "Gemini · API key", "21%"], ["openrouter", "OpenRouter", "31%"], ["eleven", "ElevenLabs", "23%"], ["local", "Local AI", "–"]].map(([pv, t, n, on]) => `<div class="tr-i ${on ? "on" : ""}">${pvDot(pv)}<span>${t}</span><span class="n" style="${n === "100%" ? "color:var(--bad)" : ""}">${n}</span></div>`).join("")}
          <div class="tr-g">Spending & charts</div>${[["usage", "Daily spend"], ["projects", "By project"], ["cpu", "By model"], ["dollar", "Subscription value"]].map(([ic, t]) => `<div class="tr-i">${I(ic, 14)}<span>${t}</span></div>`).join("")}
          <div class="tr-g">More</div>${[["gauge", "AI status"], ["doc", "Weekly report"], ["download", "Export history"]].map(([ic, t]) => `<div class="tr-i">${I(ic, 14)}<span>${t}</span></div>`).join("")}`,
        main: `<div class="col" style="padding:24px 28px;gap:20px;overflow:hidden">
          <div class="row"><b class="t15 grow">Plans</b><span class="t12 dim">A window at 100% counts down to its exact reset, and queued tasks wait for it.</span></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${planCard(PLANS[0], { max: 2, extra: false, style: "height:262px" })}${planCard(PLANS[2], { max: 2, style: "height:262px" })}</div>
          <div class="k-card" style="display:flex;flex-direction:column;gap:4px"><div class="row" style="margin-bottom:6px"><span class="k-cap grow">Reset calendar</span><span class="t12 dim">Tap a bell for a notice when it resets</span></div><div class="k-lines">${RESETS.map(resetRow).join("")}</div></div></div>`,
        preview: `<div class="l10-ph"><b class="grow">Smart alerts</b>${btn("Save alerts", { xs: true, pri: true })}</div>
          <div class="col" style="padding:14px 16px;gap:12px">${[["When an AI resets", "A notice on this PC and your phone", true], ["Weekly window at 80%", "Claude and ChatGPT", true], ["Soft budget at 80% and 100%", "API keys, projects and accounts", true], ["Bring Omnex to the front", "With a popup when I run out of usage", true], ["Daily summary at 6:00 PM", "Usage and spend for the day", false]].map(([a, b, on]) => `<div class="row" style="gap:12px"><div class="grow" style="min-width:0"><div class="t13" style="font-weight:600">${a}</div><div class="t11 dim">${b}</div></div>${toggle(on)}</div>`).join("")}</div>
          <div class="l10-ph" style="border-top:1px solid var(--line)"><b class="grow">Data health</b><span class="t12 dim">every source Omnex reads</span></div>
          <div class="col" style="padding:12px 16px;gap:10px">${[["claude", "Anthropic live usage", "15 s ago", "run"], ["chatgpt", "Codex logs", "2 min ago", "run"], ["openai", "OpenAI usage", "1 h ago", "run"], ["gemini", "Gemini (counted by Omnex)", "estimated", "need"], ["openrouter", "OpenRouter credits", "1 h ago", "run"], ["eleven", "ElevenLabs", "5 min ago", "run"], ["local", "Ollama on this PC", "live", "run"]].map(([pv, t, s, d]) => `<div class="row t12" style="gap:10px">${pvS(pv)}<span class="grow ell">${t}</span><span class="row dim" style="gap:6px">${K.dot(d)}${s}</span></div>`).join("")}</div>`,
      }),
    },
  };
})();
