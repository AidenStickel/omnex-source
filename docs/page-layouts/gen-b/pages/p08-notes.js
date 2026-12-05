// 08 Notes (src/pages/NotesPage.tsx): notes, checklists, pins and attached files that sync live to every
// signed-in device (the phone has the same page). Search, + Checklist, + Note, Chat about this note.
(() => {
  const K = window.K;
  const { I, btn, chip, badge, seg, search, select, input, kv, table, check, ib, cal, meter, toggle, thumb, tabs } = K;

  const N = [
    { t: "Groceries", items: [["Oat milk", 1], ["Eggs", 1], ["Spinach", 1], ["Sourdough bread", 0], ["Lemons", 0], ["Coffee beans", 0], ["Parmesan", 0]], up: "12 min ago", dev: "Phone", pin: true, files: [] },
    { t: "App ideas", body: "A habit tracker that only nudges you after you skip twice. Streaks reset gently instead of going back to zero.", up: "1 h ago", dev: "Desktop PC", pin: true, files: [] },
    { t: "Call with the landlord", body: "Ask about the heater, the lease renewal date and the second parking spot.", up: "3 h ago", dev: "Phone", pin: true, files: [["lease-2026.pdf", "doc"]] },
    { t: "Trip to Lisbon", body: "Four days in April. Book the Sintra train early and keep one afternoon free for the river.", items: [["Book flights", 1], ["Hotel in Alfama", 1], ["Sintra train tickets", 1], ["Pastéis de Belém", 1], ["Tram 28, early morning", 1], ["Museum day pass", 0], ["Fado night", 0], ["Travel adapter", 0], ["Download offline maps", 0]], up: "Yesterday", dev: "MacBook", files: [["lisbon-tickets.pdf", "doc"], ["sintra-hills.jpg", 1]] },
    { t: "Gift ideas", body: "Herb garden kit, a climbing chalk bag, a good chef's knife and concert tickets.", up: "Yesterday", dev: "Phone", files: [] },
    { t: "Book notes: Deep Work", body: "Schedule shallow work in blocks. End each day with a short shutdown routine.", up: "Dec 2", dev: "MacBook", files: [] },
    { t: "Workout plan", items: [["Mon: run 5 km", 1], ["Wed: strength", 1], ["Fri: yoga", 0], ["Sun: long walk", 0]], up: "Dec 1", dev: "Phone", files: [] },
    { t: "RovePlay feedback", body: "Testers want a dark map style and offline routes. Two asked to share trips with family.", up: "Nov 30", dev: "Desktop PC", files: [["tester-notes.txt", "doc"]] },
    { t: "Recipe: lemon pasta", body: "Zest of two lemons, 60 g parmesan, a splash of pasta water and black pepper.", up: "Nov 28", dev: "Phone", files: [["lemon-pasta.jpg", 3]] },
    { t: "Home office setup", items: [["Monitor arm", 1], ["Desk lamp", 1], ["Cable tray", 1], ["Chair mat", 1]], up: "Nov 25", dev: "MacBook", files: [] },
    { t: "Podcast topics", body: "Local-first apps, turning off notifications for a month, building in public.", up: "Nov 22", dev: "Desktop PC", files: [] },
    { t: "Packing list", items: [["Passport", 1], ["Chargers", 1], ["Rain jacket", 1], ["Walking shoes", 1]], up: "Nov 20", dev: "Phone", files: [] },
  ];
  const EXTRA = [
    { t: "Birthday party plan", items: [["Book the room", 1], ["Invitations", 1], ["Cake", 1], ["Playlist", 0], ["Decorations", 0], ["Games", 0]], up: "Nov 18", dev: "Desktop PC", files: [] },
    { t: "Car service", body: "Winter tires on Dec 12 at 9:00. Ask them to check the wipers.", up: "Nov 16", dev: "Phone", files: [] },
    { t: "Quotes I like", body: "“Make it work, make it right, make it fast.”", up: "Nov 12", dev: "MacBook", files: [] },
  ];
  const MORE = { "App ideas": "A shared shopping list with a store mode, and a weekly photo journal that stitches seven pictures into one page.", "Call with the landlord": "Mention the drip under the kitchen sink. Ask whether the renewal can be 18 months.", "Gift ideas": "About $60 each. Order by Dec 12 so everything arrives before the holidays.", "Book notes: Deep Work": "Treat attention like a muscle. Protect the first two hours of the day.", "RovePlay feedback": "Most testers plan the night before. Slow map loading is the top complaint.", "Recipe: lemon pasta": "Toss off the heat so the cheese stays creamy. Serves two in 15 minutes.", "Podcast topics": "Guests: an indie app maker and a designer who left social media. Aim for 30 minutes." };
  const LIS = N[3];
  const SN = { "App ideas": "Habit tracker, shared lists, photo journal", "Call with the landlord": "Heater, lease renewal and parking", "Gift ideas": "Herb kit, chalk bag, chef's knife", "Book notes: Deep Work": "Shallow work in blocks, shutdown", "RovePlay feedback": "Dark map style and offline routes", "Recipe: lemon pasta": "Lemons, parmesan, pasta water" };
  const done = (n) => (n.items ? n.items.filter((x) => x[1]).length : 0);
  const devIco = (d) => (d === "Phone" ? "phone" : d === "MacBook" ? "laptop" : "monitor");
  const pinI = I("pin", 14, "mut");
  const meta = (n) => `${n.up} · ${n.dev}${n.files.length ? ` · ${n.files.length} file${n.files.length > 1 ? "s" : ""}` : ""}`;
  const checks = (n, max = 4, o = {}) => `<div class="col" style="gap:${o.gap ?? 6}px">${n.items.slice(0, max).map(([t, d]) => `<div class="row t${o.fs ?? 12}" style="gap:8px">${check(!!d)}<span class="${d ? "mut" : ""}" style="${d ? "text-decoration:line-through" : ""}">${t}</span></div>`).join("")}${n.items.length > max ? `<span class="t11 dim" style="padding-left:23px">+${n.items.length - max} more</span>` : ""}</div>`;
  const card = (n, o = {}) => `<div class="k-card ${o.sel ? "sel" : ""}" style="display:flex;flex-direction:column;gap:10px;${o.style ?? ""}"><div class="row"><b class="grow ell t14">${n.t}</b>${n.pin ? pinI : ""}</div>${n.body && !o.noBody ? `<p class="t13" style="color:#cfcfcf;line-height:1.55">${n.body}${o.long && MORE[n.t] ? " " + MORE[n.t] : ""}</p>` : ""}${n.items ? `${checks(n, n.body && !o.noBody ? Math.min(2, o.max ?? 4) : o.max ?? 4)}${o.prog !== false ? `<div class="row t11 mut" style="gap:8px">${meter((done(n) / n.items.length) * 100, "acc", "grow")}<span>${done(n)}/${n.items.length} done</span></div>` : ""}` : ""}${n.files.length && o.files !== false ? `<div class="row" style="gap:6px;flex-wrap:wrap">${n.files.map(([f, k]) => `<span class="k-badge">${I(typeof k === "number" ? "image" : "clip", 12)}${f}</span>`).join("")}</div>` : ""}<span class="sp"></span><span class="t11 dim row" style="gap:6px">${I(devIco(n.dev), 12)}${meta(n)}</span></div>`;
  const fileTile = ([f, k], h = 64) => typeof k === "number" ? `<div class="row" style="gap:10px;padding:6px;border:1px solid var(--line);border-radius:10px;background:#151515">${thumb(k, h, h)}<div class="col" style="min-width:0"><span class="t12 ell" style="font-weight:600">${f}</span><span class="t11 dim">Image · 1.8 MB</span></div></div>` : `<div class="row" style="gap:10px;padding:6px;border:1px solid var(--line);border-radius:10px;background:#151515"><span class="k-ib" style="width:${h}px;height:${h}px">${I("doc", 20)}</span><div class="col" style="min-width:0"><span class="t12 ell" style="font-weight:600">${f}</span><span class="t11 dim">${f.endsWith(".pdf") ? "PDF · 420 KB" : "Text · 3 KB"}</span></div></div>`;
  const editor = (o = {}) => `<div class="col" style="gap:${o.gap ?? 16}px">
      <div style="font-size:${o.h ?? 24}px;font-weight:700;letter-spacing:-.02em">${LIS.t}</div>
      <p style="font-size:${o.fs ?? 14}px;line-height:1.65;color:#dcdcdc">${LIS.body}</p>${o.long ? `<p style="font-size:${o.fs ?? 14}px;line-height:1.65;color:#dcdcdc">Day 1: Alfama, the castle and a fado night. Day 2: Belém and the river walk. Day 3: the train to Sintra. Day 4: LX Factory, then the evening flight home.</p>` : ""}
      <div class="col" style="gap:${o.cg ?? 10}px">${LIS.items.map(([t, d], i) => `<div class="row" style="gap:10px;font-size:${o.fs ?? 14}px;${i === 5 && o.focusItem ? "background:#171717;margin:0 -8px;padding:4px 8px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--line2)" : ""}">${check(!!d)}<span class="grow ${d ? "mut" : ""}" style="${d ? "text-decoration:line-through" : ""}">${t}</span>${i === 5 && o.focusItem ? I("x", 13, "dim") : ""}</div>`).join("")}<span class="k-link" style="margin-top:2px">${I("plus", 13)}Add a list item</span></div>
      ${o.files !== false ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${LIS.files.map((f) => fileTile(f, o.fh ?? 48)).join("")}</div>` : ""}
    </div>`;
  const syncHint = `<span class="t12 mut row" style="gap:6px">${I("refresh", 13)}Syncs to every device, including the phone</span>`;

  window.PAGES["08"] = {
    title: "Notes",
    manifest: [
      ["Search, + Checklist and the primary + Note sit top right of the header; pinned and recent notes sit in stacked sections below.", "Opening Notes to see what's pinned and what changed on your other devices."],
      ["+ Checklist and the primary + Note sit above the searchable list; Attach files, Chat about this note and Delete sit under the open note.", "Jotting and editing notes one after another."],
      ["+ Checklist and the primary + Note are top right; the quick-note tile has its own Add button and each tile carries its own action.", "A glance at pinned notes, open checklists, files and which devices are in sync."],
      ["+ Checklist and the primary + Note are top right; the tab strip picks pinned, checklists or notes with files, and search, device and sort sit in the toolbar.", "Browsing a large collection of notes like a board of cards."],
      ["Close and the saved status are in the top bar; Pin, progress, files and the primary Chat about this note sit in the right inspector, Delete at its foot.", "Working on one long note or checklist with its details beside it."],
      ["The primary + Note is top right; each column has its own add button at the bottom.", "Seeing at a glance which checklists are still open and which are done."],
      ["Search and the primary + Note are top right; filter chips sit above the bulk bar (Pin, Chat about these, Delete) and the table.", "Cleaning up: pinning, chatting about or deleting many notes at once."],
      ["Back is top left; Pin, add item, Attach files, the saved status and the primary Chat about this note float at the bottom.", "Writing or ticking off one note with nothing else on screen."],
      ["Device filter and the primary + Note are top right; the calendar, device and activity filters sit in the right rail.", "Checking what changed on the phone, laptop or desktop and when."],
      ["Sections and notes are in the left tree, the editor is in the middle, and the right pane previews the note on the phone; the primary Chat about this note is in the top bar.", "Managing many notes while checking how they look on the phone."],
    ],
    L: {
      // 1. Command header
      1: () => ({
        title: "Notes",
        summary: "Notes sync to every device you're signed in on, including the phone. Drop files on an open note to attach them.",
        actions: search("Search notes", { w: 220 }) + btn("Checklist", { icon: "plus" }) + btn("Note", { icon: "plus", pri: true }),
        stats: [["Notes", "24", "18 notes · 6 checklists"], ["Pinned", "3", "Groceries, App ideas, Landlord"], ["Open items", "9", "in 3 checklists", "warn"], ["Files", "7", "1 arriving from Phone"], ["Synced", "Just now", "Desktop PC, MacBook, Phone", "ok"]],
        body: K.sec("Pinned", `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">${N.slice(0, 3).map((n) => card(n, { style: "height:244px", max: 4 })).join("")}</div>`, { n: "3", extra: `<span class="k-link">Unpin all</span>` }) +
          K.sec("Recent", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${N.slice(3, 11).map((n) => card(n, { style: "height:196px", max: 3, files: false, noBody: !!n.items })).join("")}</div>`, { n: "21 more", extra: `<span class="k-link">View all ${I("chevR", 13)}</span>` }),
      }),

      // 2. List and detail
      2: () => ({
        listHead: `<div class="row"><span class="k-title">Notes</span><span class="dim t12">24</span><span class="sp"></span>${btn("Checklist", { sm: true, icon: "plus" })}${btn("Note", { sm: true, icon: "plus", pri: true })}</div>${search("Search notes")}<div class="row" style="gap:6px">${chip("All", { on: true, n: 24 })}${chip("Pinned", { n: 3 })}${chip("Checklists", { n: 6 })}${chip("With files", { n: 5 })}</div>`,
        items: N.slice(0, 9).map((n, i) => `<div class="l2-it ${i === 3 ? "on" : ""}">${ib(n.items ? "checksq" : "notes", i === 3 ? "acc" : "")}<div class="grow" style="min-width:0"><div class="row"><span class="t grow">${n.t}</span>${n.pin ? I("pin", 13, "dim") : ""}<span class="m">${n.up}</span></div><div class="s">${n.items ? `${done(n)} of ${n.items.length} done${n.body ? " · Four days in April" : ""}` : SN[n.t]}</div><div class="m" style="margin-top:3px">${n.dev}${n.files.length ? ` · ${n.files.length} file${n.files.length > 1 ? "s" : ""}` : ""}</div></div></div>`).join(""),
        listFoot: syncHint,
        detailHead: `<header class="k-bar" style="padding:0 32px"><span class="k-crumb">Notes<span class="sl">/</span><b>Trip to Lisbon</b></span><span class="sp"></span><span class="mut t12">Saved yesterday on MacBook</span>${btn("", { sm: true, ghost: true, icon: "pin" })}${btn("", { sm: true, ghost: true, icon: "x" })}</header>`,
        detail: `<div class="k-card" style="flex:1;padding:28px 36px;background:#151515;display:flex;flex-direction:column">${editor({ focusItem: true, fh: 52 })}<span class="sp"></span><div class="row t12 dim" style="justify-content:center;border:1px dashed #333;border-radius:10px;height:44px;margin-top:16px">${I("clip", 13)}Drop files here to attach them</div></div>
          <div class="row">${btn("Attach files", { icon: "clip" })}${btn("Chat about this note", { icon: "chat" })}<span class="sp"></span>${btn("Delete", { danger: true, icon: "trash" })}</div>`,
        detailStyle: "gap:16px",
      }),

      // 3. Bento
      3: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Notes</span><span class="k-sub">3 pinned and 9 open items across your checklists. Everything is in sync.</span></div>`,
        right: btn("Checklist", { icon: "plus" }) + btn("Note", { icon: "plus", pri: true }),
        cols: "repeat(4, 1fr)", rows: "1fr 1fr 0.9fr",
        tiles: [
          { c: "1 / 3", r: "1 / 3", title: "App ideas", icon: "pin", extra: `<span class="t12 dim">Edited 1 h ago on Desktop PC</span>`, html: `<div class="col" style="gap:14px;flex:1;font-size:14px;line-height:1.65;color:#dcdcdc"><p>A habit tracker that only nudges you after you skip twice. Streaks reset gently instead of going back to zero.</p><p><b style="color:var(--text)">Shared shopping list</b> with a “someone is at the store” mode, so the list locks while one person shops.</p><p><b style="color:var(--text)">Weekly photo journal</b>: one picture a day, and on Sunday the app stitches the week into a single page.</p><p><b style="color:var(--text)">Quiet hours for group chats</b> that follow your calendar instead of a fixed schedule.</p><p><b style="color:var(--text)">Recipe box</b> that scales servings and adds what's missing to Groceries.</p><div class="col" style="gap:10px;margin-top:4px"><span class="k-cap">Next steps</span>${[["Sketch the habit tracker screens", 1], ["Ask two friends about the shared list", 0], ["Price photo book printing", 0]].map(([t, d]) => `<div class="row t13" style="gap:10px">${check(!!d)}<span class="${d ? "mut" : ""}" style="${d ? "text-decoration:line-through" : ""}">${t}</span></div>`).join("")}</div></div><div class="row" style="margin-top:12px">${btn("Chat about this note", { sm: true, icon: "chat" })}${btn("Attach files", { sm: true, ghost: true, icon: "clip" })}</div>` },
          { c: "3 / 4", r: "1 / 3", title: "Groceries", icon: "pin", extra: `<span class="t12 dim">Phone</span>`, html: `${checks(N[0], 7, { gap: 12, fs: 13 })}<span class="k-link" style="margin-top:12px">${I("plus", 13)}Add a list item</span><span class="sp"></span><div class="row t12 mut" style="gap:8px">${meter(43, "acc", "grow")}<span>3 of 7 done</span></div>` },
          { c: "4 / 5", r: "1 / 2", title: "Quick note", html: `${K.area("Pick up the dry cleaning before Saturday", { style: "flex:1;font-size:13px" })}<div class="row" style="margin-top:12px">${seg(["Note", "Checklist"], 0, { sm: true })}<span class="sp"></span>${btn("Add", { sm: true })}</div>` },
          { c: "4 / 5", r: "2 / 3", title: "In sync", html: `<div class="col" style="gap:14px;flex:1;padding-top:4px">${[["monitor", "Desktop PC", "This device"], ["laptop", "MacBook", "5 min ago"], ["phone", "Phone", "12 min ago"]].map(([ic, t, s]) => `<div class="row t13" style="gap:10px">${ib(ic, "sm", 14)}<span class="grow">${t}</span><span class="row t12 dim" style="gap:6px">${K.dot("run")}${s}</span></div>`).join("")}</div><div class="t12 mut" style="line-height:1.5;margin-bottom:10px">Last change: Groceries from Phone, 12 min ago</div><span class="t11 dim">Through your private server</span>` },
          { c: "1 / 2", r: "3 / 4", title: "Files", extra: `<span class="t12 dim">7</span>`, html: `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;flex:1">${[1, 3, 0].map((k) => `<span class="k-thumb" style="width:100%;height:100%">${K.art(k)}</span>`).join("")}</div><div class="row t11 dim" style="margin-top:10px"><span class="grow">sintra-hills.jpg and 6 more</span></div>` },
          { c: "2 / 4", r: "3 / 4", title: "Recent", extra: `<span class="k-link">View all</span>`, html: `<div style="display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(3,1fr);gap:4px 24px;flex:1">${[N[3], N[4], N[5], N[6], N[7], N[8]].map((n) => `<div class="row" style="gap:10px">${ib(n.items ? "checksq" : "notes", "sm", 14)}<div class="grow" style="min-width:0"><div class="t13 ell" style="font-weight:600">${n.t}</div><div class="t11 dim ell">${n.items ? `${done(n)}/${n.items.length} done · ` : ""}${n.dev}</div></div><span class="t11 dim">${n.up}</span></div>`).join("")}</div>` },
          { c: "4 / 5", r: "3 / 4", title: "Ask about a note", html: `<p class="t13" style="line-height:1.5;color:#dcdcdc">Turn <b>Trip to Lisbon</b> into a day-by-day plan with the open items filled in.</p><div class="col" style="gap:8px;flex:1;margin-top:12px">${["Summarize Book notes: Deep Work", "Make Groceries into a meal plan"].map((t) => `<div class="row t12 mut" style="gap:8px">${I("sparkle", 12)}<span class="ell">${t}</span></div>`).join("")}</div>${btn("Chat about this note", { sm: true, icon: "chat", style: "justify-content:center" })}` },
        ],
      }),

      // 4. Tabs and toolbar
      4: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Notes</span><span class="k-sub">24 notes on every device you're signed in on.</span></div>`,
        right: btn("Checklist", { icon: "plus" }) + btn("Note", { icon: "plus", pri: true }),
        tabs: tabs([{ l: "All notes", n: 24 }, { l: "Pinned", n: 3 }, { l: "Checklists", n: 6 }, { l: "With files", n: 5 }], 0),
        toolbar: search("Search titles, text, checklists and files", { w: 360 }) + select("Any device", { icon: "monitor" }) + select("Any time", { icon: "cal" }) + `<span class="sp"></span>` + select("Last edited", { pre: "Sort:" }) + seg([I("grid", 14), I("list", 14)], 0),
        cols: "repeat(4, 1fr)", gridStyle: "grid-template-rows:repeat(3,1fr)",
        body: N.slice(0, 12).map((n, i) => card(n, { sel: i === 3, max: 3, files: false, prog: true, long: true })).join(""),
      }),

      // 5. Inspector
      5: () => ({
        bar: `<span class="k-crumb">Notes<span class="sl">/</span><b>Trip to Lisbon</b></span>${badge("Checklist")}<span class="sp"></span><span class="mut t12">${I("check", 12)} Saved yesterday on MacBook</span>${btn("", { sm: true, ghost: true, icon: "x" })}`,
        mainStyle: "align-items:center;padding:40px 0",
        main: `<div style="width:680px">${editor({ h: 30, fs: 15, cg: 14, gap: 22, fh: 64, long: true })}<div class="row t12 dim" style="justify-content:center;border:1px dashed #333;border-radius:10px;height:48px;margin-top:24px">${I("clip", 13)}Drop files on this note to attach them</div></div>`,
        insp: `<div class="l5-ih"><b class="t14">Note</b></div>
          <div class="l5-is"><div class="row t13"><span class="grow">Pinned to the top</span>${toggle(false)}</div>${kv([["Created", "Nov 29"], ["Edited", "Yesterday, 6:40 PM"], ["Last device", "MacBook"]])}</div>
          <div class="l5-is"><div class="row"><span class="k-cap grow">Checklist</span><span class="t12 mut">5 of 9 done</span></div>${meter(56, "acc", "h6")}<span class="t11 dim">Finished items move to the bottom on the phone.</span></div>
          <div class="l5-is"><div class="row"><span class="k-cap grow">Files</span>${btn("Attach", { xs: true, icon: "clip" })}</div>${LIS.files.map(([f, k]) => `<div class="row t12" style="gap:10px">${typeof k === "number" ? K.thumb(k, 28, 28) : `<span class="k-ib sm">${I("doc", 14)}</span>`}<span class="grow ell">${f}</span>${I("x", 13, "dim")}</div>`).join("")}</div>
          <div class="l5-is"><span class="k-cap">Synced to</span>${[["monitor", "Desktop PC", "This device"], ["laptop", "MacBook", "Yesterday"], ["phone", "Phone", "12 min ago"]].map(([ic, t, s]) => `<div class="row t12">${I(ic, 14, "mut")}<span class="grow">${t}</span><span class="dim">${s}</span></div>`).join("")}</div>
          <div class="l5-is"><span class="k-cap">Recent changes</span>${[["Yesterday, 6:40 PM", "MacBook", "Checked 2 items"], ["Dec 3", "Phone", "Added sintra-hills.jpg"], ["Nov 29", "Desktop PC", "Created the note"]].map(([a, b, c]) => `<div class="col t12" style="gap:2px"><span>${c}</span><span class="t11 dim">${a} · ${b}</span></div>`).join("")}</div>
          <div class="l5-is">${btn("Chat about this note", { pri: true, icon: "chat", style: "justify-content:center" })}<span class="t11 dim">Opens a new chat with this note in the message box.</span></div>
          <div class="l5-if">${btn("Delete on every device", { sm: true, ghost: true, icon: "trash", style: "color:#f08a8a" })}</div>`,
      }),

      // 6. Columns
      6: () => {
        const c = (n) => card(n, { max: 4, style: "padding:12px;gap:8px", files: true });
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Notes</span><span class="k-sub">Pinned first, then checklists by how far along they are.</span></div>`,
          right: search("Search notes", { w: 220 }) + btn("Note", { icon: "plus", pri: true }),
          cols: [
            { title: "Pinned", n: 3, lead: I("pin", 14, "mut"), cards: N.slice(0, 3).map((n) => card(n, { max: 4, style: "padding:12px;gap:8px", prog: false })).join(""), add: "Pin a note" },
            { title: "Checklists in progress", n: 3, lead: `<span class="dot need"></span>`, cards: [N[3], N[6], EXTRA[0]].map((n) => card(n, { max: 4, style: "padding:12px;gap:8px", noBody: true, files: false })).join(""), add: "New checklist" },
            { title: "Notes", n: 15, lead: I("notes", 14, "mut"), cards: [N[4], N[5], N[7], N[8], N[10]].map((n) => card(n, { style: "padding:12px;gap:8px", files: false })).join(""), add: "New note" },
            { title: "Done", n: 2, lead: `<span class="dot run"></span>`, cards: [N[9], N[11]].map((n) => card(n, { max: 4, style: "padding:12px;gap:8px" })).join("") + `<p class="t12 dim" style="padding:4px;line-height:1.5">Checklists move here when every item is ticked, on any device.</p>` },
          ],
        };
      },

      // 7. Table first
      7: () => {
        const all = [...N, ...EXTRA];
        const selIdx = [1, 4, 7];
        const rows = all.slice(0, 15).map((n, i) => ({ sel: selIdx.includes(i), c: [check(selIdx.includes(i)), `<span class="row" style="gap:10px">${I(n.items ? "checksq" : "notes", 15, "mut")}<b class="ell">${n.t}</b></span>`, n.items ? "Checklist" : "Note", n.items ? `<span class="row" style="gap:8px">${meter((done(n) / n.items.length) * 100, "acc", "grow")}<span class="t12 mut" style="width:30px">${done(n)}/${n.items.length}</span></span>` : `<span class="dim">–</span>`, n.files.length ? `<span class="row t12" style="gap:5px">${I("clip", 13, "mut")}${n.files.length}</span>` : `<span class="dim">–</span>`, `<span class="row t12" style="gap:6px">${I(devIco(n.dev), 13, "mut")}${n.dev}</span>`, n.up, n.pin ? I("pin", 14) : ""] }));
        return {
          head: `<span class="k-h2">Notes</span>${badge("24", "solid")}`,
          right: search("Search notes", { w: 280 }) + btn("Note", { icon: "plus", pri: true }),
          chips: chip("All types", { caret: true }) + chip("Edited in the last 30 days", { on: true, x: true }) + chip("Any device", { caret: true }) + chip("Has files", { caret: true }) + chip("Filter", { icon: "plus" }) + `<span class="sp"></span><span class="t12 mut">15 of 24 shown</span>`,
          bulk: `${check(true)}<b>3 selected</b>${btn("Pin", { sm: true, icon: "pin" })}${btn("Chat about these", { sm: true, icon: "chat" })}${btn("Delete on every device", { sm: true, danger: true, icon: "trash" })}<span class="sp"></span>${btn("Clear selection", { sm: true, ghost: true })}`,
          table: table([{ h: check(false, true), w: "44px" }, { h: "Title" }, { h: "Type", w: "104px" }, { h: "Progress", w: "170px" }, { h: "Files", w: "76px" }, { h: "Last device", w: "140px" }, { h: "Edited", w: "116px" }, { h: I("pin", 13), w: "52px" }], rows, { cls: "roomy" }),
          foot: `<span class="grow">Showing 1–15 of 24</span>${btn("", { sm: true, icon: "chevL", ghost: true })}<span>Page 1 of 2</span>${btn("", { sm: true, icon: "chevR", ghost: true })}`,
        };
      },

      // 8. Focus
      8: () => ({
        top: `${btn("", { icon: "back", ghost: true })}<span class="k-crumb">Notes<span class="sl">/</span><b>Trip to Lisbon</b></span><span class="sp"></span><span class="mut t12">${I("refresh", 12)} In sync on 3 devices</span>${btn("", { icon: "more", ghost: true })}`,
        style: "width:640px;padding-top:40px",
        body: `<div class="col" style="gap:8px"><span style="font-size:34px;font-weight:700;letter-spacing:-.02em">Trip to Lisbon</span><span class="t13 mut">Checklist · 5 of 9 done · edited yesterday on MacBook</span></div>` + `<p style="font-size:16px;line-height:1.7;color:#dcdcdc">${LIS.body} Day 1 is Alfama and a fado night; day 3 is the train to Sintra.</p>` + `<div class="col" style="gap:14px">${LIS.items.map(([t, d]) => `<div class="row" style="gap:12px;font-size:16px">${check(!!d)}<span class="${d ? "mut" : ""}" style="${d ? "text-decoration:line-through" : ""}">${t}</span></div>`).join("")}</div>` + `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">${LIS.files.map((f) => fileTile(f, 48)).join("")}</div>`,
        fab: `<span class="tb">${I("pin", 15)}</span><span class="tb">${I("checksq", 15)}Item</span><span class="tb">${I("clip", 15)}Attach files</span><span class="sep"></span><span class="tb" style="color:var(--dim)">${I("check", 13)}Saved</span><span class="sep"></span><span class="tb">${I("trash", 15)}</span>${btn("Chat about this note", { pri: true, icon: "chat" })}`,
      }),

      // 9. Timeline
      9: () => {
        const ev = (tm, dotc, dev, t, s, extra = "") => `<div class="k-ev"><span class="tm">${tm}</span><span class="ln"><i class="${dotc}"></i></span><div class="bd"><div class="bx">${ib(devIco(dev), "sm", 14)}<div class="grow" style="min-width:0"><div class="row"><span class="t grow">${t}</span><span class="t11 dim">${dev}</span></div><div class="s">${s}</div>${extra}</div></div></div></div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Notes</span><span class="k-sub">What changed on each of your devices.</span></div>`,
          right: seg(["All devices", "Desktop PC", "MacBook", "Phone"], 0) + btn("Note", { icon: "plus", pri: true }),
          feed: `<div class="k-day">Today<span class="n">Fri, Dec 5</span></div>
            ${ev("2:28 PM", "acc", "Phone", "Checked Oat milk in Groceries", "3 of 7 done", `<div class="row" style="gap:16px;margin-top:8px">${checks({ items: N[0].items.slice(0, 3) }, 3, { fs: 12 }).replace('class="col"', 'class="row"').replace(/gap:6px/, "gap:16px")}</div>`)}
            ${ev("1:40 PM", "ok", "Desktop PC", "Created App ideas", "Pinned to the top · 4 ideas")}
            ${ev("11:52 AM", "", "Phone", "Attached lease-2026.pdf to Call with the landlord", "PDF · 420 KB · arrived on all devices")}
            <div class="k-day" style="margin-top:12px">Yesterday<span class="n">Thu, Dec 4</span></div>
            ${ev("6:40 PM", "acc", "MacBook", "Edited Trip to Lisbon", "Checked Pastéis de Belém and Tram 28 · added sintra-hills.jpg", `<div class="row" style="gap:10px;margin-top:8px">${thumb(1, 96, 64)}${thumb(0, 96, 64)}</div>`)}
            ${ev("2:15 PM", "", "Phone", "Pinned Groceries", "Now first in the list on every device")}
            ${ev("11:30 AM", "", "Desktop PC", "Chat about this note: Gift ideas", "Opened a new chat with Claude Sonnet 5.5")}
            <div class="k-day" style="margin-top:12px">Tuesday<span class="n">Dec 2</span></div>
            ${ev("9:05 PM", "ok", "MacBook", "Created Book notes: Deep Work", "Note · 3 paragraphs")}
            ${ev("7:30 AM", "", "Phone", "Checked Mon: run 5 km in Workout plan", "1 of 4 done")}
            <div class="k-day" style="margin-top:12px">Monday<span class="n">Dec 1</span></div>
            ${ev("6:15 PM", "", "Desktop PC", "Attached tester-notes.txt to RovePlay feedback", "Text · 3 KB · arrived on all devices")}`,
          rail: cal({ ev: { 1: true, 2: true, 4: "a", 5: "a" } }) +
            `<div class="col" style="gap:10px"><span class="k-cap">Devices</span>${[["monitor", "Desktop PC", "This device"], ["laptop", "MacBook", "5 min ago"], ["phone", "Phone", "12 min ago"]].map(([ic, t, s]) => `<div class="row t13">${check(true)}${I(ic, 14, "mut")}<span class="grow">${t}</span><span class="t11 dim">${s}</span></div>`).join("")}</div>` +
            `<div class="col" style="gap:10px"><span class="k-cap">Activity</span>${[["Edits", 31, true], ["New notes", 6, true], ["Files", 7, true], ["Pins", 2, true], ["Chats about notes", 3, false]].map(([t, n, on]) => `<div class="row t13">${check(on)}<span class="grow">${t}</span><span class="dim t12">${n}</span></div>`).join("")}</div>`,
        };
      },

      // 10. Workspace
      10: () => {
        const phone = `<div style="width:236px;height:470px;margin:0 auto;border:8px solid #262626;border-radius:34px;background:#0e0e0e;padding:14px 14px 0;display:flex;flex-direction:column;gap:10px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.5)">
            <div class="row t11" style="justify-content:space-between;color:#cfcfcf;padding:0 6px"><b>9:41</b><span class="row" style="gap:4px">${I("globe", 11)}<i style="width:18px;height:9px;border:1px solid #9a9a9a;border-radius:2px;display:inline-block"></i></span></div>
            <div class="row" style="gap:6px">${I("chevL", 14, "mut")}<span class="t12 mut">Notes</span><span class="sp"></span>${I("pin", 13, "mut")}</div>
            <b style="font-size:17px">Trip to Lisbon</b>
            <p style="font-size:11px;line-height:1.5;color:#cfcfcf">${LIS.body}</p>
            <div class="col" style="gap:8px">${LIS.items.filter((x) => !x[1]).map(([t]) => `<div class="row t11" style="gap:8px">${check(false)}<span>${t}</span></div>`).join("")}<span class="t11 dim" style="margin-top:2px">5 done items</span></div>
            <div class="row" style="gap:6px;margin-top:2px">${thumb(1, 56, 42)}<span class="k-ib" style="width:56px;height:42px">${I("doc", 16)}</span></div>
            <span class="sp"></span><div style="height:4px;width:90px;border-radius:4px;background:#3a3a3a;margin:0 auto 8px"></div></div>`;
        return {
          top: `<span class="k-crumb">${I("notes", 14)}Notes<span class="sl">/</span>Checklists<span class="sl">/</span><b>Trip to Lisbon</b></span><span class="mut t12">${I("check", 12)} Saved</span><span class="sp"></span>${search("Search notes", { w: 220, style: "height:30px" })}${btn("Attach files", { sm: true, icon: "clip" })}${btn("Chat about this note", { sm: true, pri: true, icon: "chat" })}`,
          tree: `<div class="tr-g">Sections</div>${[["notes", "All notes", 24], ["pin", "Pinned", 3], ["checksq", "Checklists", 6, true], ["clip", "With files", 5]].map(([ic, t, n, on]) => `<div class="tr-i ${on ? "on" : ""}">${I(ic, 14)}<span>${t}</span><span class="n">${n}</span></div>`).join("")}
            <div class="tr-g">Devices</div>${[["monitor", "Desktop PC", 9], ["laptop", "MacBook", 7], ["phone", "Phone", 8]].map(([ic, t, n]) => `<div class="tr-i">${I(ic, 14)}<span>${t}</span><span class="n">${n}</span></div>`).join("")}
            <div class="tr-g">Checklists</div>${[N[0], N[3], N[6], EXTRA[0], N[9], N[11]].map((n) => `<div class="tr-i ${n === LIS ? "on" : ""}" style="${n === LIS ? "background:#1d1a26" : ""}">${check(done(n) === n.items.length)}<span>${n.t}</span><span class="n">${done(n)}/${n.items.length}</span></div>`).join("")}
            <span class="sp"></span><div class="row" style="padding:8px 4px 0;border-top:1px solid var(--line)">${btn("Note", { sm: true, icon: "plus", cls: "grow", style: "justify-content:center" })}${btn("Checklist", { sm: true, icon: "plus", cls: "grow", style: "justify-content:center" })}</div>`,
          main: `<div class="col" style="padding:32px 48px;gap:20px;flex:1">${editor({ h: 28, fs: 14, cg: 11, gap: 18, focusItem: true, fh: 52, long: true })}<span class="sp"></span><div class="row t12 dim" style="justify-content:center;border:1px dashed #333;border-radius:10px;height:44px">${I("clip", 13)}Drop files on this note to attach them</div></div>`,
          preview: `<div class="l10-ph"><b class="grow">On your phone</b>${badge("In sync", "ok", "check")}</div><div style="padding:24px 16px;display:flex;flex-direction:column;gap:18px;flex:1">${phone}<div class="col" style="gap:8px">${kv([["Phone", "Omnex Mobile · 12 min ago"], ["Files", "2 of 2 arrived"], ["Sync", "Private server"]])}</div></div>`,
        };
      },
    },
  };
})();
