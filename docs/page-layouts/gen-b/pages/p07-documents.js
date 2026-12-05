// 07 Documents (src/pages/DocumentsPage.tsx + PdfReaderPage.tsx): Pages and Blocks with AI help as
// tracked changes, export to Word / PDF / Markdown / Web page, and the PDF reader with highlights.
(() => {
  const K = window.K;
  const { I, btn, chip, badge, seg, search, select, input, card, sec, kv, table, check, ib, stats, cal, bars, tabs } = K;

  const DOCS = [
    { t: "Spring launch plan", k: "Page", w: 412, up: "2 min ago", proj: "RovePlay", sug: 2, dev: "Desktop PC", ex: "We launch the phone app on March 18. The goal is 2,000 sign-ups in the first two weeks, mostly from the waitlist." },
    { t: "RovePlay pitch notes", k: "Blocks", w: 860, up: "1 h ago", proj: "RovePlay", sug: 0, dev: "MacBook", ex: "Problem, audience and three reasons people switch from paper maps to RovePlay." },
    { t: "Weekly update, Dec 1", k: "Page", w: 530, up: "Yesterday", proj: "Omnex", sug: 0, dev: "Desktop PC", ex: "Shipped 5.10.1 with skills and connectors per project. Next up: the weekly report email." },
    { t: "Release notes 5.10", k: "Blocks", w: 1240, up: "Dec 2", proj: "Omnex", sug: 1, dev: "Desktop PC", ex: "Coding cockpit: environments, worktrees and a review bar for every agent session." },
    { t: "Garden planner ideas", k: "Page", w: 290, up: "Nov 28", proj: "Personal", sug: 0, dev: "Phone", ex: "Raised beds on the south side; tomatoes go in after the last frost in April." },
    { t: "Budget review Q4", k: "Page", w: 675, up: "Nov 26", proj: "NestEgg Finance", sug: 0, dev: "MacBook", ex: "Spending is 6% under plan. Groceries and subscriptions are the two lines to watch." },
    { t: "Reading list", k: "Blocks", w: 180, up: "Nov 20", proj: "Personal", sug: 0, dev: "Phone", ex: "Deep Work, The Design of Everyday Things, Shape Up and two essays on writing." },
    { t: "Store listing copy", k: "Page", w: 350, up: "Nov 18", proj: "RovePlay", sug: 0, dev: "Desktop PC", ex: "Plan routes, save places offline and share trips with friends in one tap." },
  ];
  const MORE = [
    { t: "Onboarding email draft", k: "Page", w: 240, up: "Nov 15", proj: "RovePlay", sug: 0, dev: "MacBook" },
    { t: "Podcast outline", k: "Blocks", w: 520, up: "Nov 12", proj: "Personal", sug: 0, dev: "Desktop PC" },
    { t: "Lisbon itinerary", k: "Blocks", w: 410, up: "Nov 9", proj: "Personal", sug: 0, dev: "Phone" },
    { t: "Interview questions", k: "Page", w: 300, up: "Nov 4", proj: "Omnex", sug: 0, dev: "Desktop PC" },
  ];
  const PDFS = [
    { t: "Tauri security guide.pdf", pages: 24, hl: 6, up: "Today", page: 12 },
    { t: "Q4 market report.pdf", pages: 18, hl: 3, up: "Dec 3", page: 4 },
    { t: "Lease agreement.pdf", pages: 9, hl: 2, up: "Nov 30", page: 2 },
  ];
  const kindIco = (k) => (k === "Blocks" ? "blocks" : k === "PDF" ? "book" : "doc");
  const kindBadge = (k) => badge(k === "Blocks" ? "Blocks" : k === "PDF" ? "PDF" : "Page");
  const sugBadge = (n) => (n ? badge(`${n} suggestion${n > 1 ? "s" : ""}`, "warn") : `<span class="dim t12">None</span>`);

  const docBody = (o = {}) => `<div class="k-doc" style="${o.style ?? ""}">
    <h1 style="${o.h1 ?? ""}">Spring launch plan</h1>
    <p>We launch the phone app on <b>March 18</b>. The goal is 2,000 sign-ups in the first two weeks, mostly from the waitlist and the newsletter.</p>
    <h2>Timeline</h2>
    <ul><li>Feb 10: feature freeze and a beta for the waitlist</li><li>Mar 3: store listings and screenshots ready</li><li>Mar 18: launch day, newsletter and social posts</li></ul>
    <h2>Open questions</h2>
    <p>Do we <del class="k-del">need a paid ad budget for the first week?</del> <ins class="k-ins">set aside $500 for ads in launch week, or rely on the waitlist alone?</ins></p>
    <p>${o.sel ? `<span class="selx">Who writes the press note, and when does it go out?</span>` : "Who writes the press note, and when does it go out?"} <ins class="k-ins">Draft it with AI help by Feb 24, then send it on launch morning.</ins></p>
    ${o.more ? `<h2>Budget</h2><p>Store assets, a short launch video and the first month of the newsletter tool: about $900 in total.</p>` : ""}
    ${o.more2 ? `<h2>Launch-day checklist</h2><ul><li>Newsletter goes out at 8:00 AM</li><li>Store pages switch from “coming soon” to live</li><li>Answer every review and reply in the first 48 hours</li></ul>` : ""}
  </div>`;
  const fmtBar = () => `<div class="row" style="gap:2px"><span class="k-tbtn"><b>B</b></span><span class="k-tbtn"><i>I</i></span><span class="k-tbtn"><u>U</u></span><span class="k-tsep"></span><span class="k-tbtn">H1</span><span class="k-tbtn">H2</span><span class="k-tbtn">Text</span><span class="k-tsep"></span><span class="k-tbtn">${I("list", 14)}List</span><span class="k-tbtn">1. List</span><span class="k-tbtn">${I("quote", 14)}Quote</span></div>`;
  const aiActs = (o = {}) => ["Rewrite", "Expand", "Shorten", "Fix grammar", "Continue writing"].map((a, i) => btn(a, { sm: true, icon: i === 0 ? "sparkle" : null, cls: o.cls ?? "" })).join("");
  const MD = {
    "Spring launch plan": ["We launch the phone app on March 18. The goal is 2,000 sign-ups in the first two weeks, mostly from the waitlist and the newsletter.", "#Timeline", "-Feb 10: feature freeze and a beta for the waitlist", "-Mar 3: store listings and screenshots ready", "-Mar 18: launch day, newsletter and social posts", "#Open questions", "Do we set aside $500 for ads in launch week, or rely on the waitlist alone?", "#Budget", "Store assets, a launch video and the newsletter tool: about $900."],
    "RovePlay pitch notes": ["Problem: one trip takes paper maps and five different apps.", "#Audience", "-Weekend hikers who plan routes the night before", "-Families sharing one trip plan", "-Cyclists who need maps offline", "#Why they switch", "Routes, saved places and offline maps in one place, shared in one tap.", "#Ask", "A small pilot with two hiking clubs this spring."],
    "Weekly update, Dec 1": ["Shipped 5.10.1 with skills and connectors per project.", "#Done", "-Skills and connectors per project", "-Live check that fixes pull requests", "-Signed Mac updates", "#Next", "-Weekly report email", "-Notes widget on the phone", "#Risks", "Store review times before the holidays."],
    "Release notes 5.10": ["Coding cockpit: every agent session gets its own worktree.", "#Highlights", "-Environments with their sessions", "-Review bar: Merge, Keep as branch or Discard", "-Starts 40% faster", "#Fixes", "-Arrange menu drag", "-Sync watchdog restarts", "#Thanks", "To everyone who sent feedback from the beta."],
    "Garden planner ideas": ["Raised beds on the south side; tomatoes go in after the last frost in April.", "#Beds", "-Bed 1: tomatoes and basil", "-Bed 2: beans, peas and lettuce", "-Bed 3: herbs and strawberries", "#To buy", "Drip hose, two bags of compost and seed trays.", "#Schedule", "Start seeds indoors in early March."],
    "Budget review Q4": ["Spending is 6% under plan. Groceries and subscriptions are the two lines to watch.", "#By category", "-Housing: on plan", "-Groceries: 9% over", "-Subscriptions: $96 a month, 3 unused", "#Actions", "Cancel two streaming plans and cap eating out at $250.", "#Next review", "January 10, after the holiday bills."],
    "Reading list": ["Books and essays for the winter.", "#Books", "-Deep Work", "-The Design of Everyday Things", "-Shape Up", "#Essays", "-How to write clearly", "-Notes on taste", "#Done", "-The Pragmatic Programmer"],
    "Store listing copy": ["Plan routes, save places offline and share trips with friends in one tap.", "#Short description", "Your trips, planned and shared.", "#Features", "-Offline maps", "-Shared trip plans", "-Route timing for walks and rides", "#Keywords", "hiking, trip planner, offline maps"],
  };
  const mini = (d) => `<div class="k-mini k-fade" style="height:100%"><b>${d.t}</b>${(MD[d.t] ?? [d.ex ?? ""]).map((l) => (l[0] === "#" ? `<u>${l.slice(1)}</u>` : l[0] === "-" ? `<p>• ${l.slice(1)}</p>` : `<p>${l}</p>`)).join("")}</div>`;
  const SN = { "Spring launch plan": "Launch on March 18, 2,000 sign-ups", "RovePlay pitch notes": "Problem, audience, why people switch", "Weekly update, Dec 1": "Shipped 5.10.1; next: the report email", "Release notes 5.10": "Coding cockpit and the review bar", "Garden planner ideas": "Raised beds and a planting schedule", "Budget review Q4": "6% under plan; watch groceries", "Reading list": "Books and essays for the winter", "Store listing copy": "Plan routes, save places offline" };
  const pdfQuote = (c = "") => `<div class="k-quote ${c}">“Never expose a command to the web view that accepts a raw file path; scope it to the folders the user granted.”</div>`;

  window.PAGES["07"] = {
    title: "Documents",
    manifest: [
      ["+ Page (primary), + Blocks and Open a PDF… sit top right of the header; each section has its own link or Accept and Reject buttons on its rows.", "Opening Documents to see what changed, what waits for review and where to pick up writing."],
      ["+ Page sits above the filterable list; Use blocks, Export… and Delete are in the editor's top bar, with AI help and formatting right above the page.", "Writing every day while hopping between a handful of documents."],
      ["+ Page (primary) and Open a PDF… are top right; each tile carries its own action (Open, Accept all, Ask the AI, export formats).", "A quick morning glance: what to continue, what to review and what was highlighted."],
      ["+ Page (primary) is top right; the tab strip switches kinds, and search, project, date and sort sit in the toolbar above the grid.", "Browsing and finding documents by kind, project or date in a large library."],
      ["Formatting is in the top bar; AI help with the primary Ask button, tracked changes, export and Delete are in the right inspector.", "Editing one document with AI help always in reach."],
      ["Group-by and + Page (primary) are top right; each column has its own add button at the bottom and review cards carry Accept and Reject.", "Seeing documents by kind and clearing the review column."],
      ["Search and + Page (primary) are top right; filter chips sit above the bulk-actions bar (Export, Convert, Move, Delete) and the table.", "Tidying up many documents at once: export, convert, move or delete in bulk."],
      ["Back is top left; formatting, AI actions, the instruction box and the primary Ask button float at the bottom.", "Distraction-free writing with AI help one click away."],
      ["Kind filters and + Page (primary) are top right; each event has its own action, and the calendar and filters sit in the right rail.", "Reviewing what happened across documents and PDFs over the week."],
      ["The document tree is on the left, block tools appear on the focused block, and Export (primary) with Use page is in the top bar above the live export preview.", "Building structured Blocks documents and checking exactly how they will export."],
    ],
    L: {
      // 1. Command header
      1: () => ({
        title: "Documents",
        summary: "Write with AI help. Pages work like a word processor, Blocks work like Notion, and every AI change waits for you as a tracked suggestion.",
        actions: btn("Open a PDF…", { icon: "book", out: true }) + btn("Blocks", { icon: "plus" }) + btn("Page", { icon: "plus", pri: true }),
        stats: [["Documents", "17", "11 pages · 6 blocks"], ["Waiting for review", "3", "suggestions in 2 documents", "warn"], ["PDFs", "3", "11 highlights"], ["Words this week", "4,280", "+18% on last week", "ok"], ["Synced", "1 min ago", "Desktop PC, MacBook, Phone"]],
        body:
          sec("Continue where you left off", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${DOCS.slice(0, 4).map((d, i) => `<div class="k-card tight ${i === 0 ? "sel" : ""}" style="display:flex;flex-direction:column;gap:10px"><div class="k-paper" style="height:150px;padding:14px">${mini(d)}</div><div class="row"><b class="grow ell">${d.t}</b>${d.sug ? badge(String(d.sug), "warn") : ""}</div><div class="row t12 mut">${I(kindIco(d.k), 13)}<span>${d.k}</span><span class="dim">·</span><span class="grow ell">${d.proj}</span><span class="dim">${d.up}</span></div></div>`).join("")}</div>`, { n: "4 of 17", extra: `<span class="k-link">View all ${I("chevR", 13)}</span>` }) +
          `<div style="display:grid;grid-template-columns:1.35fr 1fr;gap:24px;flex:1;min-height:0">
            ${sec("Waiting for review", `<div class="k-card" style="padding:4px 16px 0;flex:1;display:flex;flex-direction:column"><div class="k-lines" style="flex:1;display:flex;flex-direction:column">${[
              ["Spring launch plan", "Rewrite · Claude Sonnet 5.5", "need a paid ad budget for the first week?", "set aside $500 for ads in launch week, or rely on the waitlist alone?"],
              ["Spring launch plan", "Continue writing · Claude Sonnet 5.5", "", "Draft it with AI help by Feb 24, then send it on launch morning."],
              ["Release notes 5.10", "Shorten · GPT-5.5", "Omnex now starts noticeably faster than before on both Windows and macOS.", "Starts 40% faster on Windows and macOS."],
            ].map(([t, a, o, n]) => `<div style="padding:16px 0;display:flex;flex-direction:column;justify-content:center;gap:8px;flex:1"><div class="row"><b>${t}</b><span class="mut t12 grow ell">${a}</span>${btn("Reject", { xs: true, ghost: true })}${btn("Accept", { xs: true, icon: "check" })}</div><div class="t13" style="line-height:1.55">${o ? `<del class="k-del">${o}</del> ` : ""}<ins class="k-ins">${n}</ins></div></div>`).join("")}</div><div class="row t12" style="border-top:1px solid var(--line);margin:0 -16px;padding:12px 16px"><span class="mut grow">${I("info", 13)} In a document, Ctrl+click a suggestion to accept it and Alt+click to reject it.</span>${btn("Reject all", { xs: true, ghost: true })}${btn("Accept all", { xs: true })}</div></div>`, { n: "3 suggestions", style: "display:flex;flex-direction:column;min-height:0" })}
            ${sec("PDF reader", `<div class="k-card" style="padding:4px 16px 0;flex:1;display:flex;flex-direction:column"><div class="k-lines">${PDFS.map((p) => `<div class="row" style="padding:14px 0;gap:12px">${ib("book")}<div class="grow" style="min-width:0"><b class="ell" style="display:block">${p.t}</b><span class="t12 mut">${p.pages} pages · stopped on page ${p.page}</span></div><span class="sw4">${["#fde68a", "#a7f3d0", "#bfdbfe", "#fbcfe8"].slice(0, Math.min(4, p.hl)).map((c) => `<i style="background:${c}"></i>`).join("")}</span><span class="t12 mut nowrap" style="width:84px;text-align:right">${p.hl} highlights</span></div>`).join("")}</div><div style="border-top:1px solid var(--line);padding:14px 0 0;flex:1;display:flex;flex-direction:column;gap:8px"><span class="k-cap">Latest highlight</span>${pdfQuote()}<div class="row t12 mut"><span class="grow">Your note: check our file commands</span></div></div><div class="row t12" style="border-top:1px solid var(--line);margin:0 -16px;padding:12px 16px"><span class="mut grow">Tauri security guide.pdf · page 12</span>${btn("Ask the AI", { xs: true, icon: "sparkle" })}</div></div>`, { n: "3 files", extra: `<span class="k-link">Open a PDF…</span>`, style: "display:flex;flex-direction:column;min-height:0" })}
          </div>`,
      }),

      // 2. List and detail
      2: () => ({
        listHead: `<div class="row"><span class="k-title">Documents</span><span class="dim t12">17</span><span class="sp"></span>${btn("Blocks", { sm: true, icon: "plus" })}${btn("Page", { sm: true, icon: "plus", pri: true })}</div>${search("Search documents")}<div class="row" style="gap:6px">${chip("All", { on: true, n: 17 })}${chip("Pages", { n: 11 })}${chip("Blocks", { n: 6 })}${chip("PDFs", { n: 3 })}</div>`,
        items: DOCS.slice(0, 7).map((d, i) => `<div class="l2-it ${i === 0 ? "on" : ""}">${ib(kindIco(d.k), i === 0 ? "acc" : "")}<div class="grow" style="min-width:0"><div class="row"><span class="t grow">${d.t}</span><span class="m">${d.up}</span></div><div class="s">${SN[d.t]}</div><div class="row" style="margin-top:6px;gap:6px">${kindBadge(d.k)}${d.sug ? badge(`${d.sug} to review`, "warn") : ""}<span class="m">${d.proj}</span></div></div></div>`).join("") +
          `<div class="l2-grp">PDFs</div>` + PDFS.slice(0, 2).map((p) => `<div class="l2-it">${ib("book")}<div class="grow" style="min-width:0"><div class="row"><span class="t grow">${p.t}</span><span class="m">${p.up}</span></div><div class="s">${p.pages} pages · ${p.hl} highlights</div></div></div>`).join(""),
        listFoot: `${I("refresh", 13)}Saved automatically and synced to your other devices`,
        detailHead: `<header class="k-bar" style="padding:0 32px"><b class="t15">Spring launch plan</b>${badge("Page")}<span class="mut t12">${I("check", 12)} Saved</span><span class="sp"></span>${btn("Use blocks", { sm: true, ghost: true, icon: "swap" })}${select("Export…", { sm: true, icon: "upload" })}${btn("Delete", { sm: true, ghost: true, icon: "trash" })}</header>`,
        detail: `<div class="k-card" style="display:flex;flex-direction:column;gap:12px">
            <div class="row" style="flex-wrap:wrap">${select("Claude Sonnet 5.5", { sm: true, pv: "claude" })}<span class="k-tsep"></span>${aiActs()}</div>
            <div class="row">${input("Or tell the AI what to do with the selection…", { ph: true, style: "flex:1" })}${btn("Ask", { sm: true })}</div>
            <div class="row t12"><span class="mut grow">Tracked changes: <del class="k-del">struck-through</del> = removed, <ins class="k-ins">highlighted</ins> = added. 2 waiting.</span>${btn("Reject all", { xs: true, ghost: true })}${btn("Accept all", { xs: true })}</div></div>
          ${fmtBar()}
          <div class="k-card" style="flex:1;padding:28px 40px;background:#151515">${docBody({ more: true, more2: true })}</div>`,
        detailStyle: "gap:16px;padding-top:20px",
      }),

      // 3. Bento grid
      3: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Documents</span><span class="k-sub">Good afternoon, Alex. 3 AI suggestions are waiting for you.</span></div>`,
        right: btn("Open a PDF…", { icon: "book", out: true }) + btn("Blocks", { icon: "plus" }) + btn("Page", { icon: "plus", pri: true }),
        cols: "repeat(4, 1fr)", rows: "1.3fr 1fr 1fr",
        tiles: [
          { c: "1 / 3", r: "1 / 3", title: "Continue writing", extra: `<span class="mut t12">Edited 2 min ago on Desktop PC</span>`, html: `<div class="k-paper" style="flex:1;padding:18px 32px 12px;background:#151515;gap:0">${docBody({ style: "font-size:13px;line-height:1.65", h1: "font-size:22px", more: true })}</div><div class="row" style="margin-top:14px"><span class="mut t12 grow">Page · 412 words · RovePlay</span>${btn("Open", { sm: true, icon: "fwd" })}</div>` },
          { c: "3 / 4", r: "1 / 2", title: "Waiting for review", html: `<div class="row" style="align-items:baseline;gap:8px"><span style="font-size:40px;font-weight:700;letter-spacing:-.03em">3</span><span class="mut">suggestions</span></div><div class="col" style="gap:9px;margin-top:6px">${[["Spring launch plan", "Rewrite"], ["Spring launch plan", "Continue writing"], ["Release notes 5.10", "Shorten"]].map(([t, a]) => `<div class="row t12"><span class="dot need"></span><span class="grow ell">${t}</span><span class="dim">${a}</span></div>`).join("")}</div><div class="t12" style="flex:1;margin:14px 0 12px;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:#151515;line-height:1.55"><del class="k-del">need a paid ad budget for the first week?</del> <ins class="k-ins">set aside $500 for ads in launch week?</ins></div><div class="row">${btn("Review", { sm: true, cls: "grow", style: "justify-content:center" })}${btn("Accept all", { sm: true, ghost: true })}</div>` },
          { c: "4 / 5", r: "1 / 2", title: "PDF reader", html: `<b class="ell">Tauri security guide.pdf</b><span class="t12 mut" style="margin:2px 0 12px">Page 12 of 24 · 6 highlights</span>${pdfQuote()}<div class="row t12 mut" style="margin-top:12px"><span class="sw4"><i style="background:#fde68a"></i><i style="background:#a7f3d0"></i><i style="background:#bfdbfe"></i><i style="background:#fbcfe8"></i></span><span class="grow">Note: check our file commands</span></div><span class="sp"></span><div class="row" style="margin-top:12px">${btn("Ask the AI", { sm: true, icon: "sparkle", cls: "grow", style: "justify-content:center" })}${btn("", { sm: true, icon: "book", ghost: true })}</div>` },
          { c: "3 / 5", r: "2 / 3", title: "Recent", extra: `<span class="k-link">View all</span>`, html: `<div style="display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(3,1fr);gap:4px 24px;flex:1">${DOCS.slice(1, 7).map((d) => `<div class="row" style="gap:12px">${ib(kindIco(d.k), "", 15)}<div class="grow" style="min-width:0"><div class="ell t13" style="font-weight:600">${d.t}</div><div class="t12 mut ell">${d.k} · ${d.proj}</div></div><span class="dim t11 nowrap">${d.up}</span></div>`).join("")}</div>` },
          { c: "1 / 2", r: "3 / 4", title: "Start something new", html: `<div class="col" style="gap:8px;flex:1">${[["doc", "Page", "Like a word processor"], ["blocks", "Blocks", "Like Notion, reorder freely"]].map(([ic, t, s]) => `<div class="row" style="padding:10px 12px;border:1px solid var(--line2);border-radius:10px;gap:12px;flex:1">${ib(ic, "acc")}<div class="grow"><b>${t}</b><div class="t12 mut">${s}</div></div>${I("plus", 15, "mut")}</div>`).join("")}</div>` },
          { c: "2 / 3", r: "3 / 4", title: "Export", html: `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;flex:1">${[["doc", "Word (.docx)"], ["book", "PDF"], ["code", "Markdown"], ["globe", "Web page"]].map(([ic, t]) => `<div class="col" style="justify-content:center;gap:6px;padding:10px 12px;border:1px solid var(--line2);border-radius:10px">${I(ic, 15, "mut")}<span class="t12" style="font-weight:600">${t}</span></div>`).join("")}</div><span class="t11 dim" style="margin-top:10px">Last: Weekly update, Dec 1 to Word at 9:30 AM</span>` },
          { c: "3 / 5", r: "3 / 4", title: "Words written this week", extra: `<span class="t12" style="color:var(--ok)">+18%</span>`, html: `<div class="row" style="align-items:flex-end;gap:24px;flex:1"><div class="col" style="gap:2px;padding-bottom:22px"><span style="font-size:32px;font-weight:700;letter-spacing:-.02em">4,280</span><span class="t12 mut">words across 6 documents</span><span class="t12 dim" style="margin-top:8px">Busiest day: Thursday</span></div><div class="grow" style="display:flex;justify-content:flex-end">${bars({ w: 430, h: 176, values: [420, 980, 610, 1240, 1030, 0, 0], labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], max: 1500, ticks: 3, pl: 36, fmt: (v) => (v ? (v / 1000).toFixed(1) + "k" : "0"), hl: 4 })}</div></div>` },
        ],
      }),

      // 4. Tabs and toolbar
      4: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Documents</span><span class="k-sub">17 documents and 3 PDFs, saved automatically and synced to your other devices.</span></div>`,
        right: btn("Blocks", { icon: "plus" }) + btn("Page", { icon: "plus", pri: true }),
        tabs: tabs([{ l: "All", n: 17 }, { l: "Pages", n: 11 }, { l: "Blocks", n: 6 }, { l: "PDF reader", n: 3 }, { l: "Waiting for review", n: 3 }], 0),
        toolbar: search("Search titles and text", { w: 320 }) + select("Any project", { icon: "projects" }) + select("Any time", { icon: "cal" }) + `<span class="sp"></span>` + select("Last edited", { pre: "Sort:" }) + seg([I("grid", 14), I("list", 14)], 0),
        cols: "repeat(4, 1fr)", gridStyle: "grid-template-rows:1fr 1fr",
        body: DOCS.map((d, i) => `<div class="k-card tight ${i === 0 ? "sel" : ""}" style="display:flex;flex-direction:column;gap:12px"><div class="k-paper" style="flex:1;padding:18px 20px;min-height:0">${mini(d).replace("k-mini ", "k-mini big ")}</div><div class="col" style="gap:6px"><div class="row"><b class="grow ell">${d.t}</b>${d.sug ? badge(`${d.sug}`, "warn", "sparkle") : ""}</div><div class="row t12 mut">${kindBadge(d.k)}<span class="grow ell">${d.proj} · ${d.w.toLocaleString()} words</span><span class="dim">${d.up}</span></div></div></div>`).join(""),
      }),

      // 5. Inspector
      5: () => ({
        bar: `<span class="k-crumb">Documents<span class="sl">/</span>RovePlay<span class="sl">/</span><b>Spring launch plan</b></span>${badge("Page")}<span class="sp"></span>${fmtBar()}`,
        mainStyle: "background:#0f0f0f;align-items:center;padding:32px 0",
        main: `<div class="k-card" style="width:740px;flex:1;padding:44px 56px;background:#151515">${docBody({ sel: true, more: true, more2: true })}</div>`,
        insp: `<div class="l5-ih"><div class="row"><b class="t14 grow">Document</b><span class="mut t12">${I("check", 12)} Saved</span></div></div>
          <div class="l5-is">${kv([["Kind", `Page · <span class="k-link">Use blocks</span>`], ["Words", "412"], ["Project", "RovePlay"], ["Edited", "2 min ago on Desktop PC"]])}</div>
          <div class="l5-is"><span class="k-cap">AI help</span>${select("Claude Sonnet 5.5", { full: true, pv: "claude" })}<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${["Rewrite", "Expand", "Shorten", "Fix grammar"].map((a) => btn(a, { sm: true, style: "justify-content:center" })).join("")}</div>${btn("Continue writing", { sm: true, style: "justify-content:center", icon: "sparkle" })}<div class="row">${input("Make it friendlier", { style: "flex:1" })}${btn("Ask", { sm: true, pri: true })}</div><span class="t11 dim">Applies to the selected sentence on the page.</span></div>
          <div class="l5-is"><div class="row"><span class="k-cap grow">Tracked changes</span>${badge("2 waiting", "warn")}</div><div class="row">${btn("Accept all", { sm: true, cls: "grow", style: "justify-content:center" })}${btn("Reject all", { sm: true, ghost: true, cls: "grow", style: "justify-content:center" })}</div><span class="t11 dim">Ctrl+click a suggestion to accept it, Alt+click to reject it.</span></div>
          <div class="l5-is"><span class="k-cap">Export</span><div class="row">${select("Word (.docx)", { full: true, sm: true })}${btn("Export", { sm: true, icon: "upload" })}</div></div>
          <div class="l5-is"><span class="k-cap">Synced to</span>${[["monitor", "Desktop PC", "This device"], ["laptop", "MacBook", "5 min ago"], ["phone", "Phone", "12 min ago"]].map(([ic, t, s]) => `<div class="row t12">${I(ic, 14, "mut")}<span class="grow">${t}</span><span class="dim">${s}</span></div>`).join("")}</div>
          <div class="l5-if">${btn("Delete document", { sm: true, ghost: true, icon: "trash", style: "color:#f08a8a" })}</div>`,
      }),

      // 6. Columns
      6: () => {
        const dc = (d) => `<div class="l6-k"><div class="row"><span class="t grow ell">${d.t}</span>${I("more", 15, "dim")}</div><div class="s" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${d.t === "Spring launch plan" ? "Launch on March 18, aiming for 2,000 sign-ups in two weeks." : d.ex}</div><div class="f"><span class="grow ell">${d.proj}</span><span>${d.w.toLocaleString()} words · ${d.up}</span></div></div>`;
        const pages = DOCS.filter((d) => d.k === "Page"), blocks = DOCS.filter((d) => d.k === "Blocks");
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Documents</span><span class="k-sub">Grouped by kind. Suggestions waiting for you get their own column.</span></div>`,
          right: `<span class="mut t12">Group by</span>` + seg(["Kind", "Project"], 0) + btn("Page", { icon: "plus", pri: true }),
          cols: [
            { title: "Pages", n: 11, lead: I("doc", 14, "mut"), cards: [...pages, { t: "Onboarding email draft", ex: "A welcome note, three tips for the first week and the starter routes.", proj: "RovePlay", w: 240, up: "Nov 15" }].map(dc).join(""), add: "New page" },
            { title: "Blocks", n: 6, lead: I("blocks", 14, "mut"), cards: [...blocks, { t: "Podcast outline", ex: "Intro, two guest questions and a short listener segment at the end.", proj: "Personal", w: 520, up: "Nov 12" }, { t: "Lisbon itinerary", ex: "Four days: Alfama, Belém, a day trip to Sintra and the riverside.", proj: "Personal", w: 410, up: "Nov 9" }].map(dc).join(""), add: "New blocks" },
            { title: "Waiting for review", n: 3, lead: `<span class="dot need"></span>`, cards: [
              ["Spring launch plan", "Rewrite · Claude Sonnet 5.5", "need a paid ad budget for the first week?", "set aside $500 for ads in launch week?"],
              ["Spring launch plan", "Continue writing", "", "Draft it with AI help by Feb 24."],
              ["Release notes 5.10", "Shorten · GPT-5.5", "Omnex now starts noticeably faster than before.", "Starts 40% faster."],
            ].map(([t, a, o, n]) => `<div class="l6-k"><span class="t">${t}</span><span class="f">${I("sparkle", 12)}${a}</span><div class="t12" style="line-height:1.5">${o ? `<del class="k-del">${o}</del> ` : ""}<ins class="k-ins">${n}</ins></div><div class="row">${btn("Accept", { xs: true, icon: "check" })}${btn("Reject", { xs: true, ghost: true })}</div></div>`).join("") + `<div class="t12 dim" style="padding:6px 4px;line-height:1.5">Suggestions stay in the document until you accept or reject them. Exports keep the original text.</div>`, add: "Accept all 3" },
            { title: "PDF reader", n: 3, lead: I("book", 14, "mut"), cards: PDFS.map((p, i) => `<div class="l6-k"><div class="row"><span class="t grow ell">${p.t}</span></div><div class="f">${p.pages} pages · page ${p.page} · ${p.up}</div>${i === 0 ? pdfQuote() : ""}<div class="row t12 mut"><span class="sw4">${["#fde68a", "#a7f3d0", "#bfdbfe"].slice(0, Math.min(3, p.hl)).map((c) => `<i style="background:${c}"></i>`).join("")}</span><span class="grow">${p.hl} highlights</span><span class="k-link">Open</span></div></div>`).join(""), add: "Open a PDF…" },
          ],
        };
      },

      // 7. Table first
      7: () => {
        const rows = [...DOCS, ...MORE].map((d, i) => ({ sel: [0, 2, 3].includes(i), c: [check([0, 2, 3].includes(i)), `<span class="row" style="gap:10px">${I(kindIco(d.k), 15, "mut")}<b class="ell">${d.t}</b></span>`, kindBadge(d.k), d.w.toLocaleString(), sugBadge(d.sug), d.proj, d.up, `<span class="row t12 mut" style="gap:6px">${I(d.dev === "Phone" ? "phone" : d.dev === "MacBook" ? "laptop" : "monitor", 13)}${d.dev}</span>`] }));
        PDFS.forEach((p) => rows.push({ c: [check(false), `<span class="row" style="gap:10px">${I("book", 15, "mut")}<b class="ell">${p.t}</b></span>`, kindBadge("PDF"), `${p.pages} pp`, `<span class="t12 mut">${p.hl} highlights</span>`, "Reading", p.up, `<span class="t12 dim">This PC</span>`] }));
        return {
          head: `<span class="k-h2">Documents</span>${badge("20", "solid")}`,
          right: search("Search documents", { w: 280 }) + btn("Page", { icon: "plus", pri: true }),
          chips: chip("All kinds", { caret: true }) + chip("Edited since Nov 1", { on: true, x: true }) + chip("Any project", { caret: true }) + chip("Has suggestions", { caret: true }) + chip("Filter", { icon: "plus" }) + `<span class="sp"></span><span class="t12 mut">20 shown</span>`,
          bulk: `${check(true)}<b>3 selected</b>${btn("Export…", { sm: true, icon: "upload" })}${btn("Convert to blocks", { sm: true, icon: "swap" })}${btn("Move to project", { sm: true, icon: "projects" })}${btn("Delete", { sm: true, danger: true, icon: "trash" })}<span class="sp"></span>${btn("Clear selection", { sm: true, ghost: true })}`,
          table: table([{ h: check(false, true), w: "44px" }, { h: "Title" }, { h: "Kind", w: "92px" }, { h: "Words", w: "84px", num: true }, { h: "AI suggestions", w: "140px" }, { h: "Project", w: "150px" }, { h: "Edited", w: "112px" }, { h: "Last device", w: "128px" }], rows.slice(0, 15), { cls: "roomy" }),
          foot: `<span class="grow">Showing 1–15 of 20</span>${btn("", { sm: true, icon: "chevL", ghost: true })}<span>Page 1 of 2</span>${btn("", { sm: true, icon: "chevR", ghost: true })}`,
        };
      },

      // 8. Focus
      8: () => ({
        top: `${btn("", { icon: "back", ghost: true })}<span class="k-crumb">Documents<span class="sl">/</span><b>Spring launch plan</b></span><span class="sp"></span><span class="mut t12">${I("check", 12)} Saved · synced to 3 devices</span>${btn("", { icon: "more", ghost: true })}`,
        style: "width:700px;padding-top:36px",
        body: docBody({ sel: true, more: true, more2: true, style: "font-size:16px;line-height:1.75", h1: "font-size:34px;margin-bottom:18px" }) + `<p class="t12 dim" style="margin-top:-4px">412 words · Page · 2 suggestions waiting</p>`,
        fab: `<span class="tb"><b>B</b></span><span class="tb"><i>I</i></span><span class="tb">H1</span><span class="tb">H2</span><span class="tb">${I("list", 15)}</span><span class="tb">${I("quote", 15)}</span><span class="sep"></span><span class="tb">${I("sparkle", 14)}Rewrite</span><span class="tb">Expand</span><span class="tb">Shorten</span><span class="tb">Fix grammar</span><span class="sep"></span>${input("Tell the AI what to do with the selection…", { ph: true, style: "width:280px;height:32px" })}${btn("Ask", { pri: true, icon: "send" })}`,
      }),

      // 9. Timeline
      9: () => {
        const ev = (tm, dotc, ico, t, s, extra = "") => `<div class="k-ev"><span class="tm">${tm}</span><span class="ln"><i class="${dotc}"></i></span><div class="bd"><div class="bx">${ib(ico, "sm", 14)}<div class="grow" style="min-width:0"><div class="t">${t}</div><div class="s">${s}</div>${extra}</div></div></div></div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Documents</span><span class="k-sub">Everything that happened across your documents and PDFs.</span></div>`,
          right: seg(["All", "Edits", "AI", "Exports", "Highlights"], 0) + btn("Page", { icon: "plus", pri: true }),
          feed: `<div class="k-day">Today<span class="n">Fri, Dec 5</span></div>
            ${ev("10:42 AM", "warn", "sparkle", "AI suggestion in Spring launch plan", "Rewrite with Claude Sonnet 5.5 · waiting for you", `<div class="t13" style="margin-top:8px;line-height:1.55"><del class="k-del">need a paid ad budget for the first week?</del> <ins class="k-ins">set aside $500 for ads in launch week, or rely on the waitlist alone?</ins></div><div class="row" style="margin-top:10px">${btn("Accept", { xs: true, icon: "check" })}${btn("Reject", { xs: true, ghost: true })}</div>`)}
            ${ev("10:15 AM", "acc", "hl", "Highlighted page 12 of Tauri security guide.pdf", "Yellow highlight with a note: check our file commands", `<div style="margin-top:8px">${pdfQuote()}</div>`)}
            ${ev("9:30 AM", "", "upload", "Exported Weekly update, Dec 1 to Word", `<span class="mono">C:\\Users\\Alex\\Documents\\Weekly update, Dec 1.docx</span>`)}
            <div class="k-day" style="margin-top:12px">Yesterday<span class="n">Thu, Dec 4</span></div>
            ${ev("6:12 PM", "", "phone", "Synced from Phone: 3 edits in Reading list", "Blocks · added two essays on writing")}
            ${ev("2:40 PM", "ok", "blocks", "Created RovePlay pitch notes", "Blocks · RovePlay project")}
            ${ev("11:05 AM", "ok", "checkc", "Accepted 4 suggestions in Release notes 5.10", "Fix grammar and Shorten · GPT-5.5")}
            <div class="k-day" style="margin-top:12px">Wednesday<span class="n">Dec 3</span></div>
            ${ev("4:20 PM", "acc", "hl", "Highlighted 3 passages in Q4 market report.pdf", "Pages 2 to 4 · green and blue highlights")}
            ${ev("9:02 AM", "", "swap", "Converted Reading list from a page to blocks", "Use blocks · 18 blocks created")}`,
          rail: cal({ ev: { 1: true, 2: true, 3: "a", 4: true, 5: "w" } }) +
            `<div class="col" style="gap:10px"><span class="k-cap">Show</span>${[["Edits", 12, true], ["AI suggestions", 7, true], ["Exports", 3, true], ["PDF highlights", 11, true], ["From other devices", 5, false]].map(([t, n, on]) => `<div class="row t13">${check(on)}<span class="grow">${t}</span><span class="dim t12">${n}</span></div>`).join("")}</div>` +
            `<div class="col" style="gap:10px"><span class="k-cap">Documents</span>${select("All documents", { full: true })}${select("All projects", { full: true })}</div>` +
            `<div class="k-card" style="margin-top:auto;display:flex;flex-direction:column;gap:10px"><span class="k-cap">This week</span>${[["Edits", "38"], ["AI suggestions", "7 · 4 accepted"], ["Exports", "3"], ["New highlights", "11"]].map(([a, b]) => `<div class="row t12"><span class="mut grow">${a}</span><b>${b}</b></div>`).join("")}</div>`,
        };
      },

      // 10. Workspace
      10: () => {
        const blk = (type, html, o = {}) => `<div class="row" style="align-items:flex-start;gap:8px;padding:6px 8px;border-radius:8px;${o.on ? "background:#171717;box-shadow:inset 0 0 0 1px var(--line2)" : ""}"><span style="width:88px;flex:none;padding-top:${o.pt ?? 3}px">${o.on ? `<span class="k-select sm" style="height:24px;font-size:11px;padding:0 6px">${type}${I("chevD", 11)}</span>` : `<span class="t11 dim" style="padding-left:6px">${type}</span>`}</span><div class="grow" style="min-width:0">${html}</div>${o.on ? `<span class="row" style="gap:0">${["up", "down", "plus", "x"].map((ic) => `<span class="k-tbtn" style="min-width:24px;height:24px;padding:0">${I(ic, 13)}</span>`).join("")}</span>` : ""}</div>`;
        return {
          top: `<span class="k-crumb">${I("docs", 14)}Documents<span class="sl">/</span>Omnex<span class="sl">/</span><b>Release notes 5.10</b></span>${badge("Blocks")}<span class="mut t12">${I("check", 12)} Saved</span><span class="sp"></span>${btn("Use page", { sm: true, ghost: true, icon: "swap" })}${select("Claude Sonnet 5.5", { sm: true, pv: "claude" })}${btn("Export", { sm: true, pri: true, icon: "upload" })}`,
          tree: `<div style="padding:0 2px 8px">${search("Filter", { style: "height:30px" })}</div>
            <div class="tr-g">${I("chevD", 11)}Pages<span class="sp"></span>11</div>${["Spring launch plan", "Weekly update, Dec 1", "Garden planner ideas", "Budget review Q4", "Store listing copy"].map((t) => `<div class="tr-i">${I("doc", 14)}<span>${t}</span></div>`).join("")}
            <div class="tr-g">${I("chevD", 11)}Blocks<span class="sp"></span>6</div>${["Release notes 5.10", "RovePlay pitch notes", "Reading list", "Podcast outline"].map((t, i) => `<div class="tr-i ${i === 0 ? "on" : ""}">${I("blocks", 14)}<span>${t}</span>${i === 0 ? `<span class="n">1</span>` : ""}</div>`).join("")}
            <div class="tr-g">${I("chevD", 11)}PDFs<span class="sp"></span>3</div>${PDFS.map((p) => `<div class="tr-i">${I("book", 14)}<span>${p.t}</span></div>`).join("")}
            <span class="sp"></span><div class="row" style="padding:8px 4px 0;border-top:1px solid var(--line)">${btn("Page", { sm: true, icon: "plus", cls: "grow", style: "justify-content:center" })}${btn("Blocks", { sm: true, icon: "plus", cls: "grow", style: "justify-content:center" })}</div>`,
          main: `<div class="row" style="height:44px;padding:0 24px;border-bottom:1px solid var(--line);gap:6px;flex:none">${["Rewrite", "Expand", "Shorten", "Fix grammar", "Continue writing"].map((a, i) => `<span class="k-tbtn">${i === 0 ? I("sparkle", 13) : ""}${a}</span>`).join("")}<span class="sp"></span><span class="t12 mut">1 suggestion · </span><span class="k-link">Accept all</span></div>
            <div class="col" style="padding:24px 28px;gap:2px;overflow:hidden">
            ${blk("Heading 1", `<div style="font-size:24px;font-weight:700;letter-spacing:-.02em">Release notes 5.10</div>`, { pt: 8 })}
            ${blk("Text", `<p style="line-height:1.6">Omnex 5.10 turns Code into a cockpit: every agent session gets its own worktree, and you review its changes before they land.</p>`)}
            ${blk("Heading 2", `<div style="font-size:16px;font-weight:700">Highlights</div>`, { pt: 4 })}
            ${blk("Bullet", `<p>• Environments: the folders agents work in, with their sessions underneath</p>`)}
            ${blk("Bullet", `<p>• Review bar: Merge, Keep as branch or Discard when a session is done</p>`)}
            ${blk("Bullet", `<div><p>• <del class="k-del">Omnex now starts noticeably faster than before on both Windows and macOS.</del> <ins class="k-ins">Starts 40% faster on Windows and macOS.</ins></p><div class="row" style="margin-top:8px">${btn("Accept", { xs: true, pri: false, icon: "check" })}${btn("Reject", { xs: true, ghost: true })}<span class="t11 dim">Shorten · GPT-5.5</span></div></div>`, { on: true })}
            ${blk("To-do", `<p class="row">${check(true)}<span class="mut" style="text-decoration:line-through">Screenshots for the store listing</span></p>`)}
            ${blk("To-do", `<p class="row">${check(false)}<span>Record the 60-second tour</span></p>`)}
            ${blk("Quote", `<p style="border-left:3px solid var(--line2);padding-left:12px;color:#cfcfcf">Every session gets its own worktree, so nothing lands without your review.</p>`)}
            ${blk("Code", `<div class="mono" style="background:#161616;border:1px solid var(--line);border-radius:8px;padding:10px 12px;color:#d6d6d6">git worktree add .omnex/worktrees/fix-login -b omnex/fix-login</div>`)}
            ${blk("Heading 2", `<div style="font-size:16px;font-weight:700">Fixes</div>`, { pt: 4 })}
            ${blk("Bullet", `<p>• Dragging pages in Arrange menu works again</p>`)}
            ${blk("Bullet", `<p>• The sync watchdog restarts a stuck connection by itself</p>`)}
            ${blk("Heading 2", `<div style="font-size:16px;font-weight:700">Known issues</div>`, { pt: 4 })}
            ${blk("Bullet", `<p>• Very large repositories can take a minute to list their files</p>`)}
            ${blk("Text", `<p style="line-height:1.6;color:#cfcfcf">Thanks to everyone who sent feedback from the beta.</p>`)}
            <div class="row t12 dim" style="padding:10px 8px 0 104px">${I("plus", 13)}Click to add a block, or press Enter at the end of one</div></div>`,
          preview: `<div class="l10-ph"><b class="grow">Export preview</b>${seg(["Word", "PDF", "Markdown"], 0, { sm: true })}</div>
            <div style="padding:16px;flex:1;display:flex;flex-direction:column;gap:12px;min-height:0">
            <div style="height:448px;flex:none;background:#f3f2ee;border-radius:6px;padding:28px 26px;color:#222;font-size:9.5px;line-height:1.6;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,.4)">
              <div style="font-size:17px;font-weight:700;margin-bottom:8px;color:#111">Release notes 5.10</div>
              <p style="margin-bottom:8px">Omnex 5.10 turns Code into a cockpit: every agent session gets its own worktree, and you review its changes before they land.</p>
              <div style="font-size:12px;font-weight:700;margin:10px 0 4px;color:#111">Highlights</div>
              <p>• Environments: the folders agents work in, with their sessions underneath</p><p>• Review bar: Merge, Keep as branch or Discard when a session is done</p><p>• Omnex now starts noticeably faster than before on both Windows and macOS.</p>
              <p style="margin-top:6px">☑ Screenshots for the store listing</p><p>☐ Record the 60-second tour</p>
              <p style="margin:8px 0;border-left:2px solid #bbb;padding-left:8px;color:#555">Every session gets its own worktree, so nothing lands without your review.</p>
              <div style="font-family:Consolas,monospace;background:#e6e4de;padding:6px 8px;border-radius:3px;font-size:8.5px">git worktree add .omnex/worktrees/fix-login -b omnex/fix-login</div>
              <div style="font-size:12px;font-weight:700;margin:10px 0 4px;color:#111">Fixes</div><p>• Dragging pages in Arrange menu works again</p><p>• The sync watchdog restarts a stuck connection by itself</p>
            </div>
            <div class="k-card tight">${kv([["File name", "Release notes 5.10.docx"], ["Page size", "Letter"], ["Suggestions", "Original text"], ["Saves to", "Documents folder"]])}</div>
            <div class="row t12 mut">${I("info", 13)}<span class="grow">Pending suggestions export as the original text.</span></div>
            <div class="col" style="gap:8px;margin-top:4px"><span class="k-cap">Recent exports</span>${[["doc", "Weekly update, Dec 1.docx", "Today"], ["book", "Budget review Q4.pdf", "Nov 26"], ["code", "Release notes 5.9.md", "Nov 20"]].map(([ic, t, d]) => `<div class="row t12">${I(ic, 14, "mut")}<span class="grow ell">${t}</span><span class="dim">${d}</span></div>`).join("")}</div></div>`,
        };
      },
    },
  };
})();
