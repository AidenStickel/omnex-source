// 09 Automation (src/pages/AutomationPage.tsx, WorkflowsPage.tsx, SchedulesPage.tsx): the task queue with
// live states, Autopilot, worker health, emergency stop, workflows (AI team node graph) and schedules.
(() => {
  const K = window.K;
  const { I, btn, chip, badge, seg, search, select, input, area, kv, table, check, ib, cal, meter, toggle, tabs, ring, prov, field } = K;

  const ST = {
    running: ["Running", "acc"], queued: ["Queued", ""], waiting: ["Waiting (limit/backoff)", "warn"], blocked: ["Needs attention", "warn"],
    completed: ["Completed", "ok"], failed: ["Failed", "bad"], paused: ["Paused", ""], cancelled: ["Cancelled", ""], unknown: ["Unknown outcome", "bad"],
  };
  const sb = (s) => badge(ST[s][0], ST[s][1], s === "running" ? null : null).replace('<span class="k-badge', `<span class="k-badge`) ;
  const stDot = (s) => ({ running: "run", waiting: "need", blocked: "need", failed: "bad", completed: "acc" }[s] ?? "off");
  const T = [
    { t: "Weekly report email (N162)", s: "running", pv: "claude", m: "Claude Opus 5.5", p: "Omnex", pr: "High", when: "Started 2:41 PM", tok: "12.4k", att: 1, auto: true },
    { t: "Draft release notes for 5.11", s: "running", pv: "claude", m: "Claude Sonnet 5.5", p: "Omnex", pr: "Normal", when: "Started 2:38 PM", tok: "6.1k", att: 1 },
    { t: "Refactor budget charts", s: "blocked", pv: "claude", m: "Claude Opus 5.5", p: "NestEgg Finance", pr: "High", when: "Waiting for your approval", tok: "–", att: 0 },
    { t: "Summarize RovePlay tester feedback", s: "waiting", pv: "chatgpt", m: "GPT-5.5", p: "RovePlay", pr: "Normal", when: "Resumes at 4:10 PM", tok: "–", att: 1 },
    { t: "Translate store listing to Spanish", s: "queued", pv: "gemini", m: "Gemini 3 Pro", p: "RovePlay", pr: "Normal", when: "After the feedback summary", tok: "–", att: 0 },
    { t: "Weekly usage report", s: "queued", pv: "claude", m: "Claude Sonnet 5.5", p: "Omnex", pr: "Low", when: "Fri 5:00 PM · every week", tok: "–", att: 0 },
    { t: "Draft the January newsletter", s: "queued", pv: "chatgpt", m: "GPT-5.5", p: "RovePlay", pr: "Normal", when: "Mon 9:00 AM", tok: "–", att: 0 },
    { t: "Post the changelog to Slack", s: "paused", pv: "claude", m: "Claude Sonnet 5.5", p: "Omnex", pr: "Low", when: "Paused by you · dry run", tok: "–", att: 0, dry: true },
    { t: "Write tests for the sync watchdog", s: "completed", pv: "claude", m: "Claude Sonnet 5.5", p: "Omnex", pr: "Normal", when: "Done 2:36 PM · verified", tok: "18.4k", att: 1 },
    { t: "Check broken links in the docs", s: "failed", pv: "gemini", m: "Gemini 3 Flash", p: "Omnex", pr: "Low", when: "Timed out after 3 attempts", tok: "9.0k", att: 3 },
    { t: "Morning brief", s: "completed", pv: "claude", m: "Claude Sonnet 5.5", p: "Personal", pr: "Normal", when: "Done 8:01 AM · scheduled", tok: "2.2k", att: 1 },
    { t: "Rename store screenshots", s: "completed", pv: "local", m: "Llama 4 Scout (local)", p: "RovePlay", pr: "Low", when: "Done 11:20 AM", tok: "3.8k", att: 1 },
    { t: "Answer App Store reviews", s: "cancelled", pv: "chatgpt", m: "GPT-5.5", p: "RovePlay", pr: "Low", when: "Cancelled by you", tok: "–", att: 0 },
    { t: "Clean up old worktrees", s: "completed", pv: "local", m: "Qwen 3 14B (local)", p: "Omnex", pr: "Low", when: "Done 10:05 AM", tok: "1.1k", att: 1 },
  ];
  const ACT = { running: [], queued: [["Pause"], ["Cancel"]], waiting: [["Run now"], ["Cancel"]], blocked: [["Approve & send", 1], ["Cancel"]], completed: [["Run again"]], failed: [["Retry", 1], ["Mark done"]], paused: [["Run for real"], ["Resume"]], cancelled: [["Run again"]] };
  const acts = (s, o = {}) => (ACT[s] ?? []).map(([l, p]) => btn(l, { xs: true, ghost: !p, cls: p ? "" : "" })).join("");
  const STEPS = [["Per-project skills (N157)", 1], ["Live PR auto-fix check (N158)", 1], ["Mac update signing (N159)", 1], ["Progress report 1", 1], ["Weekly report email (N162)", 2], ["Phone notes widget (N163)", 0], ["Progress report 2", 0], ["Sync watchdog view (N164)", 0], ["Release 5.11", 0]];
  const stepI = (d) => (d === 1 ? `<span class="k-ib ok" style="width:18px;height:18px;border-radius:50%">${I("check", 11)}</span>` : d === 2 ? `<span class="k-ib acc" style="width:18px;height:18px;border-radius:50%">${I("play", 9)}</span>` : `<span style="width:18px;height:18px;border-radius:50%;border:1.5px solid #3a3a3a;display:inline-block;flex:none"></span>`);
  const pvSm = (id) => prov(id, "", 12).replace('class="k-pv ', 'style="width:20px;height:20px;border-radius:5px" class="k-pv ');
  const taskRow = (x, o = {}) => `<div class="row" style="gap:12px;padding:${o.pad ?? 12}px 0">${K.dot(stDot(x.s))}<div class="grow" style="min-width:0"><div class="row" style="gap:8px"><b class="ell">${x.t}</b>${x.auto ? badge("Autopilot", "acc") : ""}${x.dry ? badge("dry run") : ""}</div><div class="t12 mut row" style="gap:6px;margin-top:3px">${pvSm(x.pv)}<span class="ell">${x.m} · ${x.p} · ${x.when}</span></div></div>${o.noState ? "" : badge(ST[x.s][0], ST[x.s][1])}${o.acts !== false ? `<span class="row" style="gap:4px;min-width:${o.aw ?? 150}px;justify-content:flex-end">${acts(x.s)}</span>` : ""}</div>`;
  const approvalBox = (o = {}) => `<div style="border:1px solid #3a3222;background:#1b1812;border-radius:10px;padding:14px 16px;display:flex;flex-direction:column;gap:10px"><div class="row">${I("alert", 15)}<b class="grow" style="color:#e8dcc2">Waiting for your approval</b><span class="t12 mut">Asked 1:02 PM</span></div><p class="t13" style="line-height:1.55;color:#d9cfb8">This task changes files in NestEgg Finance, so it asks before sending the prompt to Claude Opus 5.5.</p>${o.prompt !== false ? `<div class="mono" style="background:#14120d;border:1px solid #2e281b;border-radius:8px;padding:10px 12px;color:#e8dcc2;line-height:1.6">Split BudgetCharts.tsx into a chart per card, keep the colors, and add a monthly goal line. Show complete code for each changed file.</div>` : ""}<div class="row">${btn("Approve & send", { sm: true, pri: o.pri !== false, icon: "check" })}${btn("Edit prompt", { sm: true, ghost: true })}<span class="sp"></span>${btn("Cancel task", { sm: true, ghost: true })}</div></div>`;
  const usageTbl = (o = {}) => { const tb = table([{ h: "Provider" }, { h: "Today", w: "128px" }, { h: "This month", w: "128px" }, { h: "Status", w: "150px" }], [
    { c: [`<span class="row" style="gap:8px">${pvSm("claude")}Claude <span class="dim">Max</span></span>`, "142 · 1.9M", "2,840 · 38M", `<span class="row t12" style="gap:6px;color:var(--ok)">${K.dot("run")}available</span>`] },
    { c: [`<span class="row" style="gap:8px">${pvSm("chatgpt")}ChatGPT <span class="dim">Plus</span></span>`, "88 · 1.1M", "1,960 · 24M", `<span class="row t12" style="gap:6px;color:var(--warn)">${K.dot("need")}back 4:10 PM</span>`] },
    { c: [`<span class="row" style="gap:8px">${pvSm("gemini")}Gemini <span class="dim">API</span></span>`, "41 · 0.4M", "312 · 2.4M", `<span class="row t12" style="gap:6px;color:var(--ok)">${K.dot("run")}available</span>`] },
    { c: [`<span class="row" style="gap:8px">${pvSm("local")}Local <span class="dim">Ollama</span></span>`, "63 · 0.3M", "1,204 · 6.1M", `<span class="row t12" style="gap:6px;color:var(--ok)">${K.dot("run")}available</span>`] },
  ], { cls: "compact" }); return o.narrow ? tb.split("<col style=\"width:128px\"><col style=\"width:128px\"><col style=\"width:150px\">").join("<col style=\"width:104px\"><col style=\"width:0px\"><col style=\"width:124px\">").split("<th class=\"\">This month").join("<th class=\"\" style=\"padding:0;font-size:0\">") .replace(/<td class="">(2,840 · 38M|1,960 · 24M|312 · 2.4M|1,204 · 6.1M)/g, "<td class=\"\" style=\"padding:0;font-size:0\">") : tb; };

  // workflow graph (node boxes and curved wires)
  const WF = { nodes: [{ id: "a", t: "Researcher", m: "Gemini 3 Pro", x: 40, y: 150 }, { id: "b", t: "Writer", m: "Claude Sonnet 5.5", x: 300, y: 70 }, { id: "c", t: "Coder", m: "Claude Opus 5.5", x: 300, y: 240 }, { id: "d", t: "Reviewer", m: "default model", x: 560, y: 150 }], edges: [["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"]] };
  const graph = (g, o = {}) => {
    const W = 190, H = 74, by = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
    const path = (a, b) => { const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, dx = Math.max(40, Math.abs(x2 - x1) / 2); return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`; };
    return `<div style="position:relative;width:${o.w}px;height:${o.h}px"><svg width="${o.w}" height="${o.h}" style="position:absolute;inset:0">${g.edges.map(([a, b], i) => `<path d="${path(by[a], by[b])}" fill="none" stroke="${o.selEdge === i ? "#b49cfb" : "#4a4a4a"}" stroke-width="2"/>`).join("")}</svg>${g.nodes.map((n) => `<div style="position:absolute;left:${n.x}px;top:${n.y}px;width:${W}px;height:${H}px;border-radius:12px;border:1px solid ${o.sel === n.id ? "var(--accent)" : "var(--line2)"};background:${o.sel === n.id ? "#1d1a26" : "#1b1b1b"};box-shadow:${o.sel === n.id ? "0 0 0 3px rgba(139,92,246,.18)" : "none"};padding:12px 16px;display:flex;flex-direction:column;justify-content:center;gap:4px"><span style="position:absolute;left:-6px;top:${H / 2 - 6}px;width:12px;height:12px;border-radius:50%;background:#111;border:2px solid #5a5a5a"></span><span style="position:absolute;right:-6px;top:${H / 2 - 6}px;width:12px;height:12px;border-radius:50%;background:#111;border:2px solid ${o.sel === n.id ? "var(--accent)" : "#5a5a5a"}"></span><div class="row" style="gap:8px">${I(n.t === "Coder" ? "code" : n.t === "Reviewer" ? "checkc" : n.t === "Writer" ? "edit" : "search", 14, "mut")}<b>${n.t}</b></div><span class="t11 dim">${n.m}</span></div>`).join("")}</div>`;
  };
  const miniGraph = (k, w = 300, h = 92, labels = []) => {
    const lay = [[[0, 1], [1, 1], [2, 1]], [[0, 1], [1, 1]], [[0, 0], [0, 2], [1, 1]], [[0, 1], [1, 0], [1, 2], [2, 1]], [[0, 1], [1, 1], [2, 0], [2, 2]], [[0, 1], [1, 1], [2, 1], [3, 1]]][k % 6];
    const cols = Math.max(...lay.map((p) => p[0])) + 1, bw = cols > 3 ? 62 : 74, bh = 24;
    const X = (c) => 12 + (c * (w - 24 - bw)) / Math.max(1, cols - 1), Y = (r) => 10 + (r * (h - 20 - bh)) / 2;
    let s = "";
    lay.forEach((a, i) => lay.forEach((b) => { if (b[0] === a[0] + 1) s += `<path d="M${X(a[0]) + bw} ${Y(a[1]) + bh / 2} C${X(a[0]) + bw + 24} ${Y(a[1]) + bh / 2},${X(b[0]) - 24} ${Y(b[1]) + bh / 2},${X(b[0])} ${Y(b[1]) + bh / 2}" stroke="#454545" stroke-width="1.5" fill="none"/>`; }));
    lay.forEach((a, i) => { s += `<rect x="${X(a[0])}" y="${Y(a[1])}" width="${bw}" height="${bh}" rx="6" fill="${i === 0 ? "#2a2440" : "#222"}" stroke="${i === 0 ? "#5b4a96" : "#3a3a3a"}"/>${labels[i] ? `<text x="${X(a[0]) + bw / 2}" y="${Y(a[1]) + bh / 2 + 3.5}" text-anchor="middle" font-size="10" font-weight="600" fill="${i === 0 ? "#c9b9fb" : "#bdbdbd"}" font-family="PJS, sans-serif">${labels[i]}</text>` : ""}`; });
    return `<svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">${s}</svg>`;
  };
  const dots = "background-image:radial-gradient(#262626 1px, transparent 1px);background-size:20px 20px";
  const hub = (on) => seg(["Queue & autopilot", "Workflows", "Schedules"], on, { sm: true });

  window.PAGES["09"] = {
    title: "Automation",
    manifest: [
      ["Hub tabs sit above the title; Emergency stop and the primary New task are top right, and each queued task carries its own actions.", "Opening Automation to see what is running, what waits for a reset and what needs you."],
      ["The state chips and New task sit above the task list; the primary Approve & send, Edit prompt and Cancel task sit in the selected task's approval box.", "Working through tasks one by one, especially approvals and failures."],
      ["Emergency stop and the primary New task are top right; every tile carries its own action (Approve & send, Pause, Run now).", "A dashboard glance at Autopilot, approvals, the worker and upcoming resets."],
      ["Hub tabs sit under the title with Workflows open; search, autonomy and sort are in the toolbar, and each workflow card has Run now and Edit.", "Choosing and starting saved AI teams and templates."],
      ["Workflow name, + Step, Save and Delete are in the top bar; the selected step's role and the run settings with the primary Run now are in the right inspector.", "Building and tuning an AI team as a node graph."],
      ["The primary New task is top right; each card shows its own actions and each column adds tasks at the bottom.", "Seeing the whole queue by state, like a board."],
      ["Search and the primary New task are top right; filter chips sit above the bulk bar (Pause, Resume, Move up, Cancel) and the table.", "Managing a long queue in bulk."],
      ["Back is top left; Dry run, Cancel and the primary Queue task float at the bottom of the form.", "Writing one new task carefully, with verification and limits."],
      ["The state filter and the primary New task are top right; the calendar, filters and Emergency stop sit in the right rail.", "Reviewing what the worker did today and why something waited or failed."],
      ["Queue, Autopilot, Workflows and Schedules are in the left tree; the schedule list is in the middle with Add scheduled prompt (primary), and the right pane previews the last answer.", "Setting up scheduled prompts and exports and checking what they produced."],
    ],
    L: {
      // 1. Command header
      1: () => ({
        eyebrow: hub(0),
        title: "Automation",
        summary: "Work that runs by itself. Omnex waits through usage limits, retries, checks results and works through whole update lists with Autopilot.",
        actions: btn("Emergency stop", { danger: true, icon: "stop" }) + btn("New task", { icon: "plus", pri: true }),
        stats: [["Running", "2", "Autopilot and 1 task", "ok"], ["Queued", "3", "Next: Translate store listing"], ["Needs you", "1", "Approval waiting since 1:02 PM", "warn"], ["Done today", "14", "312k tokens · 0 failed retries"], ["Worker", "Healthy", "Heartbeat 2 s ago", "ok"]],
        body: `<div class="k-card" style="display:flex;flex-direction:column;gap:14px"><div class="row" style="gap:12px">${ib("auto", "acc")}<div class="grow"><div class="row" style="gap:8px"><b class="t14">Autopilot: 5.11 roadmap</b>${badge("Running", "acc")}</div><div class="t12 mut" style="margin-top:2px">Omnex · Claude Opus 5.5 · progress report every 3 updates</div></div><span class="t13"><b>4 of 9</b> <span class="mut">steps</span></span>${btn("Pause", { sm: true, icon: "pause" })}${btn("Stop", { sm: true, ghost: true })}</div>${meter(48, "acc", "h6")}<div style="display:grid;grid-template-columns:repeat(9,1fr);gap:8px">${STEPS.map(([t, d]) => `<div class="col" style="gap:6px;min-width:0">${stepI(d)}<span class="t11 ${d === 2 ? "" : "mut"}" style="line-height:1.35;${d === 2 ? "font-weight:600" : ""}">${t}</span></div>`).join("")}</div></div>
          <div style="display:grid;grid-template-columns:1.55fr 1fr;gap:24px;flex:1;min-height:0">
            ${K.sec("Tasks", `<div class="k-card" style="padding:0 16px;flex:1"><div class="k-lines">${[T[1], T[2], T[3], T[4], T[5], T[8], T[9]].map((x) => taskRow(x)).join("")}</div></div>`, { n: "2 running · 3 queued · 1 waiting · 1 needs attention", extra: `<span class="k-link">All tasks</span>`, style: "display:flex;flex-direction:column;min-height:0" })}
            <div class="col" style="gap:24px;min-height:0">${K.sec("Usage and limits", `<div class="k-card" style="padding:0;overflow:hidden">${usageTbl({ narrow: true })}</div><p class="t12 dim" style="margin-top:10px;line-height:1.5">When an AI runs out of usage, queued tasks wait for its reset and continue one at a time.</p>`)}
            ${K.sec("Worker", `<div class="k-card col" style="gap:12px"><div class="row t13"><span class="grow"><b>Automation on</b>: run queued tasks in the background</span>${toggle(true)}</div><div class="row t13"><span class="grow">Global dry run: never send anything</span>${toggle(false)}</div><div class="row t12 mut">${K.dot("run")}<span>Health: heartbeat 2 s ago · working · recovered 0×</span></div><div class="row t12 mut">${I("shield", 13)}<span>Every send is recorded before it happens.</span></div></div>`)}</div>
          </div>`,
      }),

      // 2. List and detail
      2: () => ({
        listHead: `<div class="row"><span class="k-title">Tasks</span><span class="dim t12">14</span><span class="sp"></span>${btn("New task", { sm: true, icon: "plus" })}</div>${search("Filter tasks")}<div class="row" style="gap:6px">${chip("All", { on: true, n: 14 })}${chip("Running", { n: 2 })}${chip("Needs you", { n: 1 })}${chip("Queued", { n: 3 })}</div>`,
        items: T.slice(0, 9).map((x, i) => `<div class="l2-it ${i === 2 ? "on" : ""}" style="padding:11px 12px">${pvSm(x.pv)}<div class="grow" style="min-width:0"><div class="row"><span class="t grow">${x.t}</span></div><div class="row" style="gap:6px;margin-top:5px">${badge(ST[x.s][0], ST[x.s][1])}<span class="m ell">${x.when}</span></div></div></div>`).join(""),
        listFoot: `${K.dot("run")}<span class="grow">Worker healthy · 2 s ago</span>${btn("Emergency stop", { xs: true, danger: true, icon: "stop" })}`,
        detailHead: `<header class="k-bar" style="padding:0 32px"><b class="t15">Refactor budget charts</b>${badge("Needs attention", "warn")}${badge("needs approval")}<span class="sp"></span>${btn("Move up", { sm: true, ghost: true, icon: "up" })}${btn("Open conversation", { sm: true, ghost: true, icon: "chat" })}${btn("", { sm: true, ghost: true, icon: "trash" })}</header>`,
        detail: `${approvalBox()}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">${K.card("Task", kv([["Model", "Claude Opus 5.5"], ["Project", "NestEgg Finance"], ["Priority", "High"], ["Repeat", "Once"], ["Start", "As soon as approved"]]))}${K.card("Verification and limits", kv([["Must contain", "BudgetCharts"], ["Files updated", "src/BudgetCharts.tsx"], ["Cost cap", "$2.00 for this task"], ["Long replies", "Continue automatically"], ["Retries", "Up to 3, with backoff"]]))}</div>
          ${K.card("Attempts", table([{ h: "#", w: "40px" }, { h: "Kind" }, { h: "Result", w: "150px" }, { h: "Stop", w: "130px" }, { h: "Tokens", w: "90px", num: true }, { h: "Started", w: "110px" }], [
            { c: ["1", "Approval check", badge("Waiting", "warn"), "Asked you", "–", "1:02 PM"] },
          ], { cls: "compact" }) + `<p class="t12 dim" style="margin-top:12px;line-height:1.5">Every send is recorded before it happens. If Omnex closes mid-send, the task stops at Unknown outcome and never repeats by itself.</p>`, { style: "padding:16px 16px 14px" })}
          ${K.card("Timeline", `<div class="col" style="gap:10px">${[["12:58 PM", "Queued by you from AI Chat", ""], ["1:02 PM", "Asked for approval: it changes files in NestEgg Finance", "warn"], ["1:02 PM", "Notice sent to Desktop PC and Phone", ""]].map(([a, b, t]) => `<div class="row t12" style="gap:12px">${K.dot(t === "warn" ? "need" : "off")}<span class="dim" style="width:64px">${a}</span><span class="grow">${b}</span></div>`).join("")}</div>`)}`,
      }),

      // 3. Bento
      3: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Automation</span><span class="k-sub">2 running, 3 queued and 1 waiting for you. ChatGPT is back at 4:10 PM.</span></div>`,
        right: btn("Emergency stop", { danger: true, icon: "stop" }) + btn("New task", { icon: "plus", pri: true }),
        cols: "repeat(4, 1fr)", rows: "1.15fr 1fr 0.9fr",
        tiles: [
          { c: "1 / 3", r: "1 / 2", title: "Autopilot · 5.11 roadmap", icon: "auto", extra: badge("Running", "acc"), html: `<div class="row" style="gap:24px;flex:1;align-items:center">${ring(44, 120, { label: "4 of 9", fs: 18 })}<div class="col grow" style="gap:8px;min-width:0">${STEPS.slice(3, 8).map(([t, d]) => `<div class="row t13" style="gap:10px">${stepI(d)}<span class="${d === 2 ? "" : d ? "mut" : ""}" style="${d === 2 ? "font-weight:600" : ""}">${t}</span>${d === 2 ? `<span class="t11 dim">now · 2 min</span>` : ""}</div>`).join("")}</div></div><div class="row" style="margin-top:12px"><span class="t12 mut grow">Claude Opus 5.5 · report every 3 updates</span>${btn("Pause", { sm: true, icon: "pause" })}${btn("Stop", { sm: true, ghost: true })}</div>` },
          { c: "3 / 5", r: "1 / 2", title: "Needs you", icon: "alert", extra: `<span class="t12 dim">1 approval</span>`, html: `<b class="t14">Refactor budget charts</b><span class="t12 mut" style="margin:2px 0 12px">NestEgg Finance · Claude Opus 5.5 · asked 1:02 PM</span><div class="mono" style="background:#14120d;border:1px solid #2e281b;border-radius:8px;padding:10px 12px;color:#e8dcc2;line-height:1.6">Split BudgetCharts.tsx into a chart per card, keep the colors, and add a monthly goal line.</div><div style="flex:1;display:flex;flex-direction:column;justify-content:center">${kv([["Why it asks", "It changes files in your project"], ["May change", "src/BudgetCharts.tsx, src/goals.ts"], ["Cost cap", "$2.00 for this task"]])}</div><div class="row" style="margin-top:12px">${btn("Approve & send", { sm: true, icon: "check" })}${btn("Edit prompt", { sm: true, ghost: true })}<span class="sp"></span>${btn("Cancel task", { sm: true, ghost: true })}</div>` },
          { c: "1 / 2", r: "2 / 3", title: "Worker", html: `<div class="row" style="gap:10px">${K.dot("run")}<b class="t15">Healthy</b></div><span class="t12 mut" style="margin-top:4px">Heartbeat 2 s ago · working</span><div style="margin:14px 0 4px">${K.spark([2, 3, 1, 4, 3, 5, 2, 4, 6, 3, 2, 4], 250, 54, "#8fb5a0")}</div><span class="t11 dim">Tasks finished per hour today</span><span class="sp"></span><div class="col" style="gap:10px"><div class="row t12"><span class="grow">Automation on</span>${toggle(true)}</div><div class="row t12"><span class="grow">Global dry run</span>${toggle(false)}</div></div>` },
          { c: "2 / 4", r: "2 / 3", title: "Up next", extra: `<span class="k-link">Queue</span>`, html: `<div class="k-lines">${[T[4], T[5], T[6]].map((x) => taskRow(x, { pad: 10, acts: false })).join("")}</div>` },
          { c: "4 / 5", r: "2 / 3", title: "Usage resets", html: `<div class="row" style="gap:10px">${pvSm("chatgpt")}<b>ChatGPT</b><span class="sp"></span>${badge("100%", "bad")}</div><div style="font-size:30px;font-weight:700;letter-spacing:-.02em;margin-top:12px">1h 29m</div><span class="t12 mut">Back at 4:10 PM · 1 task waiting</span><div class="col" style="gap:12px;margin-top:16px">${K.mrow("ChatGPT 5-hour", 100, "")}${K.mrow("Claude 5-hour", 38, "")}</div><span class="sp"></span><div class="row t12"><span class="grow">Notify me when it resets</span>${toggle(true)}</div>` },
          { c: "1 / 3", r: "3 / 4", title: "Schedules", extra: `<span class="k-link">Open</span>`, html: `<div class="col k-lines" style="flex:1;justify-content:space-around">${[["Morning brief", "Weekdays at 8:00 AM", "Ran today 8:01 AM"], ["Weekly usage report", "Fridays at 5:00 PM", "Next in 2h 19m"], ["Chats exported as Markdown", "Fridays at 6:00 PM", "Next in 3h 19m"], ["Inbox summary", "Every day at 6:30 PM", "Off"]].map(([a, b, c]) => `<div class="row t13" style="gap:10px;padding:10px 0">${I("clock", 14, "mut")}<b class="grow ell">${a}</b><span class="t12 mut" style="width:150px">${b}</span><span class="t12 dim" style="width:120px;text-align:right">${c}</span></div>`).join("")}</div>` },
          { c: "3 / 5", r: "3 / 4", title: "Workflows", extra: `<span class="k-link">Open</span>`, html: `<div class="row" style="gap:16px;flex:1"><div class="grow" style="min-width:0">${miniGraph(3, 300, 92, ["Research", "Writer", "Coder", "Reviewer"])}</div><div class="col" style="gap:6px;width:200px"><b>Release notes team</b><span class="t12 mut">4 steps · Fridays at 4:00 PM</span><span class="t12 dim">Last run Nov 28 · 41k tokens</span>${btn("Run now", { xs: true, icon: "play", style: "align-self:flex-start;margin-top:4px" })}</div></div>` },
        ],
      }),

      // 4. Tabs and toolbar (Workflows tab)
      4: () => {
        const W = [
          ["Release notes team", "Researcher → Writer and Coder → Reviewer", 4, "Fridays 4:00 PM", "Nov 28 · 41k tokens", 3, ["Research", "Writer", "Coder", "Reviewer"]],
          ["Research brief", "Researcher → Writer", 2, "", "Dec 3 · 12k tokens", 1, ["Research", "Writer"]],
          ["Code review", "Coder → Reviewer → Writer", 3, "Weekdays 6:00 PM", "Yesterday · 26k tokens", 0, ["Coder", "Reviewer", "Writer"]],
          ["Store listing translator", "Writer → Reviewer → Spanish and German", 4, "", "Nov 20 · 8k tokens", 4, ["Writer", "Reviewer", "Spanish", "German"]],
          ["Plan, build, test", "Template · Planner → Coder → Tester → Reviewer", 4, "", "", 5, ["Planner", "Coder", "Tester", "Reviewer"]],
          ["Research and write", "Template · Researcher → Writer → Reviewer", 3, "", "", 0, ["Research", "Writer", "Reviewer"]],
        ];
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Automation</span><span class="k-sub">AI teams: each step has a role and builds on the step before it. Steps run through the queue.</span></div>`,
          right: btn("Emergency stop", { danger: true, icon: "stop" }) + btn("New workflow", { icon: "plus", pri: true }),
          tabs: tabs([{ l: "Queue & autopilot", i: "auto", n: 6 }, { l: "Workflows", i: "flow", n: 4 }, { l: "Schedules", i: "clock", n: 4 }], 1),
          toolbar: search("Search workflows", { w: 300 }) + select("Ask before each step", { pre: "Autonomy:" }) + select("Any project", { icon: "projects" }) + `<span class="sp"></span>` + chip("Saved", { on: true, n: 4 }) + chip("Team templates", { n: 2 }) + select("Last run", { pre: "Sort:" }),
          cols: "repeat(3, 1fr)", gridStyle: "grid-template-rows:1fr 1fr",
          body: W.map(([n, s, c, sch, last, g, lb], i) => `<div class="k-card ${i === 0 ? "sel" : ""}" style="display:flex;flex-direction:column;gap:12px"><div style="border:1px solid var(--line);border-radius:10px;padding:16px 12px;${dots};background-color:#141414;flex:1;display:flex;align-items:center">${miniGraph(g, 340, 104, lb)}</div><div class="row"><b class="grow ell t14">${n}</b>${sch ? badge(sch, "", "clock") : i >= 4 ? badge("Template", "acc") : ""}</div><span class="t12 mut ell">${s}</span><div class="row"><span class="t12 dim grow">${last ? `Last run ${last}` : `${c} steps · not run yet`}</span>${btn(i >= 4 ? "Use template" : "Edit", { xs: true, ghost: true })}${btn("Run now", { xs: true, icon: "play" })}</div></div>`).join(""),
        };
      },

      // 5. Inspector (workflow canvas)
      5: () => ({
        bar: `${input("Release notes team", { style: "width:260px;height:32px;font-weight:600" })}${btn("Step", { sm: true, icon: "plus" })}${btn("Save", { sm: true, icon: "check" })}${btn("Delete", { sm: true, ghost: true, icon: "trash" })}<span class="sp"></span><span class="t12 mut">Autonomy</span>${select("Automatic within limits", { sm: true })}${btn("", { sm: true, ghost: true, icon: "zoomout" })}<span class="t12 mut">100%</span>${btn("", { sm: true, ghost: true, icon: "zoomin" })}`,
        mainStyle: `${dots};background-color:#0f0f0f;position:relative;align-items:center;justify-content:center`,
        main: `<div style="transform:scale(1.18);margin-top:-60px">${graph(WF, { w: 800, h: 340, sel: "b" })}</div>
          <div class="row t12 mut" style="position:absolute;left:24px;bottom:20px;gap:8px">${I("info", 13)}Drag a box to move it; drag from its right dot to another box's left dot to connect them. Click a connection and press Delete to remove it.</div>
          <div class="k-card" style="position:absolute;right:24px;bottom:56px;width:250px;padding:12px;display:flex;flex-direction:column;gap:6px"><span class="k-cap">Last run · Nov 28</span><div class="row t12"><span class="grow mut">4 steps</span><span>${badge("Completed", "ok")}</span></div><div class="row t12"><span class="grow mut">Tokens</span><b>41k</b></div><div class="row t12"><span class="grow mut">Time</span><b>6 min 12 s</b></div></div>`,
        insp: `<div class="l5-ih"><div class="row"><b class="t14 grow">Step</b>${badge("2 of 4")}</div></div>
          <div class="l5-is">${field("Role", select("Writer", { full: true, icon: "edit" }))}${field("Instructions", area("Write a clear, well-structured result from the earlier steps' material. Use short sections and plain words.", { h: 96, style: "font-size:12.5px" }))}${field("Model", select("Claude Sonnet 5.5", { full: true, pv: "claude" }))}<span class="t11 dim">Builds on: Researcher. Feeds: Reviewer.</span></div>
          <div class="l5-is"><span class="k-cap">Run</span>${field("What should the team work on?", area("Release notes for 5.11 from the roadmap and this week's commits.", { h: 60, style: "font-size:12.5px" }))}<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field("Default model", select("Opus 5.5", { full: true, sm: true, pv: "claude" }))}${field("Project", select("Omnex", { full: true, sm: true }))}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${field("Schedule", input("4:00 PM", { icon: "clock", style: "height:28px" }))}${field("Days", select("Fridays", { full: true, sm: true }))}</div></div>
          <div class="l5-is"><span class="k-cap">Order</span>${WF.nodes.map((n, i) => `<div class="row t12" style="gap:10px"><span class="k-ib sm" style="width:20px;height:20px;font-size:11px;${i === 1 ? "background:var(--accent-deep);color:var(--accent-soft)" : ""}">${i + 1}</span><span class="grow ${i === 1 ? "" : "mut"}">${n.t}</span><span class="dim">${n.m}</span></div>`).join("")}</div>
          <div class="l5-is">${btn("Run now", { pri: true, icon: "play", style: "justify-content:center" })}<span class="t11 dim">Save to schedule it on this computer or start it from the phone (Omnex Mobile → PC → Workflows). <span class="k-link">See the queue</span></span></div>`,
      }),

      // 6. Columns
      6: () => {
        const kc = (x, extra = "") => `<div class="l6-k"><div class="row" style="gap:8px;align-items:flex-start">${pvSm(x.pv)}<span class="t grow">${x.t}</span></div><div class="f">${x.m} · ${x.p}</div><div class="row t12 mut" style="gap:6px">${I(x.s === "completed" ? "checkc" : x.s === "waiting" ? "clock" : x.s === "blocked" ? "alert" : "clock", 13)}<span class="ell">${x.when}</span></div>${extra}</div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Automation</span><span class="k-sub">The queue by state. Tasks run one at a time per AI and wait through usage limits.</span></div>`,
          right: hub(0) + btn("Emergency stop", { danger: true, icon: "stop" }) + btn("New task", { icon: "plus", pri: true }),
          cols: [
            { title: "Queued", n: 4, lead: K.dot("off"), cards: [T[4], T[5], T[6]].map((x) => kc(x, `<div class="row">${badge(x.pr)}<span class="sp"></span>${btn("Pause", { xs: true, ghost: true })}</div>`)).join("") + kc(T[7], `<div class="row">${badge("dry run")}<span class="sp"></span>${btn("Run for real", { xs: true, ghost: true })}</div>`), add: "New task" },
            { title: "Running", n: 2, lead: K.dot("run"), cards: kc(T[0], `${meter(62, "acc")}<div class="row t11 dim"><span class="grow">Autopilot step 5 of 9</span><span>12.4k tokens</span></div>`) + kc(T[1], `${meter(35, "acc")}<div class="row t11 dim"><span class="grow">Attempt 1</span><span>6.1k tokens</span></div>`) + `<div class="l6-k" style="background:transparent;border-style:dashed"><div class="row" style="gap:8px">${I("auto", 14, "mut")}<span class="t grow">Autopilot: 5.11 roadmap</span></div><div class="col" style="gap:7px">${STEPS.slice(4, 8).map(([t, d]) => `<div class="row t12" style="gap:8px">${stepI(d)}<span class="${d === 2 ? "" : "mut"}">${t}</span></div>`).join("")}</div><div class="row">${btn("Pause", { xs: true, icon: "pause" })}${btn("Stop", { xs: true, ghost: true })}</div></div>` },
            { title: "Waiting for reset", n: 1, lead: K.dot("need"), cards: kc(T[3], `<div class="row t12" style="gap:8px"><b style="font-size:20px;letter-spacing:-.02em">1h 29m</b><span class="mut">until ChatGPT resets</span></div>${btn("View queue", { xs: true, ghost: true, style: "align-self:flex-start" })}`) + `<div class="col" style="gap:12px;padding:6px 4px">${K.mrow("ChatGPT 5-hour", 100, "Resets 4:10 PM")}${K.mrow("ChatGPT weekly", 48, "Resets Mon 9:00 AM")}<p class="t12 dim" style="line-height:1.5">Tasks continue by themselves after the reset, one at a time.</p></div>` },
            { title: "Needs you", n: 1, lead: K.dot("need"), cards: kc(T[2], `<div class="mono" style="background:#14120d;border:1px solid #2e281b;border-radius:8px;padding:8px 10px;color:#e8dcc2;line-height:1.5;font-size:11px">Split BudgetCharts.tsx into a chart per card…</div><div class="row">${btn("Approve & send", { xs: true, icon: "check" })}${btn("Cancel", { xs: true, ghost: true })}</div>`) + kc(T[9], `<div class="row">${badge("Failed", "bad")}<span class="sp"></span>${btn("Retry", { xs: true })}</div>`) },
            { title: "Done today", n: 14, lead: K.dot("acc"), cards: [T[8], T[11], T[13], T[10], { t: "Summarize the #releases Slack thread", pv: "gemini", m: "Gemini 3 Flash", p: "Omnex", s: "completed", when: "Done 9:40 AM", tok: "4.6k" }].map((x) => kc(x, `<div class="row t11 dim"><span class="grow">${x.tok} tokens</span>${btn("Run again", { xs: true, ghost: true })}</div>`)).join("") },
          ],
        };
      },

      // 7. Table first
      7: () => {
        const sel = [4, 5, 6];
        const rows = T.slice(0, 13).map((x, i) => ({ sel: sel.includes(i), c: [check(sel.includes(i)), `<span class="row" style="gap:8px"><b class="ell">${x.t}</b>${x.auto ? badge("Autopilot", "acc") : ""}${x.dry ? badge("dry run") : ""}</span>`, badge(ST[x.s][0], ST[x.s][1]), `<span class="row" style="gap:8px">${pvSm(x.pv)}<span class="ell">${x.m}</span></span>`, x.p, x.pr, `<span class="t12 mut">${x.when}</span>`, x.tok, String(x.att)] }));
        return {
          head: `<span class="k-h2">Tasks</span>${badge("14", "solid")}${hub(0)}`,
          right: search("Filter tasks", { w: 240 }) + btn("New task", { icon: "plus", pri: true }),
          chips: chip("All states", { caret: true }) + chip("Not finished", { on: true, x: true }) + chip("Any AI", { caret: true }) + chip("Any project", { caret: true }) + chip("Repeats", {}) + chip("Dry run", {}) + `<span class="sp"></span><span class="t12 mut">2 running · 3 queued · 1 waiting · 1 needs attention</span>`,
          bulk: `${check(true)}<b>3 selected</b>${btn("Pause", { sm: true, icon: "pause" })}${btn("Resume", { sm: true, icon: "play" })}${btn("Move up", { sm: true, icon: "up" })}${btn("Cancel", { sm: true, danger: true, icon: "x" })}<span class="sp"></span>${btn("Clear selection", { sm: true, ghost: true })}`,
          table: table([{ h: check(false, true), w: "44px" }, { h: "Task" }, { h: "State", w: "170px" }, { h: "AI", w: "190px" }, { h: "Project", w: "130px" }, { h: "Priority", w: "84px" }, { h: "Next or last", w: "200px" }, { h: "Tokens", w: "76px", num: true }, { h: "Tries", w: "60px", num: true }], rows, { cls: "roomy" }),
          foot: `<span class="grow">13 of 14 tasks · finished tasks older than a week are hidden</span>${btn("Emergency stop", { sm: true, danger: true, icon: "stop" })}`,
        };
      },

      // 8. Focus (new task)
      8: () => ({
        top: `${btn("", { icon: "back", ghost: true })}<span class="k-crumb">Automation<span class="sl">/</span>Queue<span class="sl">/</span><b>New task</b></span><span class="sp"></span><span class="row t12 mut" style="gap:8px">${K.dot("run")}Worker healthy</span>`,
        style: "width:700px;padding-top:24px;gap:18px",
        body: `<div class="col" style="gap:6px"><span style="font-size:28px;font-weight:700;letter-spacing:-.02em">New task</span><span class="t13 mut">Queue a prompt for any AI. It waits through usage limits, retries and can check its own answer.</span></div>
          ${field("Title (optional)", input("Summarize this week's RovePlay feedback"))}
          ${field("Prompt", area("Read the tester notes in the RovePlay project and summarize them in five bullet points: what testers love, what confuses them, and the three fixes that would help most. End with one line on what to test next week.", { h: 112, style: "font-size:13.5px" }))}
          <div style="display:grid;grid-template-columns:1.3fr 1fr;gap:12px">${field("AI", select("GPT-5.5 · ChatGPT Plus", { full: true, pv: "chatgpt" }))}${field("Project", select("RovePlay", { full: true, icon: "projects" }))}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">${field("Start", input("Now", { icon: "clock" }))}${field("Repeat", select("Every week", { full: true }))}${field("After task", select("(none)", { full: true }))}</div>
          <div class="k-card" style="display:flex;flex-direction:column;gap:12px"><div class="row"><b class="grow">Verification and limits</b>${I("chevU", 14, "mut")}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">${field("", input("Answer must contain… “Next week”"))}${field("", input("…or match regex", { ph: true, mono: true }))}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">${field("Priority", select("Normal", { full: true }))}${field("Cost cap for this task", input("$1.50", { icon: "dollar" }))}</div>${field("Files that must exist and be updated after the task starts (one per line)", area("docs/feedback/week-49.md", { h: 44, style: "font-family:Cascadia Mono,Consolas,monospace;font-size:12px" }))}<div class="row t13" style="gap:24px"><span class="row" style="gap:8px">${toggle(true)}Continue replies cut off at the length limit</span><span class="row" style="gap:8px">${toggle(false)}Ask me before sending</span></div></div>`,
        fab: `<span class="tb">${K.toggle(false)}<span style="margin-left:4px">Dry run</span></span><span class="sep"></span><span class="tb" style="color:var(--dim)">Waits for ChatGPT · back at 4:10 PM</span><span class="sep"></span>${btn("Cancel", { ghost: true })}${btn("Queue task", { pri: true, icon: "plus" })}`,
      }),

      // 9. Timeline
      9: () => {
        const ev = (tm, dotc, ico, t, s, extra = "") => `<div class="k-ev"><span class="tm">${tm}</span><span class="ln"><i class="${dotc}"></i></span><div class="bd"><div class="bx">${ib(ico, "sm", 14)}<div class="grow" style="min-width:0"><div class="t">${t}</div><div class="s">${s}</div>${extra}</div></div></div></div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Live activity</span><span class="k-sub">Everything the worker did, newest first.</span></div>`,
          right: hub(0) + seg(["All", "Started", "Waited", "Failed", "Approvals"], 0) + btn("New task", { icon: "plus", pri: true }),
          feed: `<div class="k-day">Today<span class="n">Fri, Dec 5</span></div>
            ${ev("2:41 PM", "acc", "auto", "Autopilot started step 5: Weekly report email (N162)", "5.11 roadmap · Claude Opus 5.5 · Omnex", `<div class="row" style="gap:8px;margin-top:8px">${meter(48, "acc", "grow")}<span class="t11 dim">4 of 9 done</span></div>`)}
            ${ev("2:38 PM", "ok", "checkc", "Completed: Write tests for the sync watchdog", "Verified: answer contained “watchdog” · 18.4k tokens · 1 attempt")}
            ${ev("2:15 PM", "warn", "clock", "Waiting: ChatGPT is out of usage", "Summarize RovePlay tester feedback resumes at 4:10 PM, using the reset time ChatGPT reported")}
            ${ev("1:02 PM", "warn", "alert", "Needs approval: Refactor budget charts", "Changes files in NestEgg Finance", `<div class="row" style="margin-top:8px">${btn("Approve & send", { xs: true, icon: "check" })}${btn("Open task", { xs: true, ghost: true })}</div>`)}
            ${ev("11:47 AM", "bad", "xc", "Failed: Check broken links in the docs", "Timed out after 3 attempts · Gemini 3 Flash", `<div class="row" style="margin-top:8px">${btn("Retry", { xs: true })}${btn("Mark done", { xs: true, ghost: true })}</div>`)}
            ${ev("8:01 AM", "ok", "clock", "Scheduled prompt answered: Morning brief", "Claude Sonnet 5.5 · the answer is in its own chat")}
            <div class="k-day" style="margin-top:12px">Yesterday<span class="n">Thu, Dec 4</span></div>
            ${ev("6:00 PM", "ok", "flow", "Workflow finished: Code review", "3 steps · 26k tokens · 4 min 40 s")}
            ${ev("3:40 PM", "warn", "clock", "Waiting: ChatGPT is out of usage", "2 tasks waited and finished after the 8:10 PM reset")}
            ${ev("10:15 AM", "acc", "auto", "Autopilot wrote progress report 1", "3 updates done, where it stopped and the updated plan · saved to the project")}`,
          rail: cal({ ev: { 1: true, 2: true, 3: "w", 4: true, 5: "a" } }) +
            `<div class="col" style="gap:10px"><span class="k-cap">Show</span>${[["Started and finished", 31, true], ["Waited for a reset", 4, true], ["Failed and retried", 2, true], ["Approvals", 1, true], ["Scheduled runs", 6, false]].map(([t, n, on]) => `<div class="row t13">${check(on)}<span class="grow">${t}</span><span class="dim t12">${n}</span></div>`).join("")}</div>` +
            `<div class="col" style="gap:10px"><span class="k-cap">Worker</span><div class="row t12">${K.dot("run")}<span class="grow">Heartbeat 2 s ago</span></div><div class="row t12"><span class="grow mut">Automation on</span>${toggle(true)}</div>${btn("Emergency stop", { sm: true, danger: true, icon: "stop", style: "justify-content:center;margin-top:4px" })}</div>`,
        };
      },

      // 10. Workspace (Schedules)
      10: () => {
        const sp = (on, n, w, m, last, sel) => `<div class="row" style="gap:12px;padding:14px 16px;border:1px solid ${sel ? "#47387a" : "var(--line)"};background:${sel ? "#1b1924" : "var(--surface)"};border-radius:10px">${check(on)}<div class="grow" style="min-width:0"><b>${n}</b><div class="t12 mut" style="margin-top:2px">${w} · ${m}${last ? ` · last ${last}` : ""}</div></div>${btn("Run now", { xs: true })}${btn("Open chat", { xs: true, ghost: true })}${btn("", { xs: true, ghost: true, icon: "x" })}</div>`;
        return {
          top: `<span class="k-crumb">${I("auto", 14)}Automation<span class="sl">/</span><b>Schedules</b></span><span class="sp"></span>${hub(2)}${btn("Emergency stop", { sm: true, danger: true, icon: "stop" })}`,
          tree: `<div class="tr-g">Queue</div>${[["play", "Running", 2], ["clock", "Queued", 3], ["refresh", "Waiting for reset", 1], ["alert", "Needs you", 1], ["checkc", "Done today", 14]].map(([ic, t, n]) => `<div class="tr-i">${I(ic, 14)}<span>${t}</span><span class="n">${n}</span></div>`).join("")}
            <div class="tr-g">Autopilot</div><div class="tr-i">${I("auto", 14)}<span>5.11 roadmap</span><span class="n">4/9</span></div>
            <div class="tr-g">Workflows</div>${["Release notes team", "Research brief", "Code review", "Store listing translator"].map((t) => `<div class="tr-i">${I("flow", 14)}<span>${t}</span></div>`).join("")}
            <div class="tr-g">Schedules</div>${[["Morning brief", 1], ["Weekly usage report", 0], ["Inbox summary", 0], ["Weekly chat export", 0]].map(([t, on]) => `<div class="tr-i ${on ? "on" : ""}">${I("clock", 14)}<span>${t}</span></div>`).join("")}`,
          main: `<div class="col" style="padding:24px 28px;gap:20px;overflow:hidden">
            <div class="col" style="gap:12px"><div class="row"><b class="t15 grow">Scheduled prompts</b><span class="t12 dim">Omnex must be running; it catches up within 6 hours</span></div>
              ${sp(true, "Morning brief", "Weekdays at 8:00 AM", "Claude Sonnet 5.5", "today 8:01 AM", true)}${sp(true, "Weekly usage report", "Every Friday at 5:00 PM", "Claude Opus 5.5", "Nov 28")}${sp(false, "Inbox summary", "Every day at 6:30 PM", "GPT-5.5", "")}
              <div class="k-card col" style="gap:10px;border-style:dashed;background:transparent"><div class="row" style="gap:8px">${input("Name: Friday wrap-up", { style: "width:200px" })}${select("Once a week", { sm: true })}${select("Friday", { sm: true })}${input("4:30 PM", { icon: "clock", style: "width:110px;height:28px" })}${select("Sonnet 5.5", { sm: true, pv: "claude" })}</div>${area("What did I finish this week, what is still open, and what should I start with on Monday?", { h: 52, style: "font-size:12.5px" })}<div class="row">${btn("Add scheduled prompt", { sm: true, pri: true, icon: "plus" })}</div></div></div>
            <div class="col" style="gap:12px"><b class="t15">Scheduled exports</b><div class="row" style="gap:12px;padding:12px 16px;border:1px solid var(--line);background:var(--surface);border-radius:10px">${check(true)}<span class="grow mono">C:\\Users\\Alex\\Documents\\Omnex chats <span class="mut">· every Friday at 6:00 PM</span></span>${btn("Export now", { xs: true })}${btn("", { xs: true, ghost: true, icon: "x" })}</div><span class="t12 dim">Every chat saved as a Markdown file (one per chat, kept up to date).</span></div>
            <div class="col" style="gap:10px"><b class="t15">Prompt library in Claude Code and Codex</b><div class="row"><span class="t12 mut grow" style="line-height:1.5">Your prompt templates become commands: type /template-name in Claude Code or Codex.</span>${btn("Update CLI commands", { sm: true, icon: "refresh" })}</div></div>
            <div class="col" style="gap:10px"><b class="t15">Recent runs</b><div class="k-card" style="padding:0;overflow:hidden">${table([{ h: "Schedule" }, { h: "Ran", w: "150px" }, { h: "Result", w: "200px" }, { h: "Status", w: "110px" }], [{ c: ["Morning brief", "Today 8:01 AM", "2.2k tokens", badge("Delivered", "ok")] }, { c: ["Weekly chat export", "Nov 28, 6:00 PM", "212 chats saved", badge("Done", "ok")] }, { c: ["Weekly usage report", "Nov 28, 5:02 PM", "9.8k tokens", badge("Delivered", "ok")] }], { cls: "compact" })}</div></div></div>`,
          preview: `<div class="l10-ph"><b class="grow">Last answer</b><span class="t12 dim">Today 8:01 AM</span></div>
            <div class="col" style="padding:16px;gap:14px;flex:1;overflow:hidden">
              <div class="row" style="gap:8px">${pvSm("claude")}<b class="grow">Morning brief</b>${badge("Delivered", "ok")}</div>
              <div style="align-self:flex-end;background:var(--surface2);border:1px solid var(--line);border-radius:12px;padding:8px 12px;font-size:12.5px;max-width:260px">Give me a short plan for today.</div>
              <div class="col t13" style="gap:8px;line-height:1.6;color:#dcdcdc"><p>Good morning, Alex. Here is a plan for Friday:</p><p>1. <b>Approve the budget charts task</b>; it has waited since yesterday.</p><p>2. <b>Review the 5.11 release notes draft</b> once Autopilot finishes the report email.</p><p>3. <b>RovePlay feedback</b> resumes at 4:10 PM when ChatGPT resets.</p><p class="mut">Weather is clear until 5 PM if you want a lunchtime walk.</p></div>
              <div class="col" style="gap:8px;border-top:1px solid var(--line);padding-top:14px"><span class="k-cap">Earlier answers</span>${[["Thu, Dec 4", "Start with the 5.10.1 release checklist…"], ["Wed, Dec 3", "Two quiet blocks today; use the first for the PR…"], ["Tue, Dec 2", "Finish the Mac signing script before lunch…"]].map(([d, t]) => `<div class="col t12" style="gap:2px"><span class="dim t11">${d}</span><span class="mut ell">${t}</span></div>`).join("")}</div><span class="sp"></span>${kv([["Chat", "Morning brief · Dec 5"], ["Tokens", "2.2k"], ["Notice", "Sent to Desktop PC and Phone"]])}${btn("Open chat", { sm: true, icon: "chat", style: "justify-content:center" })}</div>`,
        };
      },
    },
  };
})();
