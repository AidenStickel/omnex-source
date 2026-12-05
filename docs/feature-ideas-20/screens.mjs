// The 20 screens: each idea built into a real Omnex page (see shell.mjs). Mock data only (profile "Alex").
// Projects in the mock data: Omnex (this app), RovePlay (a TypeScript browser game), Pixel Garden (a Godot
// phone game), NestEgg Finance (a budget app), omnex-source.
import { I, esc, dot, doc, splitSide, splitShell, chatList, codeList, codeHeader, chatHeader, composer, classicShell, phone, LOGO } from "./shell.mjs";

const SPLIT = "look7 sw-icons env-split pk-topbar menu10";
const u = (t, extra = "") => `<div class="msg u"><div style="display:flex;flex-direction:column;align-items:flex-end;max-width:540px"><span class="bub">${t}</span>${extra}</div></div>`;
const todos = (title, items) => `<div class="todos"><div class="th">${I("list", 13)}${title}</div>${items.map(([s, t]) => `<div class="todo ${s}">${s === "done" ? `<span class="ok-t">${I("check", 13)}</span>` : s === "now" ? `<span class="spin"></span>` : `<span class="dim-t">${I("chevR", 13)}</span>`}${t}</div>`).join("")}</div>`;
const sys = (t) => `<div class="sysrow"><span class="ln3"></span>${t}<span class="ln3"></span></div>`;
const a = (h) => `<div class="msg a">${h}</div>`;
const tool = (ic, verb, code, right = "") => `<div class="tool">${I(ic, 13)}${verb} <code>${code}</code>${right}</div>`;
const add = (n, d) => `<span class="add">+${n}</span>${d ? `<span class="del">−${d}</span>` : ""}`;
const ovl = `<span class="ovl">${I("overlap", 14)}</span>`;
const pane = (title, right, body, foot = "", cls = "") => `<aside class="xpane ${cls}"><div class="xp-h"><b>${title}</b>${right}<span class="sp"></span><button class="ib sm">${I("x", 14)}</button></div><div class="xp-b">${body}</div>${foot ? `<div class="xp-f">${foot}</div>` : ""}</aside>`;
const ck = (s) => (s === "ok" ? `<span class="ok-t">${I("check", 14)}</span>` : s === "bad" ? `<span class="bad-t">${I("x", 14)}</span>` : s === "warn" ? `<span class="warn-t">${I("warn", 14)}</span>` : `<span class="dim-t">${I("history", 14)}</span>`);

