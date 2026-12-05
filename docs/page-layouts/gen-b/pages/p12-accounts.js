// 12 Accounts (src/pages/AccountsPage.tsx, AccountHealth, Rotation, ElevenLabsAccount, ProfilePage): GitHub,
// ChatGPT, Claude, ElevenLabs and Omnex Account tabs, Health, Rotation & budgets. Keep several accounts
// signed in, each in its own private folder, and pick the one in use with one click.
(() => {
  const K = window.K;
  const { I, btn, chip, badge, seg, search, select, input, kv, table, check, ib, cal, meter, mrow, toggle, tabs, prov, pvDot, field } = K;

  const ACC = [
    { id: "c1", pv: "claude", svc: "Claude", l: "Personal", in: true, on: true, email: "alex@example.com", org: "", plan: "Max plan", w: [["5-hour", 38, "Resets 6:30 PM"], ["Weekly", 61, "Resets Mon"]], work: "38 chats · 12 tasks", last: "Now", since: "Nov 2" },
    { id: "c2", pv: "claude", svc: "Claude", l: "Work", in: true, on: false, email: "alex@work.example", org: "Work team", plan: "Team plan", w: [["5-hour", 12, "Resets 7:05 PM"], ["Weekly", 30, "Resets Tue"]], work: "9 chats · 4 tasks", last: "Yesterday", since: "Oct 18" },
    { id: "c3", pv: "claude", svc: "Claude", l: "Side project", in: false, on: false, email: "", org: "", plan: "", w: [], work: "–", last: "Nov 12", since: "" },
    { id: "g1", pv: "chatgpt", svc: "ChatGPT", l: "Personal", in: true, on: true, email: "alex@example.com", org: "", plan: "Plus plan", w: [["5-hour", 100, "Back 4:10 PM"], ["Weekly", 48, "Resets Mon"]], work: "21 chats · 8 tasks", last: "2:15 PM", since: "Sep 30" },
    { id: "g2", pv: "chatgpt", svc: "ChatGPT", l: "Work", in: false, on: false, email: "", org: "", plan: "", w: [], work: "–", last: "Nov 20", since: "" },
    { id: "h1", pv: "github", svc: "GitHub", l: "@alex-builds", in: true, on: true, email: "Token · 12 repositories", org: "", plan: "", w: [], work: "14 pushes · 3 pull requests", last: "1 h ago", since: "Aug 4" },
    { id: "h2", pv: "github", svc: "GitHub", l: "@alex-at-work", in: true, on: false, email: "Token · 4 repositories", org: "", plan: "Expires Dec 8", w: [], work: "2 pull requests", last: "Dec 2", since: "Sep 9", warn: true },
    { id: "e1", pv: "eleven", svc: "ElevenLabs", l: "Creator", in: true, on: true, email: "Connected in Omnex", org: "", plan: "Creator plan", w: [["Characters", 23, "Resets Dec 18"]], work: "46 clips", last: "1:10 PM", since: "Nov 6" },
  ];
  const KEYS = [["openai", "OpenAI", "Oct 2", "Today"], ["gemini", "Google Gemini", "Nov 14", "2 h ago"], ["openrouter", "OpenRouter", "Sep 30", "1 h ago"], ["claude", "Anthropic", "Nov 2", "Yesterday"], ["hf", "Hugging Face", "Aug 21", "Nov 28"]];
  const DEV = [["monitor", "Desktop PC", "Omnex 5.10.1", "This device"], ["laptop", "MacBook", "Omnex 5.10.1", "5 min ago"], ["phone", "Phone", "Omnex Mobile 2.3", "12 min ago"]];
  const TABS = [{ l: "GitHub", i: "github" }, { l: "ChatGPT", i: "chat" }, { l: "Claude", i: "sparkle" }, { l: "ElevenLabs", i: "mic" }, { l: "Omnex Account", i: "user" }, { l: "Health", i: "heart" }, { l: "Rotation & budgets", i: "swap" }];
  const pvS = (id) => prov(id, "", 12).replace('class="k-pv ', 'style="width:22px;height:22px;border-radius:6px" class="k-pv ');
  const sub = (a) => (a.in ? [a.email, a.org, a.plan].filter(Boolean).join(" · ") || "Signed in" : "Not signed in");
  const acts = (a, o = {}) => a.in && !a.on ? btn("Use this account", { sm: true, pri: !o.noPri }) + btn("Sign out", { sm: true }) : !a.in ? btn("Sign in", { sm: true, pri: !o.noPri }) + btn("Remove", { sm: true, ghost: true }) : btn("Sign out", { sm: true }) + (o.remove !== false ? btn("Remove", { sm: true, ghost: true }) : "");
  const meters = (a, o = {}) => (a.w.length ? `<div style="display:grid;grid-template-columns:repeat(${o.cols ?? a.w.length},1fr);gap:10px 20px">${a.w.map(([l, v, r]) => mrow(l, v, r)).join("")}</div>` : "");
  const accCard = (a, o = {}) => `<div class="k-card ${o.sel ? "sel" : ""}" style="display:flex;gap:14px;align-items:${o.stack ? "stretch" : "center"};${o.stack ? "flex-direction:column;" : ""}${o.style ?? ""}"><div class="row" style="gap:14px;align-items:center;${o.stack ? "" : "flex:1;min-width:0"}">${K.av(a.svc === "GitHub" ? "@" : a.l[0], o.lg ? "lg" : "", a.in ? "" : "opacity:.5")}<div class="grow" style="min-width:0"><div class="row" style="gap:8px"><b class="t14">${a.l}</b>${a.svc === "GitHub" ? "" : I("edit", 13, "dim")}${a.on ? `<span class="inuse">In use</span>` : ""}${a.warn ? badge("Expires Dec 8", "warn") : ""}</div><div class="t12 mut" style="margin-top:2px">${o.svc ? `${a.svc} · ` : ""}${sub(a)}</div></div></div>${o.meters !== false && a.w.length ? `<div style="${o.stack ? "" : "width:300px"}">${meters(a)}</div>` : o.stack ? `<div class="t12 dim" style="flex:1">${a.in ? `Work this week: ${a.work}` : "Sign in to use this account. It keeps its own private folder."}</div>` : ""}${o.acts !== false ? `<div class="row" style="gap:6px;${o.stack ? "margin-top:auto" : ""}">${acts(a, o)}</div>` : ""}</div>`;

  window.PAGES["12"] = {
    title: "Accounts",
    manifest: [
      ["Rotation & budgets and the primary Add account are top right; each account row carries Use this account, Sign in or Sign out.", "Opening Accounts to see which accounts are in use and whether anything needs a sign-in."],
      ["Search and the primary Add account sit above the grouped account list; Rename, Sign out and Remove are in the selected account's header.", "Managing one account at a time, with its limits, folder and rules."],
      ["The primary Add account is top right; each service tile carries its own switch, sign-in or link to Health and Rotation.", "A one-glance status board of every account Omnex signs in to."],
      ["The account-type tabs sit under the title; search, filter and sort are in the toolbar, and each card has its own buttons beside the Add another card.", "Handling several accounts of one service, the way the app does today."],
      ["Account cards fill the middle; the selected account's details with the primary Use this account, Sign out and Remove are in the right inspector.", "Comparing accounts and switching the one in use with full context."],
      ["The primary Add account is top right; each column (In use, Standing by, Needs sign-in, API keys) shows the right action on every card.", "Seeing which accounts are active, idle, broken or just keys."],
      ["Search and the primary Check sign-ins are top right; filter chips sit above the bulk bar (Sign out, Check sign-in, Remove) and the health table.", "Auditing every sign-in, key and device at once."],
      ["Back is top left; Cancel and the primary Add and sign in float at the bottom of the form.", "Adding a new account without distractions."],
      ["The service filter and the primary Add account are top right; the calendar and event filters are in the right rail.", "Seeing when accounts switched, signed in, or asked to rotate."],
      ["Services and accounts are in the left tree, rotation rules and budgets in the middle with the primary Add rule, and a live preview of the ask-first prompt on the right.", "Setting up ask-first rotation and soft budgets across accounts."],
    ],
    L: {
      // 1. Command header
      1: () => ({
        title: "Accounts",
        summary: "Sign in to the accounts Omnex uses. Keep as many signed in as you like and pick the one in use with one click.",
        actions: btn("Rotation & budgets", { icon: "swap", out: true }) + btn("Add account", { icon: "plus", pri: true }),
        stats: [["Accounts", "8", "6 signed in"], ["In use", "4", "Claude, ChatGPT, GitHub, ElevenLabs"], ["API keys", "5", "All used this month"], ["Devices", "3", "Checked in within 15 min"], ["Health", "1 to check", "GitHub work token expires Dec 8", "warn"]],
        body: K.sec("In use now", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${[ACC[0], ACC[3], ACC[5], ACC[7]].map((a) => `<div class="k-card" style="display:flex;flex-direction:column;gap:12px;height:232px"><div class="row" style="gap:10px">${prov(a.pv)}<div class="grow" style="min-width:0"><div class="row" style="gap:6px"><b>${a.svc}</b><span class="mut">· ${a.l}</span></div><div class="t11 dim ell">${sub(a)}</div></div></div>${a.w.length ? `<div class="col" style="gap:10px">${a.w.map(([l, v, r]) => mrow(l, v, r)).join("")}</div>` : `<div class="col t12" style="gap:8px">${[["Repositories", "12"], ["This week", "14 pushes · 3 pull requests"]].map(([x, y]) => `<div class="row"><span class="mut grow">${x}</span><span>${y}</span></div>`).join("")}</div>`}<span class="sp"></span><div class="row"><span class="inuse">In use</span><span class="sp"></span><span class="k-link">Switch</span></div></div>`).join("")}</div>`) +
          `<div style="display:grid;grid-template-columns:1.6fr 1fr;gap:24px;flex:1;min-height:0">
            ${K.sec("Other accounts", `<div class="k-card" style="padding:0 16px;flex:1;display:flex;flex-direction:column"><div class="k-lines" style="flex:1;display:flex;flex-direction:column">${[ACC[1], ACC[6], ACC[2], ACC[4]].map((a) => `<div class="row" style="gap:12px;padding:13px 0;flex:1">${pvS(a.pv)}<div class="grow" style="min-width:0"><div class="row" style="gap:8px"><b>${a.svc} · ${a.l}</b>${a.warn ? badge("Expires Dec 8", "warn") : ""}</div><div class="t12 mut">${sub(a)}</div></div>${a.w.length ? `<div style="width:150px">${mrow("5-hour", a.w[0][1], "")}</div>` : ""}<div class="row" style="gap:6px;width:250px;justify-content:flex-end">${a.warn ? btn("Renew token", { xs: true }) + btn("Sign out", { xs: true, ghost: true }) : a.in ? btn("Use this account", { xs: true }) + btn("Sign out", { xs: true, ghost: true }) : btn("Sign in", { xs: true }) + btn("Remove", { xs: true, ghost: true })}</div></div>`).join("")}</div></div>`, { n: "2 standing by · 2 not signed in", style: "display:flex;flex-direction:column;min-height:0" })}
            ${K.sec("API keys", `<div class="k-card" style="padding:0 16px;flex:1;display:flex;flex-direction:column"><div class="k-lines" style="flex:1;display:flex;flex-direction:column">${KEYS.map(([pv, n, s, u]) => `<div class="row t13" style="gap:10px;padding:11px 0;flex:1">${pvS(pv)}<b class="grow">${n}</b><span class="t12 dim">saved ${s}</span><span class="t12 mut" style="width:76px;text-align:right">${u}</span></div>`).join("")}</div></div>`, { n: "in your system vault", extra: `<span class="k-link">Connections</span>`, style: "display:flex;flex-direction:column;min-height:0" })}
          </div>`,
      }),

      // 2. List and detail
      2: () => {
        const grp = (s) => ACC.filter((a) => a.svc === s);
        const it = (a, on) => `<div class="l2-it ${on ? "on" : ""}" style="align-items:center">${K.av(a.svc === "GitHub" ? "@" : a.l[0], "", a.in ? "width:36px;height:36px" : "width:36px;height:36px;opacity:.5")}<div class="grow" style="min-width:0"><div class="row" style="gap:8px"><span class="t grow">${a.l}</span>${a.on ? `<span class="inuse">In use</span>` : ""}</div><div class="s">${a.in ? a.plan || a.email : "Not signed in"}</div></div></div>`;
        return {
          listHead: `<div class="row"><span class="k-title">Accounts</span><span class="dim t12">8</span><span class="sp"></span>${btn("Add account", { sm: true, icon: "plus", pri: true })}</div>${search("Search accounts")}`,
          items: ["Claude", "ChatGPT", "GitHub", "ElevenLabs"].map((s) => `<div class="l2-grp row" style="gap:8px">${pvDot(ACC.find((a) => a.svc === s).pv)}${s}</div>${grp(s).map((a) => it(a, a.id === "c1")).join("")}`).join(""),
          listFoot: `${I("shield", 13)}<span class="grow">Each account signs in to its own private folder</span>`,
          detailHead: `<header class="k-bar" style="padding:0 32px">${prov("claude")}<b class="t15">Claude · Personal</b><span class="inuse">In use</span><span class="sp"></span>${btn("Rename", { sm: true, ghost: true, icon: "edit" })}${btn("Sign out", { sm: true })}${btn("Remove", { sm: true, ghost: true, icon: "trash" })}</header>`,
          detail: `<div class="row" style="gap:16px">${K.av("P", "lg")}<div class="col grow" style="gap:4px"><span class="k-h2">Personal</span><span class="t13 mut">alex@example.com · Max plan · signed in since Nov 2</span></div>${btn("In use", { icon: "check", style: "opacity:.6" })}</div>
            <div class="k-card" style="display:flex;flex-direction:column;gap:14px"><div class="row"><span class="k-cap grow">Plan usage</span><span class="t11 dim row" style="gap:6px">${K.dot("run")}Live from Anthropic · 15 s ago</span></div><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px">${mrow("5-hour window", 38, "Resets today 6:30 PM")}${mrow("Weekly", 61, "Resets Mon 9:00 AM")}${mrow("Weekly · Opus", 44, "Resets Mon 9:00 AM")}</div></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${K.card("Account", kv([["Email", "alex@example.com"], ["Plan", "Max"], ["Signed in", "Nov 2, through Claude Code"], ["Private folder", "Accounts\\claude-personal"], ["Used by", "Chat, Code and Automation"]]))}${K.card("Work this week", kv([["Chats", "38"], ["Automation tasks", "12"], ["Code sessions", "6"], ["Tokens", "12.4M"], ["Extra usage", "$3.20 of $50"]]))}</div>
            ${K.card("Recent activity", `<div class="col" style="gap:10px">${[["Today 9:12 AM", "Rotation asked at 80% of the 5-hour window · you kept Personal"], ["Yesterday 6:02 PM", "Weekly window passed 55% · on pace for about 92% by Monday"], ["Dec 1", "Extra usage turned on with a $50 monthly cap"]].map(([a, b]) => `<div class="row t12" style="gap:12px"><span class="dim" style="width:120px">${a}</span><span class="grow">${b}</span></div>`).join("")}</div>`)}
            ${K.card("Rotation", `<div class="col" style="gap:10px"><div class="row t13"><span class="grow">Offer my Work account when this one reaches</span>${select("80% used", { sm: true })}</div><div class="row t13" style="gap:8px">${I("swap", 14, "mut")}<span class="grow">Use <b>Work</b> in project <b>RovePlay</b></span>${btn("Remove", { xs: true, ghost: true })}</div><span class="t11 dim">Omnex always asks before switching. It never switches by itself.</span></div>`)}`,
        };
      },

      // 3. Bento
      3: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Accounts</span><span class="k-sub">4 accounts in use, 2 standing by. One GitHub token expires in 3 days.</span></div>`,
        right: btn("Health", { icon: "heart", ghost: true }) + btn("Add account", { icon: "plus", pri: true }),
        cols: "repeat(4, 1fr)", rows: "1.2fr 1fr 0.9fr",
        tiles: [
          { c: "1 / 3", r: "1 / 2", title: "Claude", icon: "sparkle", extra: `<span class="k-link">Add another</span>`, html: `<div class="col" style="gap:12px;flex:1">${[ACC[0], ACC[1]].map((a) => `<div class="row" style="gap:14px;padding:12px;border:1px solid ${a.on ? "#47387a" : "var(--line)"};border-radius:10px;background:${a.on ? "#1b1924" : "transparent"};flex:1">${K.av(a.l[0])}<div class="col" style="width:170px;gap:2px"><div class="row" style="gap:8px"><b>${a.l}</b>${a.on ? `<span class="inuse">In use</span>` : ""}</div><span class="t12 mut">${a.plan}</span></div><div class="grow">${meters(a)}</div>${a.on ? "" : btn("Use this account", { xs: true })}</div>`).join("")}</div>` },
          { c: "3 / 5", r: "1 / 2", title: "ChatGPT", icon: "chat", extra: badge("Out until 4:10 PM", "bad"), html: `<div class="col" style="gap:12px;flex:1">${[ACC[3], ACC[4]].map((a) => `<div class="row" style="gap:14px;padding:12px;border:1px solid ${a.on ? "#47387a" : "var(--line)"};border-radius:10px;background:${a.on ? "#1b1924" : "transparent"};flex:1">${K.av(a.l[0], "", a.in ? "" : "opacity:.5")}<div class="col" style="width:170px;gap:2px"><div class="row" style="gap:8px"><b>${a.l}</b>${a.on ? `<span class="inuse">In use</span>` : ""}</div><span class="t12 mut">${a.in ? a.plan : "Not signed in"}</span></div><div class="grow">${a.in ? meters(a) : `<span class="t12 dim">Sign in with a second ChatGPT account to keep working while Personal resets.</span>`}</div>${a.in ? "" : btn("Sign in", { xs: true })}</div>`).join("")}</div>` },
          { c: "1 / 2", r: "2 / 3", title: "GitHub", icon: "github", html: `<div class="col" style="gap:10px;flex:1">${[ACC[5], ACC[6]].map((a) => `<div class="row t13" style="gap:10px">${K.av("@", "", "width:28px;height:28px;font-size:12px")}<div class="col grow" style="min-width:0"><b class="ell">${a.l}</b><span class="t11 ${a.warn ? "" : "dim"}" style="${a.warn ? "color:var(--warn)" : ""}">${a.warn ? "Token expires Dec 8" : a.email}</span></div>${a.on ? `<span class="inuse">In use</span>` : ""}</div>`).join("")}</div>${btn("Renew work token", { xs: true, style: "align-self:flex-start" })}` },
          { c: "2 / 3", r: "2 / 3", title: "ElevenLabs", icon: "mic", html: `<b>Creator plan</b><span class="t12 mut" style="margin:2px 0 14px">Connected in Omnex</span>${mrow("Characters", 23, "23,410 of 100,000 · resets Dec 18")}<span class="sp"></span><span class="t12 dim">4 of 30 voice slots · cloning included</span>` },
          { c: "3 / 5", r: "2 / 3", title: "Omnex Account", icon: "user", html: `<div class="row" style="gap:14px">${K.av("A", "lg")}<div class="col grow"><b class="t15">Alex</b><span class="t12 mut">alex@example.com · private server connected</span></div>${badge("Syncing", "ok", "refresh")}</div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px;flex:1">${DEV.map(([ic, n, v, s]) => `<div class="col" style="gap:4px;padding:10px 12px;border:1px solid var(--line);border-radius:10px">${I(ic, 15, "mut")}<b class="t12">${n}</b><span class="t11 dim">${v} · ${s}</span></div>`).join("")}</div>` },
          { c: "1 / 3", r: "3 / 4", title: "Health", icon: "heart", extra: `<span class="k-link">Open</span>`, html: `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 24px;flex:1;align-content:center">${[["checkc", "ok", "6 sign-ins healthy"], ["alert", "warn", "GitHub work token expires Dec 8"], ["checkc", "ok", "5 API keys used this month"], ["xc", "", "2 accounts not signed in"]].map(([ic, t, s]) => `<div class="row t13" style="gap:10px"><span class="k-ib sm ${t}">${I(ic, 14)}</span><span>${s}</span></div>`).join("")}</div>` },
          { c: "3 / 5", r: "3 / 4", title: "Rotation & budgets", icon: "swap", extra: `<span class="k-link">Edit</span>`, html: `<div class="col" style="gap:10px;flex:1;justify-content:center">${[["Offer another account at", "80% used"], ["Claude: use Work in project", "RovePlay"], ["ChatGPT: use Personal from", "6:00 PM to 11:00 PM"], ["OpenAI soft budget", "$14.20 of $20"]].map(([a, b]) => `<div class="row t13"><span class="mut grow">${a}</span><b>${b}</b></div>`).join("")}</div>` },
        ],
      }),

      // 4. Tabs and toolbar (Claude tab)
      4: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Accounts</span><span class="k-sub">Sign in to the accounts Omnex uses and pick the one in use with one click.</span></div>`,
        right: btn("Add and sign in", { icon: "plus", pri: true }),
        tabs: tabs(TABS, 2),
        toolbar: search("Search Claude accounts", { w: 300 }) + select("All accounts", { icon: "filter" }) + `<span class="sp"></span>` + select("In use first", { pre: "Sort:" }),
        cols: "repeat(2, 1fr)", gridStyle: "grid-template-rows:1fr 1fr auto",
        body: [ACC[0], ACC[1], ACC[2]].map((a, i) => `<div class="k-card ${i === 0 ? "sel" : ""}" style="display:flex;flex-direction:column;gap:16px"><div class="row" style="gap:14px">${K.av(a.l[0], "lg", a.in ? "" : "opacity:.5")}<div class="col grow" style="gap:3px;min-width:0"><div class="row" style="gap:8px"><b class="t15">${a.l}</b>${I("edit", 13, "dim")}${a.on ? `<span class="inuse">In use</span>` : ""}</div><span class="t12 mut">${sub(a)}</span></div></div>${a.in ? `<div class="col" style="gap:14px">${a.w.map(([l, v, r]) => mrow(l + (l === "5-hour" ? " window" : ""), v, r)).join("")}</div><div class="row t12 mut" style="gap:16px"><span>Work this week: ${a.work}</span><span class="dim">·</span><span>Signed in ${a.since}</span></div>` : `<p class="t13 mut" style="line-height:1.55">Not signed in. Sign in opens a Claude Code window; sign in with this account there and it appears here. It keeps its own private folder, so your other accounts stay signed in.</p>`}<span class="sp"></span><div class="row" style="gap:8px">${acts(a, { noPri: true })}</div></div>`).join("") +
          `<div class="k-card" style="border-style:dashed;background:transparent;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center">${ib("plus", "acc")}<b>Add another Claude account</b><span class="t12 mut" style="max-width:300px;line-height:1.5">Name it, for example “Work” or “Personal”, then sign in. Several can stay signed in at once.</span>${input("Name it, e.g. “Client work”", { ph: true, style: "width:280px" })}</div>` +
          `<div class="row t12 mut" style="grid-column:1/3;gap:8px">${I("info", 13)}Omnex uses whichever account is marked In use for Chat, Code and Automation. Switching takes effect on the next message.</div>`,
      }),

      // 5. Inspector
      5: () => ({
        bar: `<b class="t15">Accounts</b>${seg(["All", "Claude", "ChatGPT", "GitHub", "ElevenLabs"], 0, { sm: true })}<span class="sp"></span>${search("Search accounts", { w: 220, style: "height:30px" })}${btn("Add account", { sm: true, icon: "plus" })}`,
        mainStyle: "padding:24px 28px;gap:12px",
        main: ["Claude", "ChatGPT", "GitHub", "ElevenLabs"].map((s) => `<div class="row t12" style="gap:8px;margin-top:${s === "Claude" ? 0 : 6}px">${pvDot(ACC.find((a) => a.svc === s).pv)}<b class="k-cap" style="color:var(--h3c)">${s}</b></div>` + ACC.filter((a) => a.svc === s).map((a) => accCard(a, { sel: a.id === "c2", acts: false, style: "padding:12px 16px" })).join("")).join(""),
        insp: `<div class="l5-ih"><div class="row" style="gap:12px">${K.av("W", "lg")}<div class="col grow"><div class="row" style="gap:8px"><b class="t15">Work</b>${I("edit", 13, "dim")}</div><span class="t12 mut">Claude · Team plan</span></div></div></div>
          <div class="l5-is">${btn("Use this account", { pri: true, icon: "swap", style: "justify-content:center" })}<span class="t11 dim">Chat, Code and Automation switch on the next message. Personal stays signed in.</span></div>
          <div class="l5-is"><span class="k-cap">Plan usage</span>${mrow("5-hour window", 12, "Resets today 7:05 PM")}${mrow("Weekly", 30, "Resets Tue 10:00 AM")}</div>
          <div class="l5-is"><span class="k-cap">Account</span>${kv([["Email", "alex@work.example"], ["Organization", "Work team"], ["Signed in", "Oct 18"], ["Last used", "Yesterday"], ["Work this week", "9 chats · 4 tasks"]])}</div>
          <div class="l5-is"><span class="k-cap">Rules for this account</span><div class="row t12" style="gap:8px">${I("swap", 13, "mut")}<span class="grow">Use in project <b>RovePlay</b></span></div><div class="row t12" style="gap:8px">${I("dollar", 13, "mut")}<span class="grow">Soft budget for extra usage</span><b>$25</b></div></div>
          <div class="l5-is"><span class="k-cap">Recent activity</span>${[["Yesterday 11:20 AM", "Switched in for RovePlay"], ["Dec 2", "Ran 4 automation tasks"], ["Oct 18", "Signed in through Claude Code"]].map(([a, b]) => `<div class="col t12" style="gap:2px"><span>${b}</span><span class="t11 dim">${a}</span></div>`).join("")}</div>
          <div class="l5-if">${btn("Sign out", { sm: true })}${btn("Remove", { sm: true, ghost: true, icon: "trash" })}</div>`,
      }),

      // 6. Columns
      6: () => {
        const kc = (a, extra = "") => `<div class="l6-k"><div class="row" style="gap:10px">${pvS(a.pv)}<span class="t grow">${a.svc} · ${a.l}</span></div><div class="f">${sub(a)}</div>${a.w.length ? `<div class="col" style="gap:8px">${a.w.map(([l, v, r]) => mrow(l, v, r)).join("")}</div>` : ""}${extra}</div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Accounts</span><span class="k-sub">Every sign-in and key Omnex uses, by what it's doing right now.</span></div>`,
          right: btn("Rotation & budgets", { icon: "swap", ghost: true }) + btn("Add account", { icon: "plus", pri: true }),
          cols: [
            { title: "In use", n: 4, lead: K.dot("acc"), cards: [ACC[0], ACC[3], ACC[5], ACC[7]].map((a) => kc(a, `<div class="row"><span class="inuse">In use</span><span class="sp"></span>${btn("Sign out", { xs: true, ghost: true })}</div>`)).join("") },
            { title: "Standing by", n: 2, lead: K.dot("run"), cards: kc(ACC[1], `<div class="row">${btn("Use this account", { xs: true })}<span class="sp"></span>${btn("Sign out", { xs: true, ghost: true })}</div>`) + kc(ACC[6], `<div class="row">${badge("Expires Dec 8", "warn")}<span class="sp"></span>${btn("Renew token", { xs: true })}</div>`) + `<p class="t12 dim" style="padding:4px;line-height:1.5">Signed in and ready. Omnex offers them when the account in use nears its limit.</p>`, add: "Add another account" },
            { title: "Needs sign-in", n: 2, lead: K.dot("need"), cards: [ACC[2], ACC[4]].map((a) => kc(a, `<p class="t12 mut" style="line-height:1.5">Opens a ${a.svc === "Claude" ? "Claude Code" : "Codex"} sign-in window in its own private folder.</p><div class="row">${btn("Sign in", { xs: true })}<span class="sp"></span>${btn("Remove", { xs: true, ghost: true })}</div>`)).join("") },
            { title: "API keys", n: 5, lead: I("key", 14, "mut"), cards: KEYS.map(([pv, n, s, u]) => `<div class="l6-k"><div class="row" style="gap:10px">${pvS(pv)}<span class="t grow">${n}</span></div><div class="f"><span class="grow">Saved ${s}</span><span>Used ${u}</span></div></div>`).join(""), add: "Add a key in Connections" },
          ],
        };
      },

      // 7. Table first (Health)
      7: () => {
        const sel = [1, 6];
        const signin = (a) => (a.warn ? badge("Expires Dec 8", "warn") : a.in ? badge("Healthy", "ok", "check") : badge("Not signed in"));
        const rows = ACC.map((a, i) => ({ sel: sel.includes(i), c: [check(sel.includes(i)), `<span class="row" style="gap:10px">${pvS(a.pv)}<b class="ell">${a.svc} · ${a.l}</b></span>`, signin(a), a.in ? a.plan || "Token" : "–", a.w.length ? `<span class="row" style="gap:8px">${meter(a.w[0][1], null, "grow")}<span class="t12 mut" style="width:36px">${a.w[0][1]}%</span></span>` : `<span class="dim">–</span>`, `<span class="t12 mut">${a.work}</span>`, a.last, a.on ? `<span class="inuse">In use</span>` : ""] }));
        KEYS.forEach(([pv, n, s, u]) => rows.push({ c: [check(false), `<span class="row" style="gap:10px">${pvS(pv)}<b class="ell">${n} API key</b></span>`, badge("Saved", "ok", "key"), `Saved ${s}`, `<span class="dim">–</span>`, `<span class="t12 mut">In the system vault</span>`, u, ""] }));
        return {
          head: `<span class="k-h2">Health</span>${badge("13", "solid")}`,
          right: search("Search accounts and keys", { w: 260 }) + btn("Check sign-ins", { icon: "refresh", pri: true }),
          chips: chip("Every service", { caret: true }) + chip("Signed in", {}) + chip("Needs attention", { n: 1 }) + chip("API keys", {}) + chip("Has rules", {}) + `<span class="sp"></span><span class="t12 mut">Checked 2 min ago</span>`,
          bulk: `${check(true)}<b>2 selected</b>${btn("Check sign-in", { sm: true, icon: "refresh" })}${btn("Sign out", { sm: true, icon: "logout" })}${btn("Remove", { sm: true, danger: true, icon: "trash" })}<span class="sp"></span>${btn("Clear selection", { sm: true, ghost: true })}`,
          table: table([{ h: check(false, true), w: "44px" }, { h: "Account" }, { h: "Sign-in", w: "140px" }, { h: "Plan", w: "150px" }, { h: "Usage", w: "160px" }, { h: "Work this week", w: "210px" }, { h: "Last used", w: "110px" }, { h: "", w: "90px" }], rows, { cls: "roomy" }),
          foot: `<span class="grow">Devices: Desktop PC (this device) · MacBook 5 min ago · Phone 12 min ago</span><span class="k-link">Your devices</span>`,
        };
      },

      // 8. Focus (add account)
      8: () => ({
        top: `${btn("", { icon: "back", ghost: true })}<span class="k-crumb">Accounts<span class="sl">/</span><b>Add an account</b></span>`,
        style: "width:680px;padding-top:36px;gap:24px",
        body: `<div class="col" style="gap:6px"><span style="font-size:28px;font-weight:700;letter-spacing:-.02em">Add an account</span><span class="t13 mut" style="line-height:1.5">Each account signs in to its own private folder, so several stay signed in at once. Omnex uses whichever one you mark In use.</span></div>
          <div class="col" style="gap:10px"><span class="k-label">Service</span><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${[["claude", "Claude", "Max, Pro or Team", 1], ["chatgpt", "ChatGPT", "Plus, Pro or Team"], ["github", "GitHub", "With a token"], ["eleven", "ElevenLabs", "Voices and sound"], ["omnex", "Omnex Account", "Sync your devices"], ["openai", "API key", "In Connections"]].map(([pv, n, s, on]) => `<div class="row" style="gap:12px;padding:14px;border:1px solid ${on ? "var(--accent)" : "var(--line2)"};border-radius:12px;background:${on ? "#1b1924" : "var(--surface)"}">${prov(pv, "lg", 18)}<div class="col grow" style="min-width:0"><b>${n}</b><span class="t12 mut">${s}</span></div>${K.radio(!!on)}</div>`).join("")}</div></div>
          ${field("Name it", input("Client work", { focus: true }))}
          <div class="k-card" style="display:flex;flex-direction:column;gap:10px"><b>What happens next</b>${[["1", "A Claude Code sign-in window opens."], ["2", "Sign in there with the account you want to add."], ["3", "It appears here within a few seconds, with its plan and usage."]].map(([n, t]) => `<div class="row t13" style="gap:10px"><span class="k-ib sm acc" style="width:22px;height:22px;font-size:11px;font-weight:700">${n}</span><span>${t}</span></div>`).join("")}</div>
          <div class="row t13" style="gap:10px">${toggle(true)}<span>Offer this account when another Claude account reaches 80%</span></div>`,
        fab: `<span class="tb" style="color:var(--dim)">${I("shield", 14)}Nothing is shared between accounts</span><span class="sep"></span>${btn("Cancel", { ghost: true })}${btn("Add and sign in", { pri: true, icon: "plus" })}`,
      }),

      // 9. Timeline
      9: () => {
        const ev = (tm, dotc, pv, t, s, extra = "") => `<div class="k-ev"><span class="tm">${tm}</span><span class="ln"><i class="${dotc}"></i></span><div class="bd"><div class="bx">${pvS(pv)}<div class="grow" style="min-width:0"><div class="t">${t}</div><div class="s">${s}</div>${extra}</div></div></div></div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Account activity</span><span class="k-sub">Sign-ins, switches, keys and devices, newest first.</span></div>`,
          right: seg(["All", "Claude", "ChatGPT", "GitHub", "Keys"], 0) + btn("Add account", { icon: "plus", pri: true }),
          feed: `<div class="k-day">Today<span class="n">Fri, Dec 5</span></div>
            ${ev("2:15 PM", "warn", "chatgpt", "ChatGPT · Personal ran out of its 5-hour window", "Omnex asked: switch to ChatGPT · Work? It isn't signed in yet", `<div class="row" style="margin-top:8px">${btn("Sign in to Work", { xs: true })}${btn("Wait for 4:10 PM", { xs: true, ghost: true })}</div>`)}
            ${ev("1:40 PM", "acc", "github", "GitHub token used by Code", "Pushed omnex/coding-cockpit and opened a pull request · @alex-builds")}
            ${ev("9:12 AM", "acc", "claude", "Rotation asked about Claude · Personal", "80% of the 5-hour window used · you chose Keep Personal")}
            ${ev("8:02 AM", "", "omnex", "Phone checked in", "Omnex Mobile 2.3 · synced notes and 3 approvals")}
            <div class="k-day" style="margin-top:12px">Yesterday<span class="n">Thu, Dec 4</span></div>
            ${ev("5:30 PM", "warn", "github", "GitHub token for @alex-at-work expires in 4 days", "Renew it on GitHub, then paste the new token here", `<div class="row" style="margin-top:8px">${btn("Create one on GitHub", { xs: true, icon: "link" })}</div>`)}
            ${ev("11:20 AM", "ok", "claude", "Switched to Claude · Work for RovePlay", "Rule: use Work in project RovePlay · asked first, you said Switch")}
            ${ev("10:02 AM", "ok", "openrouter", "API key added: OpenRouter", "Saved in your system vault")}
            <div class="k-day" style="margin-top:12px">Tuesday<span class="n">Dec 2</span></div>
            ${ev("4:05 PM", "", "chatgpt", "Rotation asked about ChatGPT · Personal", "Work isn't signed in, so Omnex waited for the reset instead")}
            ${ev("9:30 AM", "ok", "eleven", "Signed in: ElevenLabs · Creator", "Voice Studio and Read aloud now use this account")}`,
          rail: cal({ ev: { 2: true, 4: "w", 5: "a" } }) +
            `<div class="col" style="gap:10px"><span class="k-cap">Show</span>${[["Sign-ins and sign-outs", 4, true], ["Switches and rotation", 6, true], ["Keys and tokens", 3, true], ["Devices", 9, false]].map(([t, n, on]) => `<div class="row t13">${check(on)}<span class="grow">${t}</span><span class="dim t12">${n}</span></div>`).join("")}</div>` +
            `<div class="col" style="gap:10px"><span class="k-cap">Devices</span>${DEV.map(([ic, n, v, s]) => `<div class="row t12" style="gap:8px">${I(ic, 14, "mut")}<span class="grow">${n}</span><span class="dim">${s}</span></div>`).join("")}</div>`,
        };
      },

      // 10. Workspace (Rotation & budgets)
      10: () => {
        const ask = `<div style="background:#1c1c1c;border:1px solid var(--line2);border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.55);padding:18px;display:flex;flex-direction:column;gap:12px">
            <div class="row" style="gap:10px">${prov("claude")}<b class="t14 grow">Switch Claude accounts?</b>${I("x", 14, "dim")}</div>
            <p class="t13" style="line-height:1.55;color:#dcdcdc"><b>Personal</b> has used 80% of its 5-hour window. <b>Work</b> has 88% left. Switch for the rest of this session?</p>
            ${mrow("Personal · 5-hour", 80, "Resets 6:30 PM")}${mrow("Work · 5-hour", 12, "Resets 7:05 PM")}
            <div class="row" style="margin-top:4px"><span class="sp"></span>${btn("Keep Personal", { sm: true })}${btn("Switch to Work", { sm: true, style: "border-color:var(--accent);color:var(--accent-soft);background:var(--accent-deep)" })}</div><span class="t11 dim" style="text-align:center">Not now: ask again at 95%</span></div>`;
        return {
          top: `<span class="k-crumb">${I("user", 14)}Accounts<span class="sl">/</span><b>Rotation & budgets</b></span><span class="sp"></span>${tabs(TABS.slice(4), 2, { style: "border:0;padding:0;gap:18px" })}`,
          tree: `<div class="tr-g">Services</div>${[["claude", "Claude", "3"], ["chatgpt", "ChatGPT", "2"], ["github", "GitHub", "2"], ["eleven", "ElevenLabs", "1"], ["omnex", "Omnex Account", ""]].map(([pv, t, n]) => `<div class="tr-i">${pvDot(pv)}<span>${t}</span><span class="n">${n}</span></div>`).join("")}
            <div class="tr-g">In use</div>${[ACC[0], ACC[3], ACC[5], ACC[7]].map((a) => `<div class="tr-i">${pvDot(a.pv)}<span>${a.svc} · ${a.l}</span></div>`).join("")}
            <div class="tr-g">Settings</div>${[["heart", "Health"], ["swap", "Rotation & budgets", 1], ["key", "API keys"], ["monitor", "Your devices"]].map(([ic, t, on]) => `<div class="tr-i ${on ? "on" : ""}">${I(ic, 14)}<span>${t}</span></div>`).join("")}`,
          main: `<div class="col" style="padding:24px 28px;gap:18px;overflow:hidden">
            <div class="k-card" style="display:flex;flex-direction:column;gap:10px"><b class="t14">Offer another account</b><p class="t12 mut" style="line-height:1.5">When the account in use gets close to its limit, Omnex asks whether to switch to your next account. It never switches by itself.</p><div class="row t13" style="gap:10px">Ask at ${select("80% used", { sm: true })}</div></div>
            <div class="k-card" style="display:flex;flex-direction:column;gap:12px"><div class="row"><b class="t14 grow">Rules</b><span class="t12 dim">Omnex asks before each switch</span></div>
              ${[["Claude", "Work", "in project", "RovePlay"], ["ChatGPT", "Personal", "from", "6:00 PM to 11:00 PM"], ["Claude", "Personal", "in project", "Omnex"]].map(([p, a, w, x]) => `<div class="row t13" style="gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:#151515">${I("swap", 14, "mut")}<span class="grow"><b>${p}</b>: use <b>${a}</b> ${w} <b>${x}</b></span>${btn("Remove", { xs: true, ghost: true })}</div>`).join("")}
              <div class="row" style="gap:8px">${select("Claude", { sm: true })}${select("Work", { sm: true })}${select("at these hours", { sm: true })}${input("9:00 AM", { style: "width:96px;height:28px" })}${input("5:00 PM", { style: "width:96px;height:28px" })}<span class="sp"></span>${btn("Add rule", { sm: true, pri: true, icon: "plus" })}</div></div>
            <div class="k-card" style="padding:16px 0 0;display:flex;flex-direction:column;gap:10px"><div class="row" style="padding:0 16px"><b class="t14 grow">Soft budgets (per month)</b><span class="t12 dim">Warns at 80% and 100%. Nothing is blocked.</span></div>${table([{ h: "For", w: "96px" }, { h: "Name" }, { h: "Spent", w: "132px", num: true }, { h: "Used", w: "138px" }, { h: "", w: "100px" }], [
              { c: ["An AI", "OpenAI", "$14.20 / $20.00", `<span class="row" style="gap:8px">${meter(71, null, "grow")}<span class="t12 mut">71%</span></span>`, btn("Remove", { xs: true, ghost: true })] },
              { c: ["A project", "RovePlay", "$9.40 / $15.00", `<span class="row" style="gap:8px">${meter(63, null, "grow")}<span class="t12 mut">63%</span></span>`, btn("Remove", { xs: true, ghost: true })] },
              { c: ["An account", "Claude · Work extras", "$0.00 / $25.00", `<span class="row" style="gap:8px">${meter(0, null, "grow")}<span class="t12 mut">0%</span></span>`, btn("Remove", { xs: true, ghost: true })] },
            ], { cls: "compact" })}</div>
            <div class="k-card" style="display:flex;flex-direction:column;gap:10px"><div class="row"><b class="t14 grow">Recent asks</b><span class="t12 dim">Last 7 days</span></div>${[["Today 9:12 AM", "Claude: switch Personal to Work?", "You kept Personal"], ["Thu 11:20 AM", "Claude: use Work for RovePlay?", "You switched"], ["Tue 4:05 PM", "ChatGPT: switch Personal to Work?", "Work not signed in"]].map(([a, b, c]) => `<div class="row t12" style="gap:12px"><span class="dim" style="width:100px">${a}</span><span class="grow">${b}</span><span class="mut">${c}</span></div>`).join("")}</div></div>`,
          preview: `<div class="l10-ph"><b class="grow">Preview</b><span class="t12 dim">What Omnex will ask</span></div><div style="padding:28px 18px;display:flex;flex-direction:column;gap:20px;flex:1;background:radial-gradient(circle at 50% 30%, #1a1726, #131313 70%)">${ask}<div class="col t12 mut" style="gap:8px;line-height:1.5"><span class="row" style="gap:8px">${I("bell", 13)}Also sent to your phone as a notice</span><span class="row" style="gap:8px">${I("auto", 13)}Queued tasks keep their account unless you switch</span><span class="row" style="gap:8px">${I("shield", 13)}Each account keeps its own private folder</span></div></div>`,
        };
      },
    },
  };
})();