// ------------------------------------------------------------------ 1. Answer Checks
function answerChecks() {
  const css = `
  .flag{background:#2b2214;color:#f1c36b;border-bottom:2px dotted var(--warn);padding:0 3px;border-radius:3px;font-weight:600}
  .tcell{position:relative}
  .deadlink{color:#e98b8b;text-decoration:line-through;text-decoration-color:#e06666}
  .msg a.l{color:#8fb3e6;text-decoration:none}
  .checks{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0 2px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
  .ck-h{display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:12.5px;margin-right:4px}
  .ck-h small{font-weight:400;color:var(--dim)}
  .ckc{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border-radius:99px;font-size:11.5px;border:1px solid var(--line2)}
  .ckc.bad{color:#f0a0a0;border-color:#4d2626;background:#1f1414}.ckc.ok{color:var(--ok);border-color:#2c4034}
  .pop1{left:calc(100% + 18px);top:-58px;width:258px;font-size:12.5px;line-height:1.45;text-align:left;font-variant-numeric:normal}
  .pop1 .t{font-weight:600;display:flex;align-items:center;gap:6px;margin-bottom:4px}
  .pop1 .eq{font-family:"Cascadia Mono",Consolas,monospace;background:#101010;border:1px solid var(--line);border-radius:6px;padding:6px 8px;margin:6px 0}
  .pop1::before{content:"";position:absolute;left:-6px;top:66px;width:10px;height:10px;background:var(--pop);border-left:1px solid var(--line2);border-bottom:1px solid var(--line2);transform:rotate(45deg)}
  .fups{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap}.fups span{font-size:12px;color:var(--muted);border:1px solid var(--line2);border-radius:99px;padding:4px 11px}
  .lk{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;color:#f0a0a0;border:1px solid #4d2626;border-radius:4px;padding:0 5px;margin-left:4px}`;
  const side = splitSide({ page: "chat", list: chatList("Ollama vs API cost") });
  const main = `<main class="main">${chatHeader("Ollama vs API cost")}<div class="tx">
  ${u("What GPU do I need to run an 8B model at a good speed?")}
  ${a(`<p>Any card with 8 GB of VRAM runs an 8B model at 4-bit fully on the GPU. An RTX 4070 gives about 60 tokens a second, which feels instant in chat.</p>`)}
  ${u("Is running Llama on my PC cheaper than the API for about 2M tokens a month? Show the math.")}
  ${a(`<p>Here is a rough monthly comparison for 2M tokens: 1.6M in and 0.4M out.</p>
  <table class="mdtbl"><tr><th>Item</th><th class="n">On your PC</th><th class="n">API</th></tr>
  <tr><td>Electricity: 30 h at 350 W, $0.17 per kWh</td><td class="n">$1.79</td><td class="n">–</td></tr>
  <tr><td>Input: 1.6M tokens at $3 per 1M</td><td class="n">–</td><td class="n">$4.80</td></tr>
  <tr><td>Output: 0.4M tokens at $15 per 1M</td><td class="n">–</td><td class="n">$6.00</td></tr>
  <tr><td><b>Total per month</b></td><td class="n"><b>$1.79</b></td><td class="n tcell"><span class="flag">$11.80</span>
    <div class="popc pop1"><div class="t"><span class="warn-t">${I("warn", 14)}</span>This sum is off</div>Recomputed on this PC:<div class="eq">$4.80 + $6.00 = <b class="ok-t">$10.80</b></div>The answer says $11.80. The other rows check out.<div class="btns" style="margin-top:8px"><button class="btn sm pri">Ask Claude to fix it</button><button class="btn sm ghost">Ignore</button></div></div></td></tr></table>
  <p>Your PC wins by about $10 a month. To watch GPU use while a model runs:</p>
  <div class="codeb"><div class="cb-h"><span>PowerShell</span><span>Copy</span></div><pre>Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage'</pre></div>
  <p>Sources: <a class="l">ollama.com/download</a>, <a class="l">anthropic.com/pricing</a>, <a class="deadlink">llama-cost-calc.io/gpu</a><span class="lk">${I("x", 10)}does not open</span></p>
  <div class="checks"><span class="ck-h">${I("check", 14)}Checks <small>on this PC, no AI</small></span><span class="ckc bad">${I("x", 11)}1 sum is off</span><span class="ckc bad">${I("x", 11)}1 dead link</span><span class="ckc ok">${I("check", 11)}2 links open</span><span class="ckc ok">${I("check", 11)}Code parses</span><span class="ckc ok">${I("check", 11)}Units match</span></div>
  <div class="fups"><span>Add the price of the GPU</span><span>Compare with a ChatGPT plan</span><span>Show a year instead of a month</span></div>`)}
  </div>${composer()}</main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 2. Answer Recheck
function answerRecheck() {
  const css = `
  .rk-grid{display:grid;grid-template-columns:78px 150px 1fr 70px;gap:0;font-size:12.5px;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#141414}
  .rk-grid>div{padding:7px 10px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:6px}
  .rk-grid>div:nth-last-child(-n+4){border-bottom:0}
  .rk-grid .k{font-weight:600}
  .old{color:var(--dim);text-decoration:line-through}
  .rk-grid .rsrc{color:var(--dim);font-size:11.5px;justify-content:flex-end}
  .tgl2{font-size:12px}
  .newv{border:1px dashed #3b2f5c;border-radius:8px;padding:9px 12px;background:#141118}
  .newv .nvh{font-size:11.5px;color:var(--accent-soft);font-weight:600;margin-bottom:4px}
  .newv p{color:#d6d6d6;font-size:12.5px;margin:0 0 4px}
  .newv mark{background:#2b2240;color:#e4dafc;border-radius:3px;padding:0 3px}`;
  const side = splitSide({ page: "chat", list: chatList("Local models for 12 GB VRAM") });
  const main = `<main class="main">${chatHeader("Local models for 12 GB VRAM", "Claude · Opus 5.5", `<span class="chip ghost amber">${I("history", 12)}Answered Sep 2 · 94 days ago</span>`)}<div class="tx">
  ${u("Which local models run well on a 12 GB graphics card? Use current sources.")}
  ${a(`<p>On 12 GB of VRAM, 7B to 14B models at 4-bit run fully on the GPU.<sup class="cite">1</sup> Ollama starts them with a 2,048-token context unless you raise it.<sup class="cite">2</sup> Leave about 1.5 GB free for the context cache.<sup class="cite">3</sup></p>
  <p>Good picks: an 8B model at Q8 for speed, or a 14B model at Q4 for quality.<sup class="cite">4</sup></p>
  <div class="srcs"><div class="srcc"><b>1 · Model library</b><small>ollama.com</small></div><div class="srcc"><b>2 · Ollama FAQ</b><small>github.com</small></div><div class="srcc gone"><b>3 · VRAM guide thread</b><small>reddit.com</small></div><div class="srcc"><b>4 · GGUF quant table</b><small>huggingface.co</small></div></div>
  <div class="meta">Sep 2, 2026 · web research · 4 sources</div>
  <div class="note-card acc"><div class="hd"><span class="acc-t">${I("refresh", 15)}</span>Rechecked today: 2 changes, 1 source gone<span class="sp"></span><span class="dim-t" style="font-weight:400;font-size:12px">Dec 5, 2026 · 6 fresh sources</span></div>
    <div class="rk-grid">
      <div class="k warn-t">Changed</div><div>Starting context</div><div><span class="old">2,048 tokens</span>${I("chevR", 12)}<b>4,096 tokens</b></div><div class="rsrc">source 2</div>
      <div class="k warn-t">Changed</div><div>Quality pick</div><div><span class="old">14B at Q4</span>${I("chevR", 12)}<b>12B at Q5 now fits with a longer context</b></div><div class="rsrc">source 4</div>
      <div class="k bad-t">Gone</div><div>Source 3</div><div>The thread was removed. The page returns 404.</div><div class="rsrc">–</div>
      <div class="k ok-t">Same</div><div>VRAM rule</div><div>7B to 14B at 4-bit still fits fully on the GPU.</div><div class="rsrc">source 1</div>
    </div>
    <div class="srcs" style="margin:0"><div class="srcc"><b>1 · Model library</b><small>ollama.com</small></div><div class="srcc"><b>2 · Ollama FAQ</b><small>github.com · updated Nov 2</small></div><div class="srcc"><b>4 · GGUF quant table</b><small>huggingface.co · updated</small></div><div class="srcc"><b>5 · VRAM calculator</b><small>new source</small></div></div>
    <div class="newv"><div class="nvh">New version, ready to save</div><p>On 12 GB of VRAM, 7B to 14B models at 4-bit run fully on the GPU.<sup class="cite">1</sup> Ollama starts them with a <mark>4,096-token</mark> context unless you raise it.<sup class="cite">2</sup> Leave about 1.5 GB free for the context cache.<sup class="cite">5</sup></p><p>Good picks: an 8B model at Q8 for speed, or <mark>a 12B model at Q5</mark> for quality with room for a longer context.<sup class="cite">4</sup></p></div>
    <div class="btns"><button class="btn sm pri">Save as a new version (2/2)</button><button class="btn sm ghost">Keep the old answer</button><span class="sp"></span><span class="tgl2 on"><i></i>Recheck every 3 months</span></div></div>`)}
  </div>${composer()}</main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 3. Loose Ends
function looseEnds() {
  const css = `
  .le{display:flex;gap:18px;min-height:0;flex:1}
  .le-l{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
  .le-r{width:300px;flex:none;display:flex;flex-direction:column;gap:12px}
  .seg3{display:inline-flex;border:1px solid #2f2f2f;border-radius:4px;padding:2px;background:#121212}
  .seg3 span{padding:4px 10px;border-radius:3px;font-size:12.5px;color:#9a9a9a}.seg3 span.on{background:#262626;color:#fff}
  .seg3 em{font-style:normal;color:var(--warn);font-weight:600;margin-left:4px}
  .lg{font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:#a3a3a3;font-weight:600;padding:10px 2px 4px}
  .lr{display:flex;align-items:center;gap:12px;padding:9px 12px;border:1px solid #262626;border-radius:6px;background:#161616}
  .lr .grow{display:flex;flex-direction:column;gap:2px}
  .lr b{font-size:13px}.lr q,.lr .qs{color:#bdbdbd;font-size:12.5px;quotes:"\\201C" "\\201D";white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .bp{display:flex;align-items:center;gap:8px;font-size:12.5px;color:#cfcfcf}.bp .bb{flex:1;height:6px;border-radius:4px;background:#232323;overflow:hidden}.bp .bb i{display:block;height:100%;background:#8b5cf6}.bp b{width:14px;text-align:right}
  .lr small{color:var(--dim);font-size:11.5px}
  .lr .x{color:#666}
  .rule{display:flex;gap:8px;font-size:12.5px;color:#bdbdbd;align-items:flex-start}.rule .i{color:var(--accent-soft);margin-top:2px}
  .big{font-size:30px;font-weight:700;line-height:1}`;
  const row = (av, t, q, meta, btn, quote = true) => `<div class="lr">${av}<div class="grow"><b>${t}</b>${quote ? `<q>${q}</q>` : `<span class="qs">${q}</span>`}<small>${meta}</small></div><button class="cbtn sm">${btn}</button><span class="x">${I("x", 14)}</span></div>`;
  const body = `<div class="pg-h"><h1>History</h1><span class="sp"></span><div class="cin" style="width:360px">${I("search", 14)}Search every chat from every AI</div></div>
  <div style="display:flex;gap:8px;align-items:center"><span class="sel">All AIs${I("chevD", 13)}</span><span class="sel">All accounts${I("chevD", 13)}</span><span class="sel">All projects${I("chevD", 13)}</span><span class="sp"></span><div class="seg3"><span>All 214</span><span class="on">Loose ends<em>7</em></span><span>Archived 38</span></div></div>
  <div class="le"><div class="le-l">
    <div class="lg">The AI asked you something · 2</div>
    ${row(`<span class="av2 gpt">G</span>`, "Godot for app development", "Do you want a starter project layout for Godot 4?", "ChatGPT · Pixel Garden · Nov 28 · 7 days ago", "Answer")}
    ${row(`<span class="av2 claude">C</span>`, "Weekly usage report", "Should the report include API spending as well?", "Claude · Dec 1 · 4 days ago", "Answer")}
    <div class="lg">Plan waiting for your OK · 1</div>
    ${row(`<span class="av2 cc">CC</span>`, "RovePlay save slots", "Plan: 6 steps, from the slot picker to backups of the last good save", "Claude Code · RovePlay · Dec 3 · 2 days ago", "Open plan", false)}
    <div class="lg">Finished, never merged · 2</div>
    ${row(`<span class="av2 cc">CC</span>`, "Phone AI download screen", "4 files changed in its worktree · +212 −18", "Claude Code · Omnex · finished Dec 3", "Review", false)}
    ${row(`<span class="av2 cx">Cx</span>`, "Budget charts and goals", "Kept as branch nest/budget-charts, never merged", "Codex · NestEgg Finance · Nov 26 · 9 days ago", "Review", false)}
    <div class="lg">Research stopped partway · 1</div>
    ${row(`<span class="av2 claude">C</span>`, "Best budget GPUs for local AI", "Deep research stopped at step 3 of 6 when the Claude window ran out", "Claude · Nov 29 · 6 days ago", "Continue", false)}
    <div class="lg">Draft never sent · 1</div>
    ${row(`<span class="av2 claude">C</span>`, "Git command not recognized", "Draft: It still says git is not recognized after I restarted the…", "Claude · Nov 27 · 8 days ago", "Finish draft", false)}
  </div>
  <div class="le-r"><div class="sec"><h3>Loose ends</h3><div style="display:flex;gap:28px"><div><div class="big">7</div><small class="dim-t">open</small></div><div><div class="big">9 d</div><small class="dim-t">oldest</small></div><div><div class="big">2</div><small class="dim-t">this week</small></div></div></div>
  <div class="sec"><h3>How Omnex finds them</h3>
    <div class="rule">${I("chat", 14)}The last message is a question from the AI.</div>
    <div class="rule">${I("list", 14)}A plan has no answer.</div>
    <div class="rule">${I("worktree", 14)}A finished session has an unmerged worktree.</div>
    <div class="rule">${I("search", 14)}A research run stopped before its last step.</div>
    <div class="rule">${I("edit", 14)}A draft is older than a day.</div>
    <p>Simple rules on this PC. No AI reads your chats for this list.</p></div>
  <div class="sec"><h3>By project</h3>
    <div class="bp"><span style="width:110px">RovePlay</span><span class="bb"><i style="width:40%"></i></span><b>2</b></div>
    <div class="bp"><span style="width:110px">No project</span><span class="bb"><i style="width:40%"></i></span><b>2</b></div>
    <div class="bp"><span style="width:110px">Omnex</span><span class="bb"><i style="width:20%"></i></span><b>1</b></div>
    <div class="bp"><span style="width:110px">Pixel Garden</span><span class="bb"><i style="width:20%"></i></span><b>1</b></div>
    <div class="bp"><span style="width:110px">NestEgg Finance</span><span class="bb"><i style="width:20%"></i></span><b>1</b></div></div>
  <div class="sec"><h3>Reminder</h3><span class="tgl2 on"><i></i>Show loose ends on Mondays at 9:00</span></div></div></div>`;
  return { bodyClass: "classic", css, body: classicShell("history", { body }) };
}

// ------------------------------------------------------------------ 4. Cite a Chat
function citeAChat() {
  const css = `
  .cl-card.nopad{padding:0;flex-direction:row;gap:0}
  .dl{width:210px;flex:none;border-right:1px solid #262626;padding:14px 10px;display:flex;flex-direction:column;gap:2px}
  .dl .it{padding:7px 10px;border-radius:4px;font-size:13px;color:#cfcfcf;display:flex;flex-direction:column}
  .dl .it small{color:var(--dim);font-size:11px}.dl .it.on{background:#1f1f1f;color:#fff;box-shadow:inset 2px 0 0 var(--accent)}
  .ed{flex:1;min-width:0;display:flex;flex-direction:column}
  .tb{display:flex;align-items:center;gap:4px;padding:8px 14px;border-bottom:1px solid #262626;color:var(--muted);font-size:12.5px}
  .tb .ib{width:28px;height:28px}.tb .vs{width:1px;height:18px;background:#2a2a2a;margin:0 4px}
  .page{padding:22px 54px 0 54px;max-width:820px;font-size:14px;line-height:1.6;color:#dedede;position:relative}
  .page h1{font-size:26px;margin:0 0 2px;font-weight:700;letter-spacing:-.01em}
  .page h2{font-size:15.5px;margin:16px 0 4px;font-weight:600}
  .page p{margin:0 0 8px}
  .cq{border-left:3px solid var(--accent);background:#17141f;border-radius:0 8px 8px 0;padding:9px 14px;margin:6px 0 10px;font-size:13.5px}
  .cq .cqs{display:flex;align-items:center;gap:6px;margin-top:5px;font-size:11.5px;color:var(--muted)}
  .cq .cqs a{color:var(--accent-soft)}
  .cq sup{color:var(--accent-soft);font-weight:700}
  .at{background:#241d38;color:var(--accent-soft);border-radius:4px;padding:0 3px}
  .caret{display:inline-block;width:1.5px;height:17px;background:#fff;vertical-align:-3px;margin-left:1px}
  .mention{left:120px;top:auto;width:470px;padding:6px}
  .mention .q{display:flex;align-items:center;gap:8px;padding:6px 8px 8px;border-bottom:1px solid var(--line);color:var(--muted);font-size:12.5px}
  .mention .cap{padding:8px 8px 3px}
  .mr{display:flex;gap:10px;padding:7px 8px;border-radius:7px;align-items:flex-start}.mr.hl{background:#222}
  .mr .grow{display:flex;flex-direction:column;gap:1px;font-size:12.5px}.mr small{color:var(--dim);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mr q{color:#bdbdbd;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mention .ft{display:flex;gap:12px;padding:6px 8px 2px;border-top:1px solid var(--line);font-size:11px;color:var(--dim)}
  .srail{width:270px;flex:none;border-left:1px solid #262626;padding:16px 14px;display:flex;flex-direction:column;gap:10px}
  .srail h3{margin:0;font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:#a3a3a3}
  .sr{display:flex;gap:9px;padding:8px 10px;border:1px solid #262626;border-radius:6px;background:#161616;align-items:flex-start}
  .sr .n{color:var(--accent-soft);font-weight:700;font-size:12px;width:14px}
  .sr .grow{display:flex;flex-direction:column;gap:1px;font-size:12.5px}.sr small{color:var(--dim);font-size:11px}`;
  const body = `<div class="dl"><div class="cin" style="height:30px;margin-bottom:8px">${I("search", 13)}Search documents</div>
    <div class="it on">Pixel Garden plan<small>Edited 2 min ago</small></div><div class="it">Store description<small>Yesterday</small></div><div class="it">Omnex 5.11 notes<small>Dec 2</small></div><div class="it">Budget review 2026<small>Nov 30</small></div><div class="it">Camping trip<small>Nov 21</small></div></div>
  <div class="ed"><div class="tb"><span class="sel" style="height:28px">Normal text${I("chevD", 12)}</span><span class="vs"></span><button class="ib"><b>B</b></button><button class="ib"><i>I</i></button><button class="ib">${I("list", 15)}</button><button class="ib">${I("link", 15)}</button><button class="ib">${I("quote", 15)}</button><span class="vs"></span><span class="sel" style="height:28px">${I("sparkle", 13)}AI edit${I("chevD", 12)}</span><span class="sp"></span><span class="dim-t">Saved</span><span class="sel" style="height:28px">Export${I("chevD", 12)}</span></div>
  <div class="page"><h1>Pixel Garden plan</h1><div class="dim-t" style="font-size:12px;margin-bottom:8px">Godot 4 phone game · edited 2 minutes ago</div>
  <h2>1. Engine</h2><p>We build Pixel Garden in Godot 4. The short reason is in an earlier chat:</p>
  <div class="cq">“For a small 2D phone game, Godot is the lighter choice: it is free, opens in seconds and exports to Android and iOS.” <sup>1</sup><div class="cqs"><span class="av2 gpt" style="width:16px;height:16px;font-size:9px;border-radius:4px">G</span>ChatGPT · Godot for app development · Nov 28, 2026 · <a>Open chat ↗</a></div></div>
  <h2>2. Save system</h2><p>Three named save slots, stored as JSON. The plan from the save-slot session already covers it:</p>
  <div class="cq">“Write each slot to user://saves/slot_N.json and keep a backup of the last good file.” <sup>2</sup><div class="cqs"><span class="av2 cc" style="width:16px;height:16px;font-size:8px;border-radius:4px">CC</span>Claude Code session · Save slots plan · Dec 3, 2026 · <a>Open session ↗</a></div></div>
  <h2>3. Launch</h2><p>Release order, based on <span class="at">@launch</span><span class="caret"></span></p>
  <div class="popc mention"><div class="q">${I("search", 13)}Cite a chat, session or note: <b style="color:#fff">launch</b></div>
    <div class="cap">Chats</div>
    <div class="mr hl"><span class="av2 claude">C</span><div class="grow"><b>Ask about RovePlay</b><q>Launch on Android first, then iOS after two weeks of crash reports.</q><small>Claude · Nov 30</small></div></div>
    <div class="cap">Sessions and notes</div>
    <div class="mr"><span class="av2 cx">Cx</span><div class="grow"><b>Signed Android release build</b><q>The launch build is signed with the upload key in the vault.</q><small>Codex · Pixel Garden · Nov 20</small></div></div>
    <div class="mr"><span class="av2 note">N</span><div class="grow"><b>Launch week checklist</b><q>Screenshots, store text, a short trailer, a price of $2.99</q><small>Note · synced from Pixel 9</small></div></div>
    <div class="ft"><span>Enter: quote it</span><span>Shift+Enter: link only</span><span>Esc: plain text</span></div></div>
  </div></div>
  <div class="srail"><h3>Sources · 2</h3>
    <div class="sr"><span class="n">1</span><div class="grow"><b>Godot for app development</b><small>ChatGPT · Nov 28 · quoted once</small></div></div>
    <div class="sr"><span class="n">2</span><div class="grow"><b>Save slots plan</b><small>Claude Code · Pixel Garden · Dec 3</small></div></div>
    <p class="dim-t" style="font-size:12px;line-height:1.5;margin:4px 0 0">Every quote keeps a link to its chat. A deleted chat leaves the quote in place and marks the link.</p>
    <p class="dim-t" style="font-size:12px;line-height:1.5;margin:0">Export to Word or PDF lists the sources at the end.</p>
    <h3 style="margin-top:8px">Linked back</h3>
    <div class="sr"><span class="acc-t">${I("link", 13)}</span><div class="grow"><b>Godot for app development</b><small>Shows “Quoted in Pixel Garden plan”</small></div></div>
    <div class="sr"><span class="acc-t">${I("link", 13)}</span><div class="grow"><b>Save slots plan</b><small>Shows “Quoted in Pixel Garden plan”</small></div></div>
    <div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted);margin-top:4px">Quote style<span class="sel" style="height:26px">Card${I("chevD", 12)}</span></div></div>`;
  return { bodyClass: "classic", css, body: classicShell("documents", { tabs: [["docs", "Documents"], ["book", "PDF reader"]], tabOn: "Documents", body, cardCls: "nopad" }) };
}

// ------------------------------------------------------------------ 5. Checklist to Sessions
function checklistToSessions() {
  const css = `
  .cl-card.nopad{padding:0;flex-direction:row;gap:0}
  .nl{width:250px;flex:none;border-right:1px solid #262626;padding:14px 10px;display:flex;flex-direction:column;gap:2px}
  .nl .lab{font-size:11px;color:var(--dim);text-transform:uppercase;letter-spacing:.08em;padding:8px 8px 4px}
  .nl .it{padding:8px 10px;border-radius:4px;font-size:13px;color:#cfcfcf;display:flex;flex-direction:column;gap:1px}
  .nl .it small{color:var(--dim);font-size:11px}.nl .it.on{background:#1f1f1f;color:#fff;box-shadow:inset 2px 0 0 var(--accent)}
  .ne{flex:1;min-width:0;padding:22px 40px;display:flex;flex-direction:column;gap:10px}
  .ne h1{font-size:24px;margin:0;font-weight:700}
  .bar{display:flex;align-items:center;gap:8px;padding:9px 12px;border:1px solid #3b2f5c;background:#17141f;border-radius:8px;font-size:12.5px;flex-wrap:wrap}
  .bar .n{font-weight:700;color:var(--accent-soft)}
  .cli{display:flex;align-items:center;gap:12px;padding:0 12px;min-height:44px;border-radius:6px;font-size:14px;border:1px solid transparent}
  .cli .pick .i{stroke-width:3}
  .goal{font-size:13.5px;color:#cfcfcf;line-height:1.5;margin:0}
  .fromn{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:6px}
  .sc{border:1px solid #262626;border-radius:6px;background:#161616;padding:10px 12px;display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}
  .sc b{color:var(--text);font-size:13px;display:flex;align-items:center;gap:7px}.sc b .dot{width:8px;height:8px}
  .sc code{font-size:11px;color:#bdbdbd}
  .lab2{font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:#a3a3a3;font-weight:600;margin-top:10px}
  .cli.sel{background:#1a1626;border-color:#3b2f5c}
  .cli .pick{width:16px;height:16px;border-radius:50%;border:1.5px solid #444;display:grid;place-items:center;flex:none}
  .cli.sel .pick{background:var(--accent);border-color:var(--accent);color:#fff}
  .cli .t{flex:1}.cli.done .t{color:var(--dim);text-decoration:line-through}
  .stc{display:inline-flex;align-items:center;gap:7px;height:26px;padding:0 10px;border-radius:99px;border:1px solid #2f2f2f;font-size:12px;color:#cfcfcf;white-space:nowrap}
  .stc.run{border-color:#2c4034}.stc.need{border-color:#4a3d22;color:#f1d9a6}.stc.done{color:var(--accent-soft);border-color:#3b2f5c}
  .stc .dot{width:8px;height:8px}
  .hint{font-size:12px;color:var(--dim);margin-top:4px}`;
  const item = (t, st, cls = "", picked = false, done = false) => `<div class="cli ${cls}">${picked ? `<span class="pick">${I("check", 10)}</span>` : `<span class="pick"></span>`}<span class="cbx ${done ? "on" : ""}">${done ? I("check", 10) : ""}</span><span class="t">${t}</span>${st}</div>`;
  const body = `<div class="nl"><div class="cin" style="height:30px;margin-bottom:6px">${I("search", 13)}Search notes</div><div class="lab">Pinned</div>
    <div class="it on">RovePlay v0.4 punch list<small>Checklist · 7 items</small></div><div class="it">Mac release steps<small>Checklist · 5 items</small></div><div class="lab">Recent</div>
    <div class="it">Ideas for Omnex<small>Dec 3</small></div><div class="it">Pixel Garden levels<small>Dec 1</small></div><div class="it">Camping list<small>Nov 21</small></div><div class="it">Books to read<small>Nov 14</small></div><div class="it">Router setup<small>Oct 30</small></div><div class="it">Gift ideas<small>Oct 12</small></div></div>
  <div class="ne"><h1>RovePlay v0.4 punch list</h1><div class="dim-t" style="font-size:12px;margin-top:-6px">Synced · written on Pixel 9 at 8:14 AM</div>
  <p class="goal">Goal: v0.4 to testers by December 15. Test every item on the Pixel 9 and in Edge.</p>
  <div class="bar"><span class="n">3 items selected</span><span class="dim-t">Start as Code sessions in</span><span class="sel">${I("laptop", 13)}RovePlay${I("chevD", 12)}</span><span class="dim-t">with</span><span class="sel">${I("code", 13)}Claude Code${I("chevD", 12)}</span><span class="sel">${I("check", 13)}Accept edits${I("chevD", 12)}</span><span class="sp"></span><button class="cbtn sm">Cancel</button><button class="cbtn pri sm">${I("play", 12)}Start 3 sessions</button></div>
  ${item("Pause menu blurs the game", `<span class="stc done">${I("check", 12)}Merged · Dec 4</span>`, "done", false, true)}
  ${item("Save slots: three slots with names", `<span class="stc run">${dot("run")}Running · Claude Code · 12 min</span>`)}
  ${item("Fix the jump on slopes", `<span class="stc need">${dot("need")}Waiting for you · Codex</span>`)}
  ${item("Settings screen: volume sliders", "", "sel", true)}
  ${item("Controller support for menus", "", "sel", true)}
  ${item("Crash on resume after a phone call", "", "sel", true)}
  ${item("Write the store description", `<span class="stc">${I("edit", 12)}Not code</span>`)}
  <div class="hint">Each item gets its own session and worktree. An item ticks itself when its session is merged.</div>
  <div class="lab2">Sessions from this note</div>
  <div class="fromn"><div class="sc"><b>${dot("run")}Save slots</b><span>Claude Code · RovePlay</span><code>rove/save-slots</code><span>3 files changed so far</span></div>
    <div class="sc"><b>${dot("need")}Fix the jump on slopes</b><span>Codex · RovePlay</span><code>rove/slope-jump</code><span class="warn-t">Wants to run npm test</span></div>
    <div class="sc"><b><span class="acc-t">${I("check", 13)}</span>Pause menu blurs the game</b><span>Claude Code · RovePlay</span><code>merged into main</code><span>Dec 4 · 4 files · ticked the item</span></div></div></div>`;
  return { bodyClass: "classic", css, body: classicShell("notes", { body, cardCls: "nopad" }) };
}

// ------------------------------------------------------------------ 6. Session Overlap Radar
function overlapRadar() {
  const css = `
  .ov-leg{display:flex;gap:6px;flex-wrap:wrap}
  .sx{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;border:1px solid var(--line2);border-radius:99px;padding:2px 9px}
  .sx i{width:8px;height:8px;border-radius:2px}
  .s1{background:#8fb3e6}.s2{background:#b49cfb}.s3{background:#e0a86b}
  .ovt{width:100%;border-collapse:collapse;font-size:12px}
  .ovt th{color:var(--dim);font-weight:500;text-align:left;padding:5px 6px;border-bottom:1px solid var(--line2)}
  .ovt td{padding:7px 6px;border-bottom:1px solid var(--line);vertical-align:middle}
  .ovt td code{color:var(--text);font-size:11.5px}
  .ovt td.c{text-align:center;color:var(--muted);font-size:11px;white-space:nowrap}
  .ovt tr.hot td{background:#211a10}
  .ovt .mkk{display:inline-block;width:8px;height:8px;border-radius:2px}
  .lines{border:1px solid var(--line);border-radius:8px;padding:10px 12px;background:#141414;display:flex;flex-direction:column;gap:6px}
  .ln{position:relative;height:16px;background:#1d1d1d;border-radius:3px}
  .ln i{position:absolute;top:0;bottom:0;border-radius:3px}
  .ln .hatch{background:repeating-linear-gradient(45deg,#d6a957 0 3px,transparent 3px 6px);opacity:.9}
  .lsc{display:flex;justify-content:space-between;font-size:10.5px;color:var(--dim)}
  .ord{font-size:12.5px;display:flex;flex-direction:column;gap:5px}
  .ord div{display:flex;gap:8px}.ord b{color:var(--accent-soft)}
  .both{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .both>div{border:1px solid var(--line);border-radius:8px;background:#0e0e0e;overflow:hidden}
  .both .bh{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted);padding:5px 8px;border-bottom:1px solid var(--line)}.both .bh i{width:8px;height:8px;border-radius:2px}
  .both pre{margin:0;padding:6px 8px;font-family:"Cascadia Mono",Consolas,monospace;font-size:10.5px;line-height:1.6;color:#d0d0d0}`;
  const side = splitSide({ page: "code", list: codeList("omnex", [
    { t: "5.10 coding cockpit build", s: "run", ago: "now" },
    { t: "Phone AI download screen", s: "run", on: true, extra: ovl },
    { t: "Fix Arrange menu drag", s: "run", ago: "4m", extra: ovl },
  ]) });
  const xp = pane("Overlap", `<span class="chip ghost amber">${I("overlap", 12)}1 conflict</span>`, `
    <div class="ov-leg"><span class="sx"><i class="s1"></i>S1 · 5.10 coding cockpit build</span><span class="sx"><i class="s2"></i>S2 · Phone AI download screen</span><span class="sx"><i class="s3"></i>S3 · Fix Arrange menu drag</span></div>
    <table class="ovt"><tr><th>File</th><th class="c">S1</th><th class="c">S2</th><th class="c">S3</th><th>Result</th></tr>
    <tr class="hot"><td><code>src/components/Sidebar.tsx</code></td><td class="c">–</td><td class="c"><span class="mkk s2"></span> 160–188</td><td class="c"><span class="mkk s3"></span> 171–204</td><td class="warn-t"><b>Same lines</b></td></tr>
    <tr><td><code>src/lib/hubs.ts</code></td><td class="c">–</td><td class="c"><span class="mkk s2"></span> 41–44</td><td class="c"><span class="mkk s3"></span> 88–90</td><td class="ok-t">Merges cleanly</td></tr>
    <tr><td><code>src-tauri/src/worktree.rs</code></td><td class="c"><span class="mkk s1"></span> 12–154</td><td class="c">–</td><td class="c">–</td><td class="dim-t">One session</td></tr>
    <tr><td><code>src/components/code/Panels.tsx</code></td><td class="c"><span class="mkk s1"></span> 300–341</td><td class="c">–</td><td class="c">–</td><td class="dim-t">One session</td></tr>
    <tr><td><code>mobile/lib/offline_ai.dart</code></td><td class="c">–</td><td class="c"><span class="mkk s2"></span> new file</td><td class="c">–</td><td class="dim-t">One session</td></tr></table>
    <div class="lines"><div style="font-size:12px;display:flex;justify-content:space-between"><code>Sidebar.tsx</code><span class="dim-t">266 lines</span></div>
      <div class="ln"><i class="s2" style="left:60%;width:10.5%"></i></div><div class="ln"><i class="s3" style="left:64.3%;width:12.4%"></i></div>
      <div class="ln"><i class="hatch" style="left:64.3%;width:6.4%"></i></div><div class="lsc"><span>1</span><span>overlap: lines 171–188</span><span>266</span></div></div>
    <div class="ord"><div style="color:var(--muted)">Suggested merge order</div><div><b>1.</b>Fix Arrange menu drag: smaller, 2 files.</div><div><b>2.</b>Phone AI download screen: rebase on main, then merge.</div></div>
    <div class="both"><div><div class="bh"><i class="s2"></i>S2 · lines 171–175</div><pre>  const onDrop = (id) =&gt; {
+   addDownloadEntry(id);
    setDragId(null);
+   refreshMenu();
  };</pre></div><div><div class="bh"><i class="s3"></i>S3 · lines 171–175</div><pre>  const onDrop = (id) =&gt; {
-   setDragId(null);
+   saveOrder(draft);
+   setDragId(null);
  };</pre></div></div>
    <div class="ord" style="border-top:1px solid var(--line);padding-top:10px"><div style="color:var(--muted)">When a conflict appears</div>
      <div><span class="tgl2"><i></i>Pause the newer session by itself</span></div><div><span class="tgl2 on"><i></i>Tell my phone</span></div><div><span class="tgl2 on"><i></i>Show the overlap mark in the session list</span></div></div>`,
    "Checked each time a session saves a file. Uses git diff, no AI.");
  const main = `<main class="main">${codeHeader({ title: "Phone AI download screen", branch: "omnex/phone-ai-download", env: "Omnex", pane: "ovl", extraPanels: `<button class="ib on" style="color:var(--warn)">${I("overlap")}</button>` })}<div class="mrow"><div class="mcol"><div class="tx">
  ${u("Add a download screen for the phone AI with the size, a progress bar and a cancel button. Put it in the menu.")}
  ${a(`<p>Adding the screen in the phone app and a menu entry on the desktop.</p>
  ${todos("Plan · 2 of 4 done", [["done", "Download screen with size and progress"], ["done", "Cancel and resume"], ["now", "Menu entry on the desktop"], ["", "Tests for the download states"]])}
  ${tool("docs", "Read", "src/lib/hubs.ts")}${tool("diff", "Edited", "src/lib/hubs.ts", add(4))}${tool("diff", "Edited", "src/components/Sidebar.tsx", add(22, 6))}${tool("diff", "Edited", "mobile/lib/offline_ai.dart", add(118))}
  <div class="note-card amber"><div class="hd"><span class="warn-t">${I("overlap", 16)}</span>Overlaps with “Fix Arrange menu drag” (Codex)</div><p>Both sessions changed <code>src/components/Sidebar.tsx</code>, lines 171 to 188. Whichever session merges second will hit a conflict.</p><div class="btns"><button class="btn sm amber">Pause this session</button><button class="btn sm">Let the other finish first</button><button class="btn sm ghost">Show both changes</button></div></div>`)}
  </div>${composer({ code: true, mode: "Accept edits" })}</div>${xp}</div></main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 7. Test Baseline
function testBaseline() {
  const css = `
  .tiles4{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
  .tl{border:1px solid var(--line);border-radius:8px;background:#141414;padding:9px 11px}
  .tl b{display:block;font-size:22px;line-height:1.1}.tl small{color:var(--muted);font-size:11.5px}
  .tt{width:100%;border-collapse:collapse;font-size:12px}
  .tt th{color:var(--dim);font-weight:500;text-align:left;padding:6px;border-bottom:1px solid var(--line2)}
  .tt td{padding:8px 6px;border-bottom:1px solid var(--line)}
  .tt td.c{text-align:center}.tt code{font-size:11.5px;color:var(--text)}
  .pill{font-size:10.5px;border-radius:4px;padding:1px 6px;white-space:nowrap}
  .pill.fix{color:var(--ok);border:1px solid #2c4034}.pill.old{color:var(--warn);border:1px solid #4a3d22}
  .seg2{display:inline-flex;border:1px solid var(--line2);border-radius:8px;padding:2px}
  .seg2 span{padding:3px 9px;border-radius:6px;font-size:11.5px;color:var(--muted)}.seg2 span.on{background:var(--surface2);color:var(--text)}
  .tlx{display:flex;flex-direction:column;gap:0;border-left:2px solid var(--line2);margin-left:4px}
  .tlx div{font-size:12px;color:#cfcfcf;padding:3px 0 5px 12px;position:relative}
  .tlx div::before{content:"";position:absolute;left:-5px;top:8px;width:8px;height:8px;border-radius:50%;background:var(--accent-soft)}
  .tlx span{color:var(--dim);display:inline-block;width:62px}`;
  const side = splitSide({ page: "code", list: codeList("omnex", [
    { t: "5.10 coding cockpit build", s: "run", ago: "now" },
    { t: "Fix Arrange menu drag", s: "idle", on: true },
    { t: "Phone AI download screen", s: "need", ago: "12m" },
  ]) });
  const xp = pane("Tests", `<code class="dim-t" style="font-size:11.5px">npm test</code>`, `
    <div class="tiles4"><div class="tl"><b class="ok-t">0</b><small>New failures</small></div><div class="tl"><b class="ok-t">1</b><small>Fixed</small></div><div class="tl"><b class="warn-t">3</b><small>Already failing</small></div><div class="tl"><b>318</b><small>Passing</small></div></div>
    <div style="display:flex;align-items:center;gap:8px"><span style="font-size:12.5px;font-weight:600">Before and after</span><span class="dim-t" style="font-size:11.5px">Before: main at 2:14 PM · After: this session</span><span class="sp"></span><div class="seg2"><span class="on">Changed</span><span>All 321</span></div></div>
    <table class="tt"><tr><th>Test</th><th class="c">Before</th><th class="c">After</th><th></th></tr>
    <tr><td><code>menu › arrange › drag keeps the order</code></td><td class="c">${ck("bad")}</td><td class="c">${ck("ok")}</td><td><span class="pill fix">Fixed</span></td></tr>
    <tr><td><code>usage › weekly report › empty week</code></td><td class="c">${ck("bad")}</td><td class="c">${ck("bad")}</td><td><span class="pill old">Already failing</span></td></tr>
    <tr><td><code>sync › reconnects after sleep</code></td><td class="c">${ck("bad")}</td><td class="c">${ck("bad")}</td><td><span class="pill old">Already failing</span></td></tr>
    <tr><td><code>notes › share › long titles wrap</code></td><td class="c">${ck("bad")}</td><td class="c">${ck("bad")}</td><td><span class="pill old">Already failing</span></td></tr>
    <tr><td class="dim-t" colspan="4">317 more tests passed both times.</td></tr></table>
    <div style="font-size:12.5px;font-weight:600;margin-top:4px">Timeline</div>
    <div class="tlx" style="margin-bottom:6px"><div><span>2:14 PM</span>Session started. Baseline run started on the starting commit.</div><div><span>2:16 PM</span>Baseline done: 317 passed, 4 failed. Shared with Codex.</div><div><span>2:31 PM</span>Session finished. After run: 318 passed, 3 failed.</div><div><span>2:31 PM</span>Compared: 0 new failures, 1 fixed.</div></div>
    <div style="font-size:12.5px;font-weight:600;border-top:1px solid var(--line);padding-top:10px">In Omnex</div>
    <div style="display:flex;flex-direction:column;gap:7px"><span class="tgl2 on"><i></i>Run a baseline when a session starts</span><span class="tgl2 on"><i></i>Give the agent the baseline</span><span class="tgl2"><i></i>Skip the baseline for docs-only sessions</span></div>`,
    "The baseline ran in its own worktree on the starting commit while the session worked. It took 1 min 52 s.");
  const main = `<main class="main">${codeHeader({ title: "Fix Arrange menu drag", branch: "omnex/fix-arrange-drag", env: "Omnex", agent: "Codex", pane: "tests", status: `<span class="chip ghost green">${I("check", 12)}Done</span>`, extraPanels: `<button class="ib on">${I("flask")}</button>` })}<div class="mrow"><div class="mcol"><div class="tx">
  ${u("Dragging a row in Arrange menu should keep the new order after Done.")}
  ${sys(`${I("flask", 13)} Test baseline ready at 2:16 PM: 317 passed, 4 failed on main. Shared with Codex.`)}
  ${a(`${todos("Plan · 3 of 3 done", [["done", "Find where the order is lost"], ["done", "Save on drop and on Done"], ["done", "Run the tests"]])}<p>Fixed. The order now saves on drop and again on Done.</p>${tool("diff", "Edited", "src/components/Sidebar.tsx", add(31, 9))}${tool("diff", "Edited", "src/lib/hubs.ts", add(6, 2))}${tool("terminal", "Ran", "npm test", `<span class="ok" style="color:var(--warn)">318 passed · 3 failed</span>`)}
  <div class="note-card acc"><div class="hd"><span class="ok-t">${I("check", 16)}</span>Baseline: this session broke nothing</div><p>The 3 failing tests also failed on main before the session started at 2:14 PM. One test that failed before now passes.</p><div class="btns"><button class="btn sm">Show the 3 old failures</button><button class="btn sm ghost">Ask Codex to look at them</button></div></div>`)}
  </div><div class="finbar"><div class="grow"><b>Done</b><span class="dim-t">6 files · <span class="ok-t">+184</span> <span class="bad-t">−41</span></span><span class="chip ghost green">${I("check", 12)}0 new test failures</span></div><button class="btn sm ghost">Discard</button><button class="btn sm">Keep as branch</button><button class="btn sm pri">Merge</button></div>${composer({ code: true, agent: "Codex", model: "GPT-5 Codex" })}</div>${xp}</div></main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 8. Point-and-Fix in Preview
function pointAndFix() {
  const css = `
  .pv-bar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);font-size:12px}
  .pv-bar code{color:var(--muted)}
  .pointbtn{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:7px;background:var(--accent);color:#fff;font-weight:600;font-size:12px}
  .pv{flex:1;min-height:0;background:#0b0b0b;display:flex;justify-content:flex-start;padding:16px 0 0 26px;position:relative;overflow:hidden}
  .dev{width:300px;height:600px;border-radius:22px;border:1px solid #333;background:#16121f;overflow:hidden;font-family:"Segoe UI",sans-serif;flex:none}
  .gh{display:flex;align-items:center;gap:8px;padding:14px 14px 8px;color:#fff;font-weight:800;font-size:17px;letter-spacing:.02em}
  .gh span{margin-left:auto;font-size:11px;font-weight:600;color:#cbbcf5;border:1px solid #4b3d75;border-radius:99px;padding:2px 8px}
  .gs{margin:0 14px 10px;color:#9a91b5;font-size:12px}
  .lv{margin:0 12px 10px;border-radius:12px;background:#221b33;border:1px solid #33294d;overflow:hidden}
  .lv .th{height:70px}.lv .bd{padding:8px 10px 10px;display:flex;flex-direction:column;gap:6px}
  .lv .tt2{color:#fff;font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;position:relative}
  .lv .mt{color:#9a91b5;font-size:11px}
  .lv .pl{height:30px;border-radius:8px;background:#8b5cf6;color:#fff;font-weight:700;font-size:12.5px;display:grid;place-items:center}
  .pickw{position:relative;outline:2px dashed #b49cfb;outline-offset:3px;border-radius:2px;background:rgba(139,92,246,.12)}
  .pickw .tt2{position:static}
  .ptag{position:absolute;left:-5px;top:-27px;background:#8b5cf6;color:#fff;font-size:10.5px;font-family:"Cascadia Mono",Consolas,monospace;padding:2px 6px;border-radius:4px;white-space:nowrap;font-weight:400;z-index:2}
  .pinfo{left:338px;top:350px;width:236px;font-size:12px;padding:8px 12px}
  .pinfo div{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid var(--line)}
  .pinfo div:last-child{border-bottom:0}.pinfo span{color:var(--dim)}.pinfo code{color:var(--text);font-size:11px}
  .shot2{width:150px;height:58px;border-radius:8px;border:1px solid #3b2f5c;background:#221b33;padding:8px;display:flex;flex-direction:column;gap:5px;position:relative}
  .shot2 i{display:block;height:8px;width:70%;border-radius:3px;background:#4a3d6e}
  .shot2 b{display:grid;place-items:center;height:22px;border-radius:5px;background:#8b5cf6;color:#fff;font-size:10.5px;width:62%;outline:1.5px dashed #b49cfb;outline-offset:2px}
  .shot2 small{position:absolute;right:6px;bottom:4px;font-size:9.5px;color:#9a91b5}
  .askp{left:338px;top:150px;width:236px;font-size:12.5px}
  .askp .ta2{border:1px solid var(--line2);border-radius:8px;background:#121212;padding:8px 9px;color:var(--text);line-height:1.45;margin:6px 0 8px}
  .askp small{color:var(--dim);font-size:11px;display:block;margin-bottom:8px;line-height:1.4}
  .askp::before{content:"";position:absolute;left:-6px;top:30px;width:10px;height:10px;background:var(--pop);border-left:1px solid var(--line2);border-bottom:1px solid var(--line2);transform:rotate(45deg)}
  .shot{width:120px;height:44px;border-radius:6px;background:linear-gradient(#221b33,#221b33);border:1px solid #3b2f5c;display:grid;place-items:center;color:#fff;font-size:11px;font-weight:700}
  .shot i{display:block;width:96px;height:22px;border-radius:5px;background:#8b5cf6}`;
  const side = splitSide({ page: "code", list: codeList("rove", [
    { t: "Level select polish", s: "run", on: true },
    { t: "Save slots: three named slots", s: "run", ago: "12m" },
    { t: "Fix the jump on slopes", s: "need", ago: "25m" },
  ]) });
  const lv = (name, meta, g, pick = false) => `<div class="lv"><div class="th" style="background:${g}"></div><div class="bd">${pick ? `<div class="pickw"><span class="ptag">h3.level-title · LevelCard.tsx:31</span><div class="tt2">${name}</div></div>` : `<div class="tt2">${name}</div>`}<div class="mt">${meta}</div><div class="pl">Play</div></div></div>`;
  const xp = `<aside class="xpane w620"><div class="xp-h"><b>Preview</b><span class="chip ghost">${I("globe", 12)}localhost:5173</span><span class="sp"></span><span class="pointbtn">${I("pointer", 13)}Point</span><button class="ib sm">${I("refresh", 14)}</button><button class="ib sm">${I("x", 14)}</button></div>
  <div class="pv-bar"><span class="dim-t">Width</span><span class="sel" style="height:26px">Phone · 390 px${I("chevD", 12)}</span><span class="sp"></span><code>Console: 0 errors</code></div>
  <div class="pv"><div class="dev"><div class="gh">ROVEPLAY<span>Level select</span></div><div class="gs">World 2 · 6 of 12 levels cleared</div>
    ${lv("Moss Runner", "Best time 1:42 · 3 stars", "linear-gradient(135deg,#2f6b4f,#183a2c)")}
    ${lv("The Very Long Tidepool Caverns of Doom", "Not played yet", "linear-gradient(135deg,#2c5f86,#1a2f4f)", true)}
    ${lv("Cloud Hop", "Best time 2:05 · 2 stars", "linear-gradient(135deg,#7a5aa6,#3b2a5c)")}</div>
    <div class="popc askp"><b>What should change?</b><div class="ta2">Keep long titles on one line and end them with an ellipsis.</div><small>Sends a crop of the element, its tag and classes and the source line.</small><div class="btns"><button class="btn sm pri">Send to session</button><button class="btn sm ghost">Cancel</button></div></div>
    <div class="popc pinfo"><div><span>Element</span><code>h3.level-title</code></div><div><span>Source</span><code>src/ui/LevelCard.tsx:31</code></div><div><span>Size</span><code>264 × 20 px</code></div><div><span>Text</span><code>33 of 38 letters show</code></div></div></div></aside>`;
  const main = `<main class="main">${codeHeader({ title: "Level select polish", branch: "rove/level-select", env: "RovePlay", pane: "preview" })}<div class="mrow"><div class="mcol"><div class="tx">
  ${u("Polish the level select screen for phones: tighter cards and bigger tap targets.")}
  ${a(`${tool("diff", "Edited", "src/ui/LevelSelect.tsx", add(22, 10))}${tool("diff", "Edited", "src/styles/cards.css", add(14, 6))}<p>Cards are tighter, and every tap target is at least 44 px tall.</p>`)}
  ${u("Make this button full width on phones and use the accent color.", `<div class="att"><span class="shot2"><i></i><b>Play</b><small>Point · crop</small></span></div><div class="att"><span class="attc">${I("pointer", 12)}<code>div.play-btn</code></span><span class="attc">${I("code", 12)}<code>src/ui/LevelCard.tsx:42</code></span></div>`)}
  ${a(`<p>Found it in <code>LevelCard.tsx</code>. The Play button is now full width below 480 px and uses the accent color.</p>${tool("docs", "Read", "src/ui/LevelCard.tsx")}${tool("diff", "Edited", "src/ui/LevelCard.tsx", add(6, 2))}${tool("diff", "Edited", "src/styles/cards.css", add(9))}${tool("play", "Reloaded", "the preview", `<span class="ok">Done</span>`)}`)}
  </div>${composer({ code: true, mode: "Accept edits" })}</div>${xp}</div></main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 9. New Dependency Check
function dependencyCheck() {
  const css = `
  .dt{width:100%;border-collapse:collapse;font-size:12px}
  .dt th{color:var(--dim);font-weight:500;text-align:left;padding:5px 7px;border-bottom:1px solid var(--line2);white-space:nowrap}
  .dt td{padding:8px 7px;border-bottom:1px solid var(--line);vertical-align:top}
  .dt td b{font-family:"Cascadia Mono",Consolas,monospace;font-size:12px;font-weight:600}
  .dt tr.risk td{background:#201914}
  .why{display:flex;flex-direction:column;gap:2px;font-size:11.5px}
  .dfile{border:1px solid var(--line);border-radius:8px;overflow:hidden}
  .dfh{display:flex;align-items:center;gap:8px;padding:6px 10px;background:var(--surface);font-size:12px}
  .dfh code{color:var(--text)}
  .dl2{font-family:"Cascadia Mono",Consolas,monospace;font-size:11.5px;line-height:1.7}
  .dl2 div{display:flex;padding:0 10px;white-space:pre}.dl2 span.n{width:30px;color:var(--dim);flex:none}
  .dl2 .a{background:rgba(143,181,160,.12)}.dl2 .d{background:rgba(224,102,102,.12)}
  .dl2 .w{background:rgba(214,169,87,.16);box-shadow:inset 3px 0 0 var(--warn)}
  .frow2{display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;font-size:12px}
  .frow2 code{flex:1;color:var(--text)}`;
  const side = splitSide({ page: "code", list: codeList("rove", [
    { t: "Save slots: three named slots", s: "idle", on: true },
    { t: "Level select polish", s: "run", ago: "now" },
    { t: "Fix the jump on slopes", s: "need", ago: "25m" },
  ]) });
  const xp = pane("Changes", `<span class="chip ghost">9 files</span>`, `
    <div class="dfile"><div class="dfh">${I("diff", 13)}<code>package.json</code><span class="sp"></span><span class="ok-t">+3</span><span class="bad-t">−1</span></div><div class="dl2">
      <div><span class="n">14</span>  "dependencies": {</div>
      <div class="w"><span class="n">15</span>+   "colorkit-lite": "^0.2.1",</div>
      <div class="a"><span class="n">16</span>+   "date-fns": "^4.1.0",</div>
      <div><span class="n">17</span>    "phaser": "^3.80.1",</div>
      <div class="d"><span class="n">18</span>-   "vite": "^6.0.1"</div>
      <div class="a"><span class="n">18</span>+   "vite": "^6.0.4"</div>
      <div><span class="n">19</span>  },</div></div></div>
    <div class="dfile"><div class="dfh">${I("diff", 13)}<code>src/ui/SlotPicker.tsx</code><span class="sp"></span><span class="ok-t">+142</span></div><div class="dl2">
      <div class="a"><span class="n">1</span>+ import { formatDistanceToNow } from "date-fns";</div>
      <div class="w"><span class="n">2</span>+ import { tint } from "colorkit-lite";</div>
      <div class="a"><span class="n">3</span>+ import { loadSlots, saveSlot } from "../save/slots";</div>
      <div class="a"><span class="n">4</span>+</div>
      <div class="a"><span class="n">5</span>+ export function SlotPicker({ onPick }: Props) {</div>
      <div class="a"><span class="n">6</span>+   const slots = loadSlots();</div>
      <div class="a"><span class="n">7</span>+   return slots.map((s, i) =&gt; (</div>
      <div class="a"><span class="n">8</span>+     &lt;SlotCard color={tint(SLOT_COLORS[i], .2)}</div></div></div>
    <div class="dfile"><div class="dfh">${I("diff", 13)}<code>src/save/slots.ts</code><span class="sp"></span><span class="ok-t">+188</span></div><div class="dl2">
      <div class="a"><span class="n">1</span>+ const SLOT_COUNT = 3;</div>
      <div class="a"><span class="n">2</span>+ export function saveSlot(i: number, data: SaveData) {</div>
      <div class="a"><span class="n">3</span>+   const key = "rove.slot." + i;</div>
      <div class="a"><span class="n">4</span>+   localStorage.setItem(key + ".bak", localStorage.getItem(key) ?? "");</div>
      <div class="a"><span class="n">5</span>+   localStorage.setItem(key, JSON.stringify(data));</div>
      <div class="a"><span class="n">6</span>+ }</div></div></div>
    <div class="frow2">${I("diff", 13)}<code>src/ui/PauseMenu.tsx</code><span class="ok-t">+18</span><span class="bad-t">−6</span></div>
    <div class="frow2">${I("diff", 13)}<code>package-lock.json</code><span class="ok-t">+61</span><span class="bad-t">−12</span></div>
    <div class="frow2 dim-t">${I("chevD", 13)}<code style="color:var(--muted)">4 more files</code></div>`);
  const main = `<main class="main">${codeHeader({ title: "Save slots: three named slots", branch: "rove/save-slots", env: "RovePlay", pane: "diff", status: `<span class="chip ghost green">${I("check", 12)}Done</span>` })}<div class="mrow"><div class="mcol"><div class="tx" style="padding-top:22px">
  ${u("Add three named save slots with a picker in the pause menu.")}
  ${a(`${todos("Plan · 4 of 4 done", [["done", "Save format and three slots"], ["done", "Slot picker in the pause menu"], ["done", "Show when each slot was saved"], ["done", "Tests for save and load"]])}<p>Save slots are in. I added date-fns to show when each slot was saved and colorkit-lite for the slot colors.</p>${tool("diff", "Edited", "package.json", add(3, 1))}${tool("terminal", "Ran", "npm test", `<span class="ok">204 passed</span>`)}
  <div class="note-card"><div class="hd">${I("pkg", 16)}Before you merge: 2 new packages, 1 update<span class="sp"></span><span class="dim-t" style="font-weight:400;font-size:11.5px">npm registry and GitHub advisories · no AI</span></div>
  <table class="dt"><tr><th>Package</th><th>License</th><th>Downloads a week</th><th>Size</th><th>Last release</th><th>Checks</th></tr>
  <tr><td><b>date-fns</b> 4.1.0</td><td>MIT</td><td>31M</td><td>3.1 MB</td><td>3 weeks ago</td><td class="ok-t">${I("check", 12)} No advisories</td></tr>
  <tr class="risk"><td><b>colorkit-lite</b> 0.2.1</td><td class="warn-t">None</td><td class="warn-t">214</td><td>48 kB</td><td class="warn-t">Mar 2022</td><td><div class="why warn-t"><span>${I("warn", 12)} Runs a script on install</span><span>${I("warn", 12)} One maintainer</span></div></td></tr>
  <tr><td><b>vite</b> 6.0.1 → 6.0.4</td><td>MIT</td><td>28M</td><td>–</td><td>5 days ago</td><td class="ok-t">${I("check", 12)} Patch update</td></tr></table>
  <p>colorkit-lite is used once, in SlotPicker.tsx line 2. CSS color-mix() does the same job with no package.</p>
  <div class="btns"><button class="btn sm amber">Ask Claude Code to replace colorkit-lite</button><button class="btn sm ghost">Keep both</button></div></div>`)}
  </div><div class="finbar"><div class="grow"><b>Done</b><span class="dim-t">9 files · <span class="ok-t">+402</span> <span class="bad-t">−36</span></span><span class="chip ghost amber">${I("pkg", 12)}1 package to check</span></div><button class="btn sm ghost">Discard</button><button class="btn sm">Keep as branch</button><button class="btn sm pri">Merge</button></div>${composer({ code: true, mode: "Accept edits" })}</div>${xp}</div></main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 10. Instructions Check
function instructionsCheck() {
  const css = `
  .tabs2{display:flex;gap:14px;border-bottom:1px solid var(--line);margin:-4px -16px 0;padding:0 16px}
  .tabs2 span{padding:6px 0 8px;color:var(--muted);font-size:12.5px}.tabs2 span.on{color:var(--text);box-shadow:inset 0 -2px 0 var(--text)}
  .sum{display:flex;gap:12px;font-size:12px}
  .cks{display:flex;flex-direction:column;gap:5px}
  .ckr{display:flex;gap:8px;align-items:flex-start;font-size:12px;line-height:1.45;padding:6px 9px;border:1px solid var(--line);border-radius:7px;background:#141414}
  .ckr .i{margin-top:2px}.ckr code{color:var(--text)}
  .ckr .ln2{margin-left:auto;color:var(--dim);font-size:11px;white-space:nowrap}
  .edt{border:1px solid var(--line);border-radius:8px;background:#0e0e0e;font-family:"Cascadia Mono",Consolas,monospace;font-size:11.5px;line-height:1.75;overflow:hidden;flex:1;min-height:0;padding-top:4px}
  .edt div{display:flex;white-space:pre;padding-right:8px}.edt .n{width:34px;text-align:right;padding-right:10px;color:#555;flex:none}
  .edt .e{background:rgba(224,102,102,.12)}.edt .e .n{color:var(--bad)}
  .edt .w{background:rgba(214,169,87,.10)}.edt .w .n{color:var(--warn)}
  .sq{text-decoration:underline wavy var(--bad);text-underline-offset:3px}
  .sqw{text-decoration:underline wavy var(--warn);text-underline-offset:3px}
  .hd2{color:#b49cfb}`;
  const side = splitSide({ page: "code", list: codeList("rove", [
    { t: "Controller support for menus", s: "run", on: true },
    { t: "Level select polish", s: "idle", ago: "1h" },
    { t: "Fix the jump on slopes", s: "need", ago: "25m" },
  ]) });
  const xp = pane("Instructions", `<span class="chip ghost">${I("book", 12)}RovePlay</span>`, `
    <div class="tabs2"><span class="on">CLAUDE.md</span><span>AGENTS.md</span><span>Skills</span></div>
    <div class="sum"><span class="bad-t">${I("x", 12)} 2 problems</span><span class="warn-t">${I("warn", 12)} 2 warnings</span><span class="ok-t">${I("check", 12)} 4 passed</span><span class="sp"></span><span class="dim-t">2,940 tokens in every session</span></div>
    <div class="cks">
      <div class="ckr">${ck("bad")}<span><code>npm run test:all</code> is not a script. package.json has <code>test</code> and <code>test:watch</code>.</span><span class="ln2">line 5</span></div>
      <div class="ckr">${ck("bad")}<span><code>scripts\\deploy-web.ps1</code> does not exist. Did you mean <code>scripts\\deploy.ps1</code>?</span><span class="ln2">line 8</span></div>
      <div class="ckr">${ck("warn")}<span>AGENTS.md says <code>npm test</code>. CLAUDE.md says <code>npm run test:all</code>.</span><span class="ln2">line 5</span></div>
      <div class="ckr">${ck("warn")}<span>Lines 11–46 repeat README.md and cost 1,610 tokens in every session.</span><span class="ln2">11–46</span></div>
      <div class="ckr">${ck("ok")}<span><code>npm run dev</code> and <code>npm run lint</code> work. 5 of 6 paths exist. No secrets.</span></div></div>
    <div class="btns"><button class="btn sm pri">Apply 2 fixes</button><button class="btn sm">Trim lines 11–46 with Claude Code</button></div>
    <div class="edt">
      <div><span class="n">1</span><span class="hd2"># RovePlay: notes for agents</span></div><div><span class="n">2</span></div>
      <div><span class="n">3</span>- Stack: TypeScript, Vite, Phaser 3.</div>
      <div><span class="n">4</span>- Start: \`npm run dev\` (port 5173).</div>
      <div class="e"><span class="n">5</span>- Tests: <span class="sq">\`npm run test:all\`</span> before you finish.</div>
      <div><span class="n">6</span>- Lint: \`npm run lint\`.</div>
      <div><span class="n">7</span>- Levels live in \`src/levels/\`, one JSON file each.</div>
      <div class="e"><span class="n">8</span>- After a build, run <span class="sq">\`scripts\\deploy-web.ps1\`</span>.</div>
      <div><span class="n">9</span>- Never edit \`public/vendor/\`.</div><div><span class="n">10</span></div>
      <div class="w"><span class="n">11</span><span class="hd2 sqw">## Project history</span></div>
      <div class="w"><span class="n">12</span><span class="sqw">RovePlay started as a weekend game jam entry…</span></div>
      <div class="w"><span class="n">13</span><span class="sqw">The first level, Moss Runner, was built in a weekend.</span></div>
      <div class="w"><span class="n">14</span><span class="sqw">Version 0.2 added worlds and a level select…</span></div>
      <div class="w"><span class="n">15</span><span class="sqw">Version 0.3 moved the menus to React…</span></div>
      <div class="w"><span class="n">16</span><span class="sqw">…</span></div>
      <div><span class="n">47</span></div>
      <div><span class="n">48</span><span class="hd2">## Style</span></div>
      <div><span class="n">49</span>- Use the names in \`src/levels/names.ts\`.</div>
      <div><span class="n">50</span>- Keep menus usable with a controller.</div>
      <div><span class="n">51</span>- One component per file in \`src/ui/\`.</div>
      <div><span class="n">52</span></div>
      <div><span class="n">53</span><span class="hd2">## Testing</span></div>
      <div><span class="n">54</span>- Every level needs a smoke test in \`tests/levels/\`.</div>
      <div><span class="n">55</span>- Snapshot tests live next to each menu.</div>
      <div><span class="n">56</span>- Do not commit \`coverage/\`.</div></div>`);
  const main = `<main class="main">${codeHeader({ title: "Controller support for menus", branch: "rove/controller-menus", env: "RovePlay", pane: "instr", extraPanels: `<button class="ib on">${I("book")}</button>` })}<div class="mrow"><div class="mcol"><div class="tx">
  ${u("Add controller support to the pause and settings menus.")}
  ${a(`${tool("docs", "Read", "CLAUDE.md")}${tool("diff", "Edited", "src/ui/PauseMenu.tsx", add(44, 8))}${tool("terminal", "Ran", "npm run test:all", `<span class="ok" style="color:var(--bad)">missing script</span>`)}${tool("terminal", "Ran", "npm test", `<span class="ok">204 passed</span>`)}
  <p style="margin-top:10px">CLAUDE.md says to run <code>npm run test:all</code>, but package.json has no such script. I ran <code>npm test</code> instead.</p>`)}
  <div class="msg a"><div class="note-card acc"><div class="hd"><span class="acc-t">${I("book", 15)}</span>Instructions Check found 2 problems in CLAUDE.md</div><p>Every session in RovePlay reads this file. Fixing it once fixes every session after this one.</p><div class="btns"><button class="btn sm pri">Apply 2 fixes</button><button class="btn sm ghost">Later</button></div></div>
  ${tool("diff", "Edited", "src/ui/SettingsMenu.tsx", add(38, 5))}${tool("terminal", "Ran", "npm run lint", `<span class="ok">No problems</span>`)}
  <p>Controller support works in both menus. The D-pad moves the focus, A selects and B goes back.</p></div>
  </div>${composer({ code: true, mode: "Accept edits" })}</div>${xp}</div></main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 11. Finish Actions
function finishActions() {
  const css = `
  .steps2{display:flex;flex-direction:column;gap:6px}
  .stp{display:flex;align-items:center;gap:9px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:#141414;font-size:12.5px}
  .stp .g{color:#555}.stp .no{width:18px;height:18px;border-radius:50%;background:var(--surface2);display:grid;place-items:center;font-size:10.5px;color:var(--muted);flex:none}
  .stp .grow{display:flex;flex-direction:column;gap:2px}.stp code{color:var(--text);font-size:12px}
  .stp small{color:var(--dim);font-size:11px}
  .md{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border:1px solid var(--line2);border-radius:6px;font-size:11.5px;color:var(--muted);white-space:nowrap}
  .md.ask{color:var(--warn);border-color:#4a3d22}
  .opt{display:flex;align-items:center;gap:8px;font-size:12.5px}
  .run2{display:flex;flex-direction:column;gap:4px}
  .rs{display:flex;align-items:center;gap:9px;padding:6px 10px;border-radius:7px;font-size:12.5px}
  .rs code{color:var(--text)}.rs .r{margin-left:auto;color:var(--dim);font-size:11.5px}
  .rs.now{background:#17141f;border:1px solid #3b2f5c}
  .rs .o{width:12px;height:12px;border-radius:50%;border:1.5px solid #555;flex:none}
  .prog{height:4px;background:#232323;border-radius:4px;overflow:hidden}.prog i{display:block;height:100%;width:46%;background:var(--accent-soft)}
  .rr{display:flex;align-items:center;gap:9px;font-size:12px;color:#cfcfcf;padding:6px 10px;border:1px solid var(--line);border-radius:7px}
  .rr span:nth-child(2){color:var(--dim);width:104px;flex:none}.rr a{color:var(--accent-soft)}
  .llog{margin:0;border:1px solid var(--line);border-radius:8px;background:#0b0b0b;padding:8px 10px;font-family:"Cascadia Mono",Consolas,monospace;font-size:11px;line-height:1.6;color:#9fd3a8}`;
  const side = splitSide({ page: "code", list: codeList("omnex", [
    { t: "5.10 coding cockpit build", s: "run", ago: "now" },
    { t: "Fix Arrange menu drag", s: "idle", on: true },
    { t: "Phone AI download screen", s: "need", ago: "12m" },
  ]) });
  const step = (n, cmd, where, mode, last, plain = false) => `<div class="stp"><span class="g">${I("grip", 14)}</span><span class="no">${n}</span><div class="grow">${plain ? `<span>${cmd}</span>` : `<code>${cmd}</code>`}<small>${where}${last ? ` · last run ${last}` : ""}</small></div><span class="md ${mode === "Asks first" ? "ask" : ""}">${mode}${I("chevD", 11)}</span></div>`;
  const xp = pane("After merge", `<span class="chip ghost">${I("laptop", 12)}Omnex</span>`, `
    <p class="m" style="margin:0;font-size:12.5px;line-height:1.5">These steps run after every merge into <code>main</code>, in order.</p>
    <div class="steps2">${step(1, "npm run build", "Omnex folder", "Runs by itself", "41 s")}${step(2, "cargo test", "src-tauri", "Runs by itself", "2 min 10 s")}${step(3, "cargo clippy --all-targets", "src-tauri", "Runs by itself", "1 min 32 s")}${step(4, "scripts\\release.ps1 -NoPublish", "Omnex folder", "Asks first", "")}${step(5, "Phone notice: “Omnex build ready”", "Pixel 9", "Runs by itself", "", true)}</div>
    <button class="btn sm" style="align-self:flex-start">${I("plus", 13)} Add step</button>
    <div style="display:flex;gap:18px;flex-wrap:wrap"><div class="opt"><span class="cbx on">${I("check", 10)}</span>Stop at the first failure</div><div class="opt"><span class="cbx on">${I("check", 10)}</span>Show progress on my phone</div></div>
    <div class="opt"><span class="dim-t">Run on</span><span class="sel" style="height:28px">${I("laptop", 13)}This PC${I("chevD", 12)}</span></div>
    <div style="font-size:12.5px;font-weight:600;margin-top:4px">Recent runs</div>
    <div class="rr"><span class="ok-t">${I("check", 13)}</span><span>Dec 4 · 3:40 PM</span><span class="grow">All 5 steps · 4 min 31 s</span><a>Log</a></div>
    <div class="rr"><span class="bad-t">${I("x", 13)}</span><span>Dec 3 · 6:12 PM</span><span class="grow">Stopped at step 3: clippy found 2 warnings</span><a>Log</a></div>
    <div class="rr"><span class="ok-t">${I("check", 13)}</span><span>Dec 3 · 11:05 AM</span><span class="grow">All 5 steps · 4 min 02 s</span><a>Log</a></div>
    <div style="font-size:12.5px;font-weight:600;margin-top:4px">Live log · step 3</div>
    <pre class="llog">Checking serde_json v1.0.133
Checking tauri-plugin-updater v2.4.0
Checking omnex-worktree v0.3.0
Checking omnex v5.10.1 (src-tauri)
0 warnings so far · 0:48</pre>`,
    "Commands only, no AI. A step that asks first waits in the Inbox and on your phone.");
  const main = `<main class="main">${codeHeader({ title: "Fix Arrange menu drag", branch: "main", env: "Omnex", agent: "Codex", pane: "after", status: `<span class="chip ghost acc">${I("check", 12)}Merged</span>`, extraPanels: `<button class="ib on">${I("list")}</button>` })}<div class="mrow"><div class="mcol"><div class="tx">
  ${u("Dragging a row in Arrange menu should keep the new order after Done.")}
  ${a(`${tool("diff", "Edited", "src/components/Sidebar.tsx", add(31, 9))}${tool("terminal", "Ran", "npm test", `<span class="ok">318 passed</span>`)}<p>Fixed. The order now saves on drop and again on Done.</p>`)}
  ${u("Merge it.")}
  ${a(`${tool("branch", "Merged", "omnex/fix-arrange-drag → main", `<span class="ok">6 files</span>`)}
  <div class="note-card"><div class="hd">${I("list", 15)}After merge: 2 of 5 steps done<span class="sp"></span><span class="dim-t" style="font-weight:400;font-size:12px">started 3:05 PM</span></div><div class="prog"><i></i></div>
  <div class="run2">
    <div class="rs"><span class="ok-t">${I("check", 14)}</span><code>npm run build</code><span class="r">41 s</span></div>
    <div class="rs"><span class="ok-t">${I("check", 14)}</span><code>cargo test</code><span class="dim-t">321 passed</span><span class="r">2 min 10 s</span></div>
    <div class="rs now"><span class="spin"></span><code>cargo clippy --all-targets</code><span class="r">running · 0:48</span></div>
    <div class="rs"><span class="o"></span><code>scripts\\release.ps1 -NoPublish</code><span class="r warn-t">waits for your OK</span></div>
    <div class="rs"><span class="o"></span><span>Phone notice to Pixel 9</span><span class="r">–</span></div></div>
  <div class="btns"><button class="btn sm">Stop</button><button class="btn sm ghost">Open the log</button></div></div>`)}
  </div>${composer({ code: true, agent: "Codex", model: "GPT-5 Codex" })}</div>${xp}</div></main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main) };
}

// ------------------------------------------------------------------ 12. Approval Rules from Habits
function approvalRules() {
  const css = `
  .ib2{display:flex;gap:18px;flex:1;min-height:0}
  .il{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
  .ir{width:330px;flex:none;display:flex;flex-direction:column;gap:12px}
  .fc2{display:flex;gap:6px}.fc2 span{font-size:12px;padding:4px 10px;border:1px solid #2f2f2f;border-radius:99px;color:#a8a8a8}.fc2 span.on{background:#262626;color:#fff;border-color:#3a3a3a}
  .cmd2{font-family:"Cascadia Mono",Consolas,monospace;font-size:13px;background:#0f0f0f;border:1px solid #2a2a2a;border-radius:4px;padding:7px 10px;color:#e8dcc2}
  .irow{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid #262626;border-radius:6px;background:#161616}
  .irow .grow{display:flex;flex-direction:column;gap:3px}.irow b{font-size:13px}.irow small{color:var(--dim);font-size:11.5px}
  .irow code{font-size:12px;color:#e8dcc2}
  .rl{display:flex;flex-direction:column;gap:3px;padding:9px 0;border-bottom:1px solid #222}
  .rl:last-of-type{border-bottom:0}
  .rl .t4{display:flex;align-items:center}.rl .t4 a{margin-left:auto;color:var(--accent-soft);font-size:12px}
  .rl code{font-size:12.5px;color:var(--text)}.rl .m2{font-size:11.5px;color:var(--dim)}
  .nv{display:flex;gap:6px;flex-wrap:wrap}
  .ibar{width:3px;align-self:stretch;border-radius:3px;background:var(--warn);flex:none}`;
  const item = (av, t, sub, code, right, warn = false) => `<div class="irow">${warn ? `<span class="ibar"></span>` : ""}${av}<div class="grow"><b>${t}</b>${code ? `<code>${code}</code>` : ""}<small>${sub}</small></div>${right}</div>`;
  const body = `<div class="pg-h"><h1>Inbox</h1><span class="sp"></span><div class="fc2"><span class="on">All 7</span><span>Approvals 3</span><span>Alerts 2</span><span>Finished 2</span></div></div>
  <div class="ib2"><div class="il">
    <div class="sec acc"><h3>${I("refresh", 13)}You allowed this 6 times this week<span class="r">Claude Code · RovePlay</span></h3>
      <div class="cmd2">npm run test</div><p>Make it a rule and it runs without asking.</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="sel">Only this exact command${I("chevD", 12)}</span><span class="sel">${I("laptop", 13)}In RovePlay${I("chevD", 12)}</span><span class="sel">${I("cal", 13)}For 30 days${I("chevD", 12)}</span><span class="sp"></span><button class="cbtn">Not now</button><button class="cbtn pri">Make a rule</button></div>
      <p style="font-size:12px;color:var(--dim)">Rules never cover deleting files, pushing or network commands.</p></div>
    ${item(`<span class="av2 cc">CC</span>`, "Claude Code wants to run a command", "RovePlay · Controller support for menus · 2 min ago", "npm run test", `<button class="cbtn sm">Deny</button><button class="cbtn pri sm">Allow</button>`, true)}
    ${item(`<span class="av2 cx">Cx</span>`, "Codex wants to edit 3 files", "Omnex · Phone AI download screen · 12 min ago", "", `<button class="cbtn sm">Review</button>`, true)}
    ${item(`<span class="av2 cc">CC</span>`, "Claude Code wants to run a command", "NestEgg Finance · Budget charts · 25 min ago · pushes are never ruled", "git push origin nest/budget-charts", `<button class="cbtn sm">Deny</button><button class="cbtn pri sm">Allow</button>`, true)}
    ${item(`<span class="av2 claude">C</span>`, "Claude 5-hour window at 80%", "Resets at 4:10 PM · 40 min ago", "", `<button class="cbtn sm">Open usage</button>`)}
    ${item(`<span class="av2 note">${I("check", 12)}</span>`, "Autopilot finished: Weekly report", "Automation · 1 h ago", "", `<button class="cbtn sm">Open</button>`)}
    ${item(`<span class="av2 cc">${I("check", 12)}</span>`, "Session finished: Level select polish", "RovePlay · Claude Code · 1 h ago · 5 files", "", `<button class="cbtn sm">Review</button>`)}
    ${item(`<span class="av2 gpt">G</span>`, "ChatGPT sign-in ends in 3 days", "Accounts · 2 h ago", "", `<button class="cbtn sm">Renew</button>`)}
  </div>
  <div class="ir"><div class="sec"><h3>Standing rules<span class="r">3</span></h3>
    <div class="rl"><div class="t4"><code>npm run test</code><a>Remove</a></div><div class="m2">RovePlay · 21 days left · used 14 times</div></div>
    <div class="rl"><div class="t4"><code>cargo test</code><a>Remove</a></div><div class="m2">Omnex · src-tauri · 9 days left · used 31 times</div></div>
    <div class="rl"><div class="t4"><code>Read any file</code><a>Remove</a></div><div class="m2">NestEgg Finance · until removed · used 120 times</div></div>
    <p style="font-size:12px">Rules come from your own approvals. Each rule ends on its date unless you renew it.</p></div>
    <div class="sec"><h3>Never made into rules</h3><div class="nv"><span class="tagc bad">Deleting files</span><span class="tagc bad">git push</span><span class="tagc bad">Network commands</span><span class="tagc bad">Admin rights</span><span class="tagc bad">Anything outside the folder</span></div><p style="font-size:12px">These always ask, on the PC and on your phone.</p></div>
    <div class="sec"><h3>This week</h3><p>Rules answered 45 prompts for you. You answered 9 yourself.</p></div>
    <div class="sec"><h3>Next suggestion</h3><div class="rl" style="border:0;padding:0"><div class="t4"><code>cargo clippy</code><a>Make a rule</a></div><div class="m2">Omnex · allowed 4 times this week</div></div></div></div></div>`;
  return { bodyClass: "classic", css, body: classicShell("inbox", { tabs: [["inbox", "Inbox"], ["chat", "Slack"]], tabOn: "Inbox", body }) };
}

// ------------------------------------------------------------------ 13. Headroom Reserve
function headroomReserve() {
  const css = `
  .acc2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  .mtr{display:flex;flex-direction:column;gap:6px;padding:4px 0 8px}
  .mtr .top{display:flex;align-items:baseline;gap:8px;font-size:12.5px}.mtr .top b{font-size:13px}
  .mtr .top .v{margin-left:auto;font-weight:700;font-size:15px}
  .tr{position:relative;height:12px;background:#232323;border-radius:6px}
  .tr .f{position:absolute;left:0;top:0;bottom:0;border-radius:6px;background:#d4d4d8}
  .tr .rz{position:absolute;top:0;bottom:0;right:0;border-radius:0 6px 6px 0;background:repeating-linear-gradient(45deg,rgba(180,156,251,.45) 0 4px,rgba(180,156,251,.12) 4px 8px)}
  .tr .h{position:absolute;top:-5px;width:4px;height:22px;border-radius:2px;background:var(--accent-soft);transform:translateX(-2px);box-shadow:0 0 0 3px rgba(180,156,251,.18)}
  .tr .hl{position:absolute;top:19px;transform:translateX(-50%);font-size:11px;color:var(--accent-soft);white-space:nowrap;font-weight:600}
  .mtr small{color:var(--dim);font-size:11.5px;margin-top:16px}
  .chart svg{display:block;width:100%;height:auto}
  .lg2{display:flex;gap:16px;font-size:12px;color:#cfcfcf;align-items:center}.lg2 i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-2px}
  .logr{display:flex;gap:12px;font-size:12.5px;padding:7px 0;border-bottom:1px solid #222;color:#cfcfcf}
  .logr:last-child{border-bottom:0}.logr span:first-child{color:var(--dim);width:140px;flex:none}
  .chips{display:flex;gap:6px;flex-wrap:wrap}`;
  const meter = (name, v, res, sub) => `<div class="mtr"><div class="top"><b>${name}</b><span class="dim-t">reserve ${100 - res}%</span><span class="v">${v}%</span></div><div class="tr"><i class="f" style="width:${v}%"></i><i class="rz" style="left:${res}%"></i><i class="h" style="left:${res}%"></i><span class="hl" style="left:${res}%">stop at ${res}%</span></div><small>${sub}</small></div>`;
  const body = `<div class="pg-h"><h1>Limits & resets</h1><span class="sp"></span><span class="tagc green">Live · updated every second</span></div>
  <div class="sec acc"><h3>${I("shield", 13)}Keep some for me<span class="r"><span class="tgl2 on"><i></i>On</span></span></h3>
    <p>Background work stops at the reserve line on each meter. Chats and sessions you start yourself keep going.</p>
    <div class="chips"><span class="tagc acc">Stops: Queue</span><span class="tagc acc">Autopilot</span><span class="tagc acc">Workflows</span><span class="tagc acc">Schedules</span><span class="tagc acc">Auto-mode sessions</span><span class="tagc">Keeps going: your chats</span><span class="tagc">Sessions you start</span></div></div>
  <div class="acc2">
    <div class="sec"><h3><span class="av2 claude" style="width:18px;height:18px;font-size:10px">C</span>Claude · Max plan<span class="r">2 windows</span></h3>
      ${meter("5-hour window", 64, 80, "Resets 4:10 PM, in 1 h 52 min · background work pauses at 80%")}
      ${meter("Weekly", 61, 90, "Resets Monday 9:00 AM · background work pauses at 90%")}</div>
    <div class="sec"><h3><span class="av2 gpt" style="width:18px;height:18px;font-size:10px">G</span>ChatGPT · Plus plan<span class="r">Codex shares this plan</span></h3>
      ${meter("5-hour window", 22, 80, "Resets 6:40 PM, in 4 h 22 min")}
      ${meter("Weekly", 35, 90, "Resets Thursday 2:00 PM")}</div></div>
  <div class="sec chart"><h3>Yesterday's Claude 5-hour window<span class="r">Dec 4 · 11:10 AM to 4:10 PM</span></h3>
    <svg viewBox="0 0 1180 158" aria-hidden="true">
      <g stroke="#232323" stroke-width="1"><line x1="40" y1="10" x2="1160" y2="10"/><line x1="40" y1="70" x2="1160" y2="70"/><line x1="40" y1="130" x2="1160" y2="130"/></g>
      <g fill="#6d6d6d" font-size="11" font-family="PJS,Segoe UI,sans-serif"><text x="4" y="14">100%</text><text x="10" y="74">50%</text><text x="18" y="134">0%</text>
      <text x="40" y="152">11:10 AM</text><text x="250" y="152">12:10</text><text x="474" y="152">1:10</text><text x="698" y="152">2:10</text><text x="922" y="152">3:10</text><text x="1112" y="152">4:10 PM</text></g>
      <path d="M40,130 L189,115.6 L376,94 L563,74.8 L749,55.6 L906,34 L1011,28 L1104,22 L1160,18.4 L1160,130 Z" fill="#8a8a8a" fill-opacity=".45"/>
      <path d="M40,130 L189,115.6 L376,94 L563,74.8 L749,55.6 L906,34 L1160,34 L1160,130 Z" fill="#8b5cf6" fill-opacity=".55"/>
      <line x1="40" y1="34" x2="1160" y2="34" stroke="#b49cfb" stroke-width="1.5" stroke-dasharray="6 5"/>
      <line x1="906" y1="10" x2="906" y2="130" stroke="#d6a957" stroke-width="1.5"/>
      <rect x="914" y="44" width="214" height="22" rx="5" fill="#1b1812" stroke="#4a3d22"/><text x="924" y="59" fill="#f1d9a6" font-size="11.5" font-family="PJS,Segoe UI,sans-serif">3:02 PM · background work paused</text>
    </svg>
    <div class="lg2"><span><i style="background:rgba(139,92,246,.7)"></i>Queue, autopilot and schedules</span><span><i style="background:#8a8a8a"></i>Your chats and sessions</span><span><i style="background:none;border-top:2px dashed #b49cfb;border-radius:0;height:0;width:16px"></i>Reserve line at 80%</span><span class="sp"></span><span class="dim-t">2 queued tasks and 1 schedule waited. They resumed after the 4:10 PM reset.</span></div></div>
  <div class="sec" style="flex-direction:row;align-items:center;gap:22px;padding:12px 18px"><b style="font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:#a3a3a3">Activity</b>
    <span class="logi"><span class="dim-t">Dec 4 · 3:02 PM</span> Claude reached 80%. Paused 3 jobs.</span><span class="logi"><span class="dim-t">Dec 4 · 4:10 PM</span> Reset. Resumed 3 jobs.</span><span class="logi"><span class="dim-t">Dec 2 · 11:40 AM</span> ChatGPT weekly reached 90%. Paused Autopilot.</span></div>`;
  return { bodyClass: "classic", css, body: classicShell("usage", { tabs: [["history", "Limits & resets"], ["usage", "Spending & charts"], ["sparkle", "AI status"], ["docs", "Weekly report"]], tabOn: "Limits & resets", body, side: { meters: [{ t: "Claude · 5-hour", v: 64, sub: "reserve at 80%" }, { t: "ChatGPT · 5-hour", v: 22, sub: "reserve at 80%" }] } }) };
}

// ------------------------------------------------------------------ 14. Swipe Review on Phone
function swipeReview() {
  const css = `
  body{background:#0c0c0c}
  .stage{display:flex;justify-content:center;align-items:flex-start;gap:70px;padding:72px 0 0}
  .col{display:flex;flex-direction:column;align-items:center;gap:18px}
  .cap2{font-size:15px;color:#cfcfcf;display:flex;gap:10px;align-items:center}
  .cap2 b{width:26px;height:26px;border-radius:50%;background:#241d38;color:#b49cfb;display:grid;place-items:center;font-size:13px}
  .ps{display:flex;align-items:center;gap:8px;font-size:12px;color:#9a9a9a}
  .ps .dot{width:8px;height:8px}
  .pt2{font-size:14.5px;font-weight:600}
  .prow{display:flex;gap:6px}
  .seg5{display:flex;gap:3px}.seg5 i{flex:1;height:4px;border-radius:3px;background:#2a2a2a}.seg5 i.d{background:#b49cfb}.seg5 i.c{background:#ededed}
  .stack{position:relative;height:392px;margin-top:6px}
  .card{position:absolute;inset:0 8px 0 0;border:1px solid #2a2a2a;border-radius:16px;background:#181818;padding:12px}
  .card.b2{transform:translateY(16px) scale(.92);opacity:.5}.card.b1{transform:translateY(8px) scale(.96);opacity:.75}
  .card.f{transform:translateX(10px) rotate(2.5deg);box-shadow:0 20px 50px rgba(0,0,0,.6);border-color:#2c4034}
  .keep{position:absolute;top:12px;right:16px;border:2px solid #7ce38b;color:#7ce38b;font-weight:800;letter-spacing:.1em;padding:2px 8px;border-radius:6px;transform:rotate(-8deg);font-size:13px}
  .fpath{font-family:"Cascadia Mono",Consolas,monospace;font-size:11px;color:#cfcfcf}
  .fl{font-size:11px;color:#8a8a8a;margin:2px 0 8px}
  .dl3{font-family:"Cascadia Mono",Consolas,monospace;font-size:10.5px;line-height:1.75;border-radius:8px;overflow:hidden;background:#0f0f0f;border:1px solid #232323}
  .dl3 div{white-space:pre;padding:0 8px}.dl3 .a{background:rgba(124,227,139,.12);color:#cfe9d4}.dl3 .d{background:rgba(255,138,128,.12);color:#f1c9c5}
  .why2{font-size:11.5px;color:#a8a8a8;margin-top:8px;line-height:1.45}
  .hints{display:flex;justify-content:space-between;font-size:11px;color:#8a8a8a;margin-top:4px}
  .acts3{display:flex;justify-content:center;gap:22px;margin-top:2px}
  .acts3 span{width:52px;height:52px;border-radius:50%;border:1px solid #2a2a2a;display:grid;place-items:center;background:#181818}
  .acts3 .u2{color:#ff8a80}.acts3 .k2{color:#7ce38b;border-color:#2c4034}.acts3 .c2{color:#b49cfb;width:44px;height:44px;margin-top:4px}
  .stats3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .stats3 div{border:1px solid #2a2a2a;border-radius:10px;padding:10px;text-align:center;background:#181818}
  .stats3 b{display:block;font-size:24px}.stats3 small{font-size:11px;color:#9a9a9a}
  .cm3{border-left:3px solid #b49cfb;background:#1a1626;border-radius:0 8px 8px 0;padding:8px 10px;font-size:12px;line-height:1.45}
  .cm3 code{font-family:"Cascadia Mono",Consolas,monospace;font-size:10.5px;color:#cbbcf5}
  .hk{display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:#a8a8a8}
  .hk div{display:flex;gap:8px;align-items:center}`;
  const p1 = phone({ tab: "code", body: `<div class="pcap">Needs you</div>
    <div class="pcard"><div class="ps">${dot("idle")}Done · 2 min ago</div><div class="pt2">Fix Arrange menu drag</div><div class="ps">Omnex · Codex · 6 files · <span style="color:#7ce38b">+184</span> <span style="color:#ff8a80">−41</span></div><div class="prow" style="margin-top:4px"><span class="pbtn pri" style="flex:1">Review on phone</span><span class="pbtn" style="flex:none;padding:0 14px">Merge</span></div></div>
    <div class="pcard"><div class="ps">${dot("need")}Waiting for you</div><div class="pt2">Fix the jump on slopes</div><div class="ps">RovePlay · wants to run npm test</div></div>
    <div class="pcap">Running</div>
    <div class="pcard"><div class="ps">${dot("run")}Running · 14 min</div><div class="pt2">Level select polish</div><div class="ps">RovePlay · Claude Code</div></div>
    <div class="pcard"><div class="ps">${dot("run")}Running · 1 h 02 min</div><div class="pt2">5.10 coding cockpit build</div><div class="ps">Omnex · Claude Code</div></div>` });
  const p2 = phone({ tab: "code", title: "Review · 3 of 11", body: `<div class="seg5"><i class="d"></i><i class="d"></i><i class="c"></i>${"<i></i>".repeat(8)}</div>
    <div class="stack"><div class="card b2"></div><div class="card b1"></div><div class="card f"><span class="keep">KEEP</span><div class="fpath">src/components/Sidebar.tsx</div><div class="fl">Lines 160–176 · hunk 3</div>
      <div class="dl3"><div>  const onPointerDown = (e, id) =&gt; {</div><div class="d">-   setDragId(id);</div><div class="a">+   setDragId(id);</div><div class="a">+   startOrder.current = draft;</div><div>    const move = (ev) =&gt; {</div><div class="d">-     moveTo(id, over);</div><div class="a">+     if (over) moveTo(id, over);</div><div>    };</div><div class="a">+   saveOnDrop(id);</div><div>  };</div><div class="a">+ const saveOnDrop = (id) =&gt; {</div><div class="a">+   if (draft) saveOrder(draft);</div><div class="a">+ };</div></div>
      <div class="why2">Codex: saves the order when you let go, so Done no longer loses it.</div></div></div>
    <div class="hints"><span>← Undo</span><span>↑ Comment</span><span>Keep →</span></div>
    <div class="acts3"><span class="u2">${I("x", 22)}</span><span class="c2">${I("chat", 18)}</span><span class="k2">${I("check", 22)}</span></div>` });
  const p3 = phone({ tab: "code", title: "Review done", body: `<div class="stats3"><div><b style="color:#7ce38b">9</b><small>Kept</small></div><div><b style="color:#ff8a80">1</b><small>Undone</small></div><div><b style="color:#b49cfb">1</b><small>Comment</small></div></div>
    <div class="pcap">Your comment</div><div class="cm3"><code>Sidebar.tsx · line 171</code><br>Keep the old order on screen while dragging, then save once on drop.</div>
    <div class="pcap">Undone</div><div class="pcard" style="padding:9px 11px"><div class="fpath">src/lib/hubs.ts · hunk 7</div><div class="ps">Renamed a constant the menu still uses</div></div>
    <div class="hk"><div>${I("check", 13)}Undo happens in the session's worktree.</div><div>${I("check", 13)}Nothing is merged until you choose.</div></div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:auto"><span class="pbtn pri">Send 1 comment to Codex</span><span class="pbtn acc">Merge into main</span><span class="pbtn">Keep as branch</span></div>` });
  const body = `<div class="stage"><div class="col">${p1}<div class="cap2"><b>1</b>A session is done</div></div><div class="col">${p2}<div class="cap2"><b>2</b>Swipe to keep, undo or comment</div></div><div class="col">${p3}<div class="cap2"><b>3</b>Send comments or merge</div></div></div>`;
  return { bodyClass: "", css, body };
}

// ------------------------------------------------------------------ 15. Phone as PC Microphone
function phoneMic() {
  const css = `
  .main .tx{padding-right:340px}
  .vu{display:inline-flex;align-items:center;gap:6px;color:var(--dim);font-size:11.5px;margin-bottom:4px}
  .msg.u.v > div > span{border-color:#3b2f5c}
  .partial{color:#bdbdbd}.partial .caret2{display:inline-block;width:2px;height:15px;background:var(--accent-soft);vertical-align:-2px;margin-left:2px}
  .vbar{width:calc(100% - 396px);margin:0 340px 18px 56px;border:1px solid #3b2f5c;background:#17141f;border-radius:16px;padding:12px 14px;display:flex;align-items:center;gap:12px;position:relative;flex:none}
  .wave{display:flex;align-items:center;gap:3px;height:36px;flex:1;justify-content:center}
  .wave i{width:4px;border-radius:3px;background:var(--accent-soft)}
  .vlab{display:flex;flex-direction:column;line-height:1.3}.vlab b{font-size:13.5px}.vlab small{color:var(--muted);font-size:11.5px}
  .micpop{left:10px;bottom:calc(100% + 10px);width:330px;padding:6px}
  .micpop .cap{padding:6px 8px 4px}
  .mo{display:flex;align-items:center;gap:10px;padding:8px;border-radius:8px;font-size:12.5px}
  .mo .grow{display:flex;flex-direction:column}.mo small{color:var(--dim);font-size:11px}
  .mo.on{background:#221d30}.mo.off{opacity:.45}
  .ph{position:absolute;right:46px;top:120px}
  .phone.sm{width:290px;height:620px;border-radius:40px;padding:9px}
  .phone.sm .scr{border-radius:32px}
  .phone.sm .pnav span i{width:32px}
  .phone.sm .pnav span{font-size:9px}
  .mic{width:150px;height:150px;border-radius:50%;background:radial-gradient(circle,#8b5cf6 0 44%,rgba(139,92,246,.28) 45% 62%,rgba(139,92,246,.10) 63% 100%);display:grid;place-items:center;color:#fff;margin:14px auto 4px}
  .lvl{height:6px;border-radius:4px;background:#2a2a2a;overflow:hidden}.lvl i{display:block;height:100%;width:62%;background:linear-gradient(90deg,#7ce38b,#ffc66d)}
  .pc2{text-align:center;font-size:13px;color:#cfcfcf}.pc2 b{display:block;font-size:16px;color:#fff;margin-bottom:2px}`;
  const heights = [8, 14, 22, 30, 18, 26, 34, 20, 12, 24, 32, 16, 28, 22, 10, 18, 30, 24, 14, 8, 16, 26, 20, 12];
  const side = splitSide({ page: "chat", list: chatList("Trip packing list") });
  const ph = `<div class="ph">${phone({ tab: "chat", cls: "sm", title: "Microphone", body: `<div class="mic">${I("voice", 46)}</div><div class="pc2"><b>Desktop PC hears you</b>Trip packing list · voice mode</div><div class="lvl"><i></i></div>
    <div style="display:flex;gap:8px"><span class="pbtn" style="flex:1">Mute</span><span class="pbtn" style="flex:1">Push to talk</span></div>
    <div class="pcard" style="padding:9px 11px"><div class="ps" style="display:flex;gap:6px;align-items:center;font-size:12px;color:#9a9a9a">${I("wifi", 13)}Home Wi-Fi · 40 ms delay</div></div>
    <span class="pbtn" style="color:#ff8a80;margin-top:auto">End</span>` })}</div>`;
  const main = `<main class="main">${chatHeader("Trip packing list", "Claude · Opus 5.5", `<span class="chip ghost acc">${I("voice", 12)}Voice mode</span>`)}<div class="tx">
  <div class="msg u v"><div style="display:flex;flex-direction:column;align-items:flex-end;max-width:540px"><span class="vu">${I("voice", 12)}spoken · Pixel 9 mic</span><span class="bub">What will the weather be on Saturday at the lake?</span></div></div>
  ${a(`<p>Rain from noon, about 9 °C at night and light wind. Sunday clears up by the afternoon.</p>`)}
  <div class="msg u v"><div style="display:flex;flex-direction:column;align-items:flex-end;max-width:540px"><span class="vu">${I("voice", 12)}spoken · Pixel 9 mic</span><span class="bub">What should I pack for two nights of camping if it rains?</span></div></div>
  ${a(`<p>For two wet nights, pack in three groups.</p><p><b>Stay dry:</b> a rain jacket and pants, a tarp for over the tent, and spare socks in a dry bag.</p><p><b>Stay warm:</b> a sleeping bag rated 5 °C below the forecast low, a wool hat and a foam pad under the air pad.</p><p><b>Cook and see:</b> a gas stove with a windscreen, a headlamp and spare batteries.</p>`)}
  <div class="msg u v"><div style="display:flex;flex-direction:column;align-items:flex-end;max-width:540px"><span class="vu">${I("voice", 12)}listening…</span><span class="bub partial">And what about cooking if everything is wet<i class="caret2"></i></span></div></div>
  </div>
  <div class="vbar"><span class="chip acc">${I("phone", 13)}<span>Mic: Pixel 9</span>${I("chevU", 12)}</span><div class="vlab"><b>Listening</b><small>through Alex's phone · home Wi-Fi</small></div><div class="wave">${heights.map((h) => `<i style="height:${h}px"></i>`).join("")}</div><button class="btn sm">Pause</button><button class="btn sm ghost">End voice</button>
    <div class="popc micpop"><div class="cap">Microphone</div>
      <div class="mo off">${I("laptop", 15)}<div class="grow"><span>This PC</span><small>No microphone found</small></div></div>
      <div class="mo on">${I("phone", 15)}<div class="grow"><span>Pixel 9 · Omnex Mobile</span><small>Connected · home Wi-Fi · 40 ms</small></div><span class="acc-t">${I("check", 15)}</span></div>
      <div class="mo">${I("mac", 15)}<div class="grow"><span>MacBook · Omnex</span><small>Available over Tailscale</small></div></div>
      <div class="mo">${I("bell", 15)}<div class="grow"><span>Ask my phone each time</span><small>A tap on the phone starts the mic</small></div></div></div></div>
  </main>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main, ph) };
}

// ------------------------------------------------------------------ 16. Folders on Every Device
function deviceFolders() {
  const css = `
  .dlg.drawer{width:560px}
  .dv{border:1px solid var(--line2);border-radius:12px;background:#181818;padding:12px 14px;display:flex;flex-direction:column;gap:7px;margin-bottom:10px}
  .dv .hd3{display:flex;align-items:center;gap:9px}.dv .hd3 b{font-size:13.5px}
  .dv .hd3 .i{color:var(--muted)}
  .dv code{background:#111;border:1px solid var(--line);border-radius:6px;padding:6px 9px;color:var(--text);font-size:12px;display:block}
  .dv .m3{display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:11.5px;color:var(--muted)}
  .uses{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .uses span{display:flex;align-items:center;gap:7px;font-size:12px;color:#cfcfcf;padding:7px 9px;border:1px solid var(--line);border-radius:8px}
  .uses .i{color:var(--accent-soft)}
  .dlg-b .m{font-size:12.5px;line-height:1.5;margin:0 0 12px}
  .pdv{width:100%;border-collapse:collapse;font-size:12px}
  .pdv th{text-align:left;color:var(--dim);font-weight:500;padding:5px 8px;border-bottom:1px solid var(--line2)}
  .pdv td{padding:6px 8px;border-bottom:1px solid var(--line);color:#cfcfcf}.pdv td:first-child{color:var(--muted);font-family:"Cascadia Mono",Consolas,monospace;font-size:11.5px}
  .pdv code{color:var(--text);font-size:11.5px}`;
  const side = splitSide({ page: "code", list: codeList("rove", [
    { t: "Save slots: three named slots", s: "run", on: true },
    { t: "Level select polish", s: "idle", ago: "1h" },
    { t: "Fix the jump on slopes", s: "need", ago: "25m" },
  ]) });
  const main = `<main class="main">${codeHeader({ title: "Save slots: three named slots", branch: "rove/save-slots", env: "RovePlay" })}<div class="tx">
  ${u("Add three named save slots with a picker in the pause menu.")}${a(`${tool("docs", "Read", "src/save/index.ts")}${tool("diff", "Edited", "src/save/slots.ts", add(188))}<p>Slots work. Next, the picker in the pause menu.</p>`)}</div>${composer({ code: true })}</main>`;
  const dlg = `<div class="scrim"></div><div class="dlg drawer"><div class="dlg-hd"><b>RovePlay · folders on each device</b><button class="ib">${I("x")}</button></div>
  <div class="dlg-b"><p class="m">One environment, the right folder on each computer. Omnex matched these folders by their Git remote <code>roveplay.git</code>.</p>
    <div class="dv"><div class="hd3">${I("laptop", 16)}<b>Desktop PC</b><span class="tagc acc">This computer</span><span class="sp"></span><span class="ok-t">${I("check", 14)}</span></div><code>N:\\CodingStuff\\RovePlay</code><div class="m3">${I("branch", 12)}rove/save-slots<span>·</span><span class="ok-t">up to date</span><span>·</span><span>2 sessions running here</span></div></div>
    <div class="dv"><div class="hd3">${I("mac", 16)}<b>MacBook</b><span class="tagc">Found by Git remote</span><span class="sp"></span><span class="warn-t">${I("warn", 14)}</span></div><code>/Users/alex/Code/RovePlay</code><div class="m3">${I("branch", 12)}main<span>·</span><span class="warn-t">3 commits behind origin</span><span>·</span><span>seen 2 h ago</span><span class="sp"></span><button class="btn sm">Pull on MacBook</button></div></div>
    <div class="dv"><div class="hd3">${I("phone", 16)}<b>Pixel 9</b><span class="tagc">Phone</span></div><div class="m3" style="font-size:12px">No folder. Sessions you start on the phone run on Desktop PC.</div></div>
    <button class="btn sm" style="align-self:flex-start;margin-bottom:14px">${I("plus", 13)} Add a folder for another device</button>
    <div class="cap" style="padding:0 0 6px">These use the folder on the computer you are at</div>
    <div class="uses"><span>${I("worktree", 14)}Sessions and worktrees</span><span>${I("folder", 14)}@-mentions of files</span><span>${I("play", 14)}Run, preview and test</span><span>${I("list", 14)}After-merge steps</span></div>
    <div class="cap" style="padding:16px 0 6px">Values that differ by device</div>
    <table class="pdv"><tr><th></th><th>Desktop PC</th><th>MacBook</th></tr>
      <tr><td>GAME_ASSETS</td><td><code>D:\\RoveAssets</code></td><td><code>~/RoveAssets</code></td></tr>
      <tr><td>Run command</td><td><code>npm run dev</code></td><td><code>npm run dev -- --host</code></td></tr>
      <tr><td>Preview browser</td><td>Edge</td><td>Safari</td></tr></table>
    <p class="m" style="margin:12px 0 0;color:var(--dim)">Omnex checks each folder when that device opens. A moved folder is found again by its Git remote.</p>
    <div style="display:flex;align-items:center;gap:8px;margin-top:14px;font-size:12.5px"><span class="m" style="margin:0">Start new sessions on</span><span class="chip">${I("laptop", 13)}The computer I'm at${I("chevD", 12)}</span></div></div>
  <div class="dlg-f"><button class="btn">Cancel</button><button class="btn pri">Save</button></div></div>`;
  return { bodyClass: SPLIT, css, body: splitShell(side, main, dlg) };
}

// ------------------------------------------------------------------ 17. Notes for Another Device
function deviceNotes() {
  const css = `
  .arr{border:1px solid #3b2f5c;background:#17141f;border-radius:8px;padding:16px 18px;display:flex;gap:16px}
  .arr .ic{width:42px;height:42px;border-radius:10px;background:#241d38;color:var(--accent-soft);display:grid;place-items:center;flex:none}
  .arr .grow{display:flex;flex-direction:column;gap:8px}
  .arr .from{font-size:12px;color:var(--muted)}.arr .from b{color:var(--accent-soft)}
  .arr .txt{font-size:15.5px;line-height:1.45;color:#fff}
  .arr code.cmd3{display:block;font-size:12.5px;background:#0f0f0f;border:1px solid #2a2a2a;border-radius:4px;padding:8px 10px;color:#e8dcc2}
  .w3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;align-content:start}
  .w3 .sec{min-height:0}
  .dr2{display:flex;gap:8px;font-size:12px;color:#cfcfcf;padding:4px 0;align-items:center}.dr2 small{color:var(--dim);font-size:11px;margin-left:auto;white-space:nowrap}.dr2 .grow{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mm{display:flex;flex-direction:column;gap:4px;font-size:12px}.mm .bar2{height:6px;background:#232323;border-radius:4px;overflow:hidden}.mm .bar2 i{display:block;height:100%;background:#d4d4d8}
  .mm .t2{display:flex;justify-content:space-between;color:#cfcfcf}
  .lr2{display:flex;align-items:center;gap:8px;font-size:12.5px;padding:5px 0;color:#cfcfcf}.lr2 span.grow{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lr2 small{color:var(--dim);font-size:11px}
  .ta3{border:1px solid #262626;border-radius:4px;background:#121212;padding:9px 10px;color:var(--dim);font-size:12.5px;height:64px}
  .dto{display:flex;gap:6px;flex-wrap:wrap}.dto span{font-size:12px;padding:4px 10px;border:1px solid #2f2f2f;border-radius:99px;color:#a8a8a8;display:inline-flex;align-items:center;gap:5px}.dto span.on{border-color:var(--accent);color:#fff;background:#1d1830}`;
  const body = `<div class="pg-h"><h1>Good evening, Alex</h1><span class="sp"></span><span class="tagc">${I("mac", 12)} MacBook · synced 4 s ago</span></div>
  <div class="arr"><span class="ic">${I("notes", 22)}</span><div class="grow"><div class="from"><b>Left for this MacBook</b> · from Desktop PC · today 9:42 PM</div>
    <div class="txt">Pull main, then run the Mac release step after the Windows build finishes.</div>
    <code class="cmd3">./scripts/publish-mac.ps1 -Version 5.10.2 -RunId 41872</code>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="tagc">${I("clip", 11)} release-notes-5.10.2.md</span><span class="sp"></span><button class="cbtn">Remind me tomorrow</button><button class="cbtn">Open note</button><button class="cbtn">Done</button><button class="cbtn pri">${I("terminal", 13)}Run in terminal</button></div></div></div>
  <div class="w3">
    <div class="sec"><h3>Plan meters</h3>
      <div class="mm"><div class="t2"><span>Claude · 5-hour</span><b>38%</b></div><div class="bar2"><i style="width:38%"></i></div></div>
      <div class="mm"><div class="t2"><span>Claude · weekly</span><b>61%</b></div><div class="bar2"><i style="width:61%"></i></div></div>
      <div class="mm"><div class="t2"><span>ChatGPT · 5-hour</span><b>12%</b></div><div class="bar2"><i style="width:12%"></i></div></div>
      <div class="mm"><div class="t2"><span>ChatGPT · weekly</span><b>35%</b></div><div class="bar2"><i style="width:35%"></i></div></div></div>
    <div class="sec"><h3>Code sessions</h3>
      <div class="lr2">${dot("run")}<span class="grow">5.10 coding cockpit build</span><small>Omnex</small></div>
      <div class="lr2">${dot("need")}<span class="grow">Fix the jump on slopes</span><small>RovePlay</small></div>
      <div class="lr2">${dot("idle")}<span class="grow">Budget charts and goals</span><small>NestEgg</small></div>
      <div class="lr2">${dot("run")}<span class="grow">Level select polish</span><small>RovePlay</small></div></div>
    <div class="sec"><h3>Inbox</h3>
      <div class="lr2">${dot("need")}<span class="grow">Claude Code wants to run npm test</span><small>RovePlay</small></div>
      <div class="lr2">${dot("need")}<span class="grow">Codex wants to edit 3 files</span><small>Omnex</small></div>
      <div class="lr2">${dot("idle")}<span class="grow">Autopilot finished: Weekly report</span><small>1 h</small></div>
      <div class="lr2">${dot("idle")}<span class="grow">ChatGPT sign-in ends in 3 days</span><small>2 h</small></div></div>
    <div class="sec"><h3>Waiting on your other devices</h3>
      <div class="lr2">${I("phone", 14)}<span class="grow">Approve the RovePlay store text</span><small>Pixel 9</small></div>
      <div class="lr2">${I("laptop", 14)}<span class="grow">Clean old worktrees</span><small>Desktop PC</small></div>
      <p style="font-size:12px">Each note opens as a card the next time that device starts Omnex.</p></div>
    <div class="sec"><h3>Delivered recently</h3>
      <div class="dr2"><span class="ok-t">${I("check", 13)}</span><span class="grow">Router label photo · Pixel 9 to Desktop PC</span><small>Yesterday</small></div>
      <div class="dr2"><span class="ok-t">${I("check", 13)}</span><span class="grow">cargo clean in src-tauri · ran on Desktop PC</span><small>Dec 3</small></div>
      <div class="dr2"><span class="ok-t">${I("check", 13)}</span><span class="grow">Signing notes · MacBook to Pixel 9</span><small>Dec 1</small></div></div>
    <div class="sec"><h3>This week</h3>
      <div class="lr2"><span class="grow">Notes sent between devices</span><b>6</b></div>
      <div class="lr2"><span class="grow">Commands run from a note</span><b>2</b></div>
      <div class="lr2"><span class="grow">Notes still waiting</span><b>2</b></div></div>
    <div class="sec" style="grid-column:span 3"><h3>Leave a note for another device</h3>
      <div class="ta3">Write a note, paste a command or drop a file…</div>
      <div style="display:flex;align-items:center;gap:10px"><span class="dim-t" style="font-size:12.5px">Deliver to</span><div class="dto"><span class="on">${I("laptop", 12)}Desktop PC</span><span>${I("phone", 12)}Pixel 9</span><span>${I("refresh", 12)}The next device I open</span></div><span class="sp"></span><span class="tgl2"><i></i>Run the command there with one click</span><button class="cbtn pri">Leave note</button></div></div>
  </div>`;
  return { bodyClass: "classic", css, body: classicShell("overview", { body }) };
}

// ------------------------------------------------------------------ settings helpers
const GROUPS = [
  ["general", "General", "About you, mode, workflow autonomy, push-to-talk, desktop and folder access", "settings", "#a78bfa"],
  ["appearance", "Appearance", "Theme, logo animation, display and intro", "eye", "#f472b6"],
  ["account", "Account, sync & server", "Omnex account, cloud sync, API keys, private server and backups", "accounts", "#5eead4"],
  ["privacy", "Privacy & spending", "Privacy firewall, offline switch, monthly budget and prices", "shield", "#34d399"],
  ["devices", "Phone & devices", "Omnex Mobile, linking your phone and your other computers", "phone", "#60a5fa"],
  ["updates", "Updates & about", "Automatic updates, version, what's new, support and feedback", "refresh", "#fbbf24"],
  ["data", "Data", "Delete all conversations and open the data folder", "folder", "#fb923c"],
];
const SETCSS = `
  .sg{border:1px solid #262626;border-radius:6px;background:#161616}
  .sgh{display:flex;align-items:center;gap:12px;padding:10px 14px}
  .sgi{width:30px;height:30px;border-radius:7px;display:grid;place-items:center;flex:none}
  .sgh .grow{display:flex;flex-direction:column;line-height:1.3}.sgh b{font-size:13.5px}.sgh small{color:var(--muted);font-size:11.5px}
  .sgb{border-top:1px solid #262626;padding:14px;display:flex;flex-direction:column;gap:12px}
  .sgl{display:flex;flex-direction:column;gap:6px}`;
function settingsPage(openId, openBody, { only } = {}) {
  const list = GROUPS.filter((g) => !only || only.includes(g[0]));
  return `<div class="pg-h"><h1>Settings</h1><span class="sp"></span><div class="cin" style="width:320px">${I("search", 14)}Search settings</div></div>
  <div class="sgl">${list.map(([id, t, s, ic, c]) => `<div class="sg"><div class="sgh"><span class="sgi" style="background:${c}22;color:${c}">${I(ic, 16)}</span><div class="grow"><b>${t}</b><small>${s}</small></div>${I(id === openId ? "chevU" : "chevD", 15)}</div>${id === openId ? `<div class="sgb">${openBody}</div>` : ""}</div>`).join("")}</div>`;
}

// ------------------------------------------------------------------ 18. Secret Sweep
function secretSweep() {
  const css = SETCSS + `
  .st{width:100%;border-collapse:collapse;font-size:12.5px}
  .st th{color:var(--dim);font-weight:500;text-align:left;padding:6px 8px;border-bottom:1px solid #2a2a2a}
  .st td{padding:8px;border-bottom:1px solid #222;vertical-align:middle}
  .st td .k{display:flex;flex-direction:column;gap:2px}.st td .k code{color:#e8dcc2;font-size:11.5px}
  .st td small{color:var(--dim);font-size:11px}
  .cp{display:flex;gap:4px;flex-wrap:wrap}
  .mini{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12.5px;color:#cfcfcf;padding:9px 12px;border:1px solid #262626;border-radius:4px;background:#141414}`;
  const r = (type, mask, where, when, copies) => `<tr><td><div class="k"><b>${type}</b><code>${mask}</code></div></td><td>${where}<br><small>${when}</small></td><td><div class="cp">${copies.map((c) => `<span class="tagc">${c}</span>`).join("")}</div></td><td style="text-align:right"><button class="cbtn sm">Redact everywhere</button></td></tr>`;
  const open = `<div class="mini"><span>${I("shield", 14)} Privacy firewall: ask before sending keys, emails or card numbers to a cloud model</span><span class="tgl2 on"><i></i></span></div>
  <div class="sec acc"><h3>${I("key", 13)}Secret sweep<span class="r">Last scan 2 min ago · 1,912 chats and sessions</span></h3>
    <p><b style="color:#fff">Found 4 secrets in 2 chats, 1 Code session and 1 note.</b> Copies exist on this PC, your sync server and your other devices.</p>
    <table class="st"><tr><th>Secret</th><th>Where</th><th>Copies</th><th></th></tr>
    ${r("Anthropic API key", "sk-ant-…a91f", "Chat “Git command not recognized”", "Pasted Nov 18 · message 4", ["This PC", "Server", "MacBook"])}
    ${r("GitHub token", "ghp_…7Qe2", "Code session “RovePlay app setup”", "Pasted Nov 25 · in a command", ["This PC", "Server"])}
    ${r("Password", "router admin: ••••••••", "Note “Router setup”", "Written Oct 30", ["This PC", "Server", "MacBook", "Pixel 9"])}
    ${r("OpenAI API key", "sk-proj-…c1D0", "Chat “Banana picture test”", "Pasted Nov 2 · message 1", ["This PC", "Server"])}</table>
    <div style="display:flex;align-items:center;gap:10px"><span class="tgl2 on"><i></i>Check new messages as they arrive</span><span class="sp"></span><button class="cbtn">Ignore selected</button><button class="cbtn pri">Redact all 4</button></div>
    <p style="font-size:12px;color:var(--dim)">Redact replaces each secret with a label such as [key ending a91f] in every synced copy. Rotate the key at its provider as well. The scan uses patterns on this PC. No message leaves it.</p></div>`;
  return { bodyClass: "classic", css, body: classicShell("settings", { body: settingsPage("privacy", open, { only: ["general", "appearance", "account", "privacy", "devices"] }) }) };
}

// ------------------------------------------------------------------ 19. Personal Dictionary
function personalDictionary() {
  const css = SETCSS + `
  .wt{width:100%;border-collapse:collapse;font-size:12.5px}
  .wt th{color:var(--dim);font-weight:500;text-align:left;padding:5px 8px;border-bottom:1px solid #2a2a2a}
  .wt td{padding:6px 8px;border-bottom:1px solid #222}
  .wt td b{font-weight:600}.wt td.s{color:#bdbdbd}.wt td.n{text-align:right;color:var(--dim)}
  .two{display:grid;grid-template-columns:1.25fr 1fr;gap:14px}
  .test{border:1px solid #262626;border-radius:4px;background:#121212;padding:12px;display:flex;flex-direction:column;gap:8px}
  .heard{color:var(--dim);font-size:13px;text-decoration:line-through;text-decoration-color:#555}
  .wrote{color:#fff;font-size:14px}.wrote mark{background:#241d38;color:var(--accent-soft);border-radius:3px;padding:0 3px}
  .micb{width:38px;height:38px;border-radius:50%;background:var(--accent);color:#fff;display:grid;place-items:center;flex:none}
  .mini{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12.5px;color:#cfcfcf;padding:9px 12px;border:1px solid #262626;border-radius:4px;background:#141414}
  .sug{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  .fx{display:flex;align-items:center;gap:8px;font-size:12px;color:#cfcfcf}.fx span{color:var(--dim);width:150px}.fx s{color:var(--dim)}.fx b{color:var(--accent-soft)}`;
  const w = (word, s, from, n) => `<tr><td><b>${word}</b></td><td class="s">${s}</td><td><span class="tagc ${from === "Added by you" ? "acc" : ""}">${from}</span></td><td class="n">${n}</td></tr>`;
  const open = `<div class="mini"><span>${I("voice", 14)} Push-to-talk key</span><span class="sel" style="height:26px">Ctrl + Space${I("chevD", 12)}</span></div>
  <div class="sec acc"><h3>${I("book", 13)}Your words<span class="r">14 words · used by dictation, voice mode, spell check and phone voice messages</span></h3>
    <div class="two"><div><table class="wt"><tr><th>Word</th><th>Sounds like</th><th>From</th><th style="text-align:right">Fixed</th></tr>
      ${w("RovePlay", "“rove play”, “robe play”", "Environment", "23×")}
      ${w("Tauri", "“tow ree”, “tory”", "Code", "11×")}
      ${w("worktree", "“work tree”", "Code", "40×")}
      ${w("NestEgg", "“nest egg”", "Environment", "6×")}
      ${w("Supabase", "“soup a base”", "Notes", "4×")}
      ${w("Tailscale", "“tail scale”", "Added by you", "9×")}
      ${w("clippy", "“clip e”", "Code", "7×")}</table>
      <div class="sug" style="margin-top:10px"><span class="dim-t" style="font-size:12px">Suggested from your projects:</span><span class="tagc">Godot</span><span class="tagc">Phaser</span><span class="tagc">ntfy</span><span class="tagc">Vite</span><button class="cbtn sm">${I("plus", 12)} Add 4</button></div></div>
    <div class="test"><div style="display:flex;align-items:center;gap:10px"><span class="micb">${I("voice", 18)}</span><div><b style="font-size:13px">Say a sentence to test</b><div class="dim-t" style="font-size:11.5px">Speech stays on this PC (Whisper)</div></div></div>
      <div class="dim-t" style="font-size:11.5px">Heard</div><div class="heard">open the robe play work tree and run cargo clip e</div>
      <div class="dim-t" style="font-size:11.5px">Written</div><div class="wrote">Open the <mark>RovePlay</mark> <mark>worktree</mark> and run cargo <mark>clippy</mark>.</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><span class="tagc green">${I("check", 11)} Dictation</span><span class="tagc green">${I("check", 11)} Voice mode</span><span class="tagc green">${I("check", 11)} Spell check</span><span class="tagc green">${I("check", 11)} Phone voice messages</span></div>
      <div class="dim-t" style="font-size:11.5px;margin-top:6px">Fixed this week</div>
      <div class="fx"><span>Dec 4 · voice mode</span><s>tow ree</s>${I("chevR", 11)}<b>Tauri</b></div>
      <div class="fx"><span>Dec 3 · phone message</span><s>rove play</s>${I("chevR", 11)}<b>RovePlay</b></div>
      <div class="fx"><span>Dec 2 · dictation</span><s>soup a base</s>${I("chevR", 11)}<b>Supabase</b></div></div></div></div>`;
  return { bodyClass: "classic", css, body: classicShell("settings", { body: settingsPage("general", open, { only: ["general", "appearance", "account", "privacy", "devices", "updates"] }) }) };
}

// ------------------------------------------------------------------ 20. Status Shapes
function statusShapes() {
  const css = SETCSS + `
  .opts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
  .op{border:1px solid #2a2a2a;border-radius:6px;padding:10px 12px;display:flex;gap:10px;align-items:flex-start;background:#141414}
  .op.on{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent);background:#17141f}
  .op .rd{width:16px;height:16px;border-radius:50%;border:1.5px solid #555;flex:none;margin-top:1px;display:grid;place-items:center}
  .op.on .rd{border-color:var(--accent)}.op.on .rd::after{content:"";width:8px;height:8px;border-radius:50%;background:var(--accent)}
  .op .grow{display:flex;flex-direction:column;gap:2px}.op b{font-size:13px}.op small{font-size:11.5px;color:var(--muted)}
  .seg4{display:inline-flex;border:1px solid #2f2f2f;border-radius:4px;padding:2px;background:#121212}
  .seg4 span{padding:4px 10px;border-radius:3px;font-size:12px;color:#9a9a9a}.seg4 span.on{background:#262626;color:#fff}
  .pv2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  .pvb{border:1px solid #262626;border-radius:6px;background:#131313;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
  .pvb .t3{font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:#a3a3a3;font-weight:600;display:flex;justify-content:space-between}
  .sim{filter:url(#deut)}
  .srow2{display:flex;align-items:center;gap:9px;font-size:12.5px;height:28px;padding:0 6px;border-radius:5px}
  .srow2 span.grow{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.srow2 small{color:var(--dim);font-size:11px}
  .srow2 .dot{width:9px;height:9px;box-shadow:none}
  .mt2{height:9px;border-radius:5px;background:#232323;overflow:hidden;position:relative;margin:2px 0 4px}
  .mt2 i{position:absolute;left:0;top:0;bottom:0;border-radius:5px}
  .mt2 i.ok{background:var(--ok)}.mt2 i.wn{background:var(--warn)}.mt2 i.bd{background:var(--bad)}
  .mt2.pat i.wn{background:repeating-linear-gradient(45deg,var(--warn) 0 4px,#6b5428 4px 7px)}
  .mt2.pat i.bd{background:repeating-linear-gradient(-45deg,var(--bad) 0 3px,#5a2626 3px 5px)}
  .lgd{display:flex;gap:16px;font-size:12px;color:#cfcfcf;align-items:center;flex-wrap:wrap}.lgd span{display:inline-flex;align-items:center;gap:6px}
  .lgd .dot{box-shadow:none}`;
  const rows = (shapes) => [["run", "5.10 coding cockpit build", "Running"], ["need", "Fix the jump on slopes", "Waiting for you"], ["fail", "Signed Android build", "Failed"], ["need", "Phone AI download screen", "Waiting for you"], ["idle", "Budget charts and goals", "Idle"]]
    .map(([s, t, l]) => `<div class="srow2">${dot(s, shapes)}<span class="grow">${t}</span><small>${l}</small></div>`).join("");
  const meters = (pat) => `<div style="font-size:11.5px;color:#bdbdbd">Claude 5-hour · 92%</div><div class="mt2 ${pat ? "pat" : ""}"><i class="bd" style="width:92%"></i></div><div style="font-size:11.5px;color:#bdbdbd">ChatGPT 5-hour · 84%</div><div class="mt2 ${pat ? "pat" : ""}"><i class="wn" style="width:84%"></i></div><div style="font-size:11.5px;color:#bdbdbd">Gemini API budget · 40%</div><div class="mt2 ${pat ? "pat" : ""}"><i class="ok" style="width:40%"></i></div>`;
  const open = `<div class="sec acc"><h3>${I("eye", 13)}Color vision<span class="r">Applies to the Code page, Overview, Usage and the phone</span></h3>
    <div class="opts"><div class="op"><span class="rd"></span><div class="grow"><b>Colors only</b><small>Green, amber and red dots, as today.</small></div></div>
      <div class="op on"><span class="rd"></span><div class="grow"><b>Colors and shapes</b><small>Circle, triangle, square and ring.</small></div></div>
      <div class="op"><span class="rd"></span><div class="grow"><b>Shapes and patterns</b><small>Adds stripes to meters past 80%.</small></div></div></div>
    <div class="lgd"><span>${dot("run", true)}Running</span><span>${dot("need", true)}Waiting for you</span><span>${dot("fail", true)}Failed</span><span>${dot("idle", true)}Idle</span><span class="sp"></span><span class="dim-t">Preview as</span><div class="seg4"><span>Normal</span><span class="on">Red-green (deuteranopia)</span><span>Red-green (protanopia)</span><span>Blue-yellow</span></div></div>
    <div class="pv2 sim"><div class="pvb"><div class="t3"><span>Colors only</span><span>today</span></div>${rows(false)}${meters(false)}</div><div class="pvb"><div class="t3"><span>Colors and shapes</span><span>with patterns</span></div>${rows(true)}${meters(true)}</div></div>
    <p style="font-size:12px;color:var(--dim)">Both previews use a red-green color blindness filter. With shapes, a waiting session stands out from a running one.</p></div>`;
  const filt = `<svg width="0" height="0" style="position:absolute"><filter id="deut" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="0.367 0.861 -0.228 0 0  0.280 0.673 0.047 0 0  -0.012 0.043 0.969 0 0  0 0 0 1 0"/></filter></svg>`;
  return { bodyClass: "classic", css, body: filt + classicShell("settings", { body: settingsPage("appearance", open, { only: ["general", "appearance", "account", "privacy"] }) }) };
}

export const SCREENS = {
  "answer-checks": answerChecks,
  "answer-recheck": answerRecheck,
  "loose-ends": looseEnds,
  "cite-a-chat": citeAChat,
  "checklist-to-sessions": checklistToSessions,
  "overlap-radar": overlapRadar,
  "test-baseline": testBaseline,
  "point-and-fix": pointAndFix,
  "dependency-check": dependencyCheck,
  "instructions-check": instructionsCheck,
  "finish-actions": finishActions,
  "approval-rules": approvalRules,
  "headroom-reserve": headroomReserve,
  "swipe-review": swipeReview,
  "phone-mic": phoneMic,
  "device-folders": deviceFolders,
  "device-notes": deviceNotes,
  "secret-sweep": secretSweep,
  "personal-dictionary": personalDictionary,
  "status-shapes": statusShapes,
};

export function renderScreen(idea) {
  const s = SCREENS[idea.slug]();
  return doc({ title: idea.title, bodyClass: s.bodyClass, body: s.body, css: s.css });
}
