// Ten Omnex design concepts, each a self-contained 1440x900 HTML mockup.
// Deterministic: system fonts only, no network.
const page = (css, body) => `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0} html,body{width:1440px;height:900px;overflow:hidden}
${css}</style></head><body>${body}</body></html>`;

const Q = "Why does the sync engine drop edits when two PCs save at once?";
const A1 = "Both PCs write the row with the same updated_at, so last-write-wins keeps one edit and silently drops the other.";
const A2 = "Fix: add a per-row version number, reject stale writes, and show a conflict card so you can merge.";

export const designs = [
{
  slug: "transit-map", name: "Omnex Metro", tag: "Navigation as a transit map",
  concept: "Each project is a colored subway line and each chat is a station on it. Interchanges are chats shared by two projects. You ride a line to move through a project's history; the open station expands into the chat on the right.",
  moves: ["The sidebar becomes a full map in the left two-thirds.", "Chat moves to a right-side station panel.", "Usage limits become service alerts on the line status strip."],
  ideas: ["Animate a train along the line while a task runs.", "Let lines branch when you fork a chat.", "A night-service mode when only local models are available."],
  html: page(`body{background:#f4f1ea;font-family:"Segoe UI",sans-serif;color:#1d1d1f}
  .top{height:64px;display:flex;align-items:center;gap:22px;padding:0 28px;background:#fff;border-bottom:3px solid #1d1d1f}
  .logo{font-weight:800;font-size:22px;letter-spacing:-.5px}.logo b{display:inline-grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#d62d20;color:#fff;margin-right:8px}
  .status{display:flex;gap:10px;margin-left:auto;font-size:13px}.status span{padding:6px 12px;border-radius:14px;background:#eee;font-weight:600}
  .map{position:absolute;left:0;top:64px;width:930px;height:836px}
  .panel{position:absolute;right:0;top:64px;width:510px;height:836px;background:#fff;border-left:3px solid #1d1d1f;padding:28px}
  .roundel{display:flex;align-items:center;gap:12px;margin-bottom:6px}.roundel i{width:26px;height:26px;border-radius:50%;border:6px solid #0072bc}
  h2{font-size:26px}.line{color:#0072bc;font-weight:700;font-size:13px;letter-spacing:1px;margin-bottom:20px}
  .msg{padding:14px 16px;border-radius:12px;margin-bottom:12px;font-size:15px;line-height:1.5}.u{background:#1d1d1f;color:#fff;margin-left:60px}.a{background:#eef4fb;border-left:6px solid #0072bc}
  .comp{position:absolute;left:28px;right:28px;bottom:28px;border:3px solid #1d1d1f;border-radius:30px;padding:14px 20px;font-size:15px;color:#777;display:flex}.comp b{margin-left:auto;color:#d62d20}
  .legend{position:absolute;left:40px;top:300px;background:#fff;border:2px solid #1d1d1f;padding:14px 18px;font-size:13px;line-height:1.9}.legend i{display:inline-block;width:28px;height:6px;margin-right:8px;vertical-align:middle}
  .tag{font:700 13px "Segoe UI"}`,
  `<div class="top"><div class="logo"><b>O</b>Omnex Metro</div><span style="font-size:13px;color:#666">5 lines · 42 stations</span>
   <div class="status"><span style="background:#e3f5e1">● Claude line: good service</span><span style="background:#fff2cc">● GPT line: limit resets 2h 14m</span><span>● Local line: running</span></div></div>
  <svg class="map" viewBox="0 0 930 836">
   <g fill="none" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">
    <path d="M60 140 H420 L520 240 V560 L600 640 H880" stroke="#0072bc"/>
    <path d="M60 420 H300 L420 300 H880" stroke="#d62d20"/>
    <path d="M200 760 V620 L320 500 H520 L640 380 V120" stroke="#00a651"/>
    <path d="M760 760 V520 L680 440 H520" stroke="#f7a800"/>
    <path d="M60 640 H200" stroke="#8e44ad" stroke-dasharray="2 24"/>
   </g>
   <g fill="#fff" stroke="#1d1d1f" stroke-width="5">
    ${[[60,140],[200,140],[340,140],[520,330],[520,450],[600,640],[740,640],[880,640],[60,420],[180,420],[420,300],[640,300],[880,300],[200,760],[320,500],[640,200],[640,120],[760,760],[760,600]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="11"/>`).join("")}
    <circle cx="520" cy="560" r="20" stroke-width="7"/><circle cx="520" cy="500" r="15"/><circle cx="520" cy="440" r="15"/>
   </g>
   <circle cx="520" cy="560" r="30" fill="none" stroke="#0072bc" stroke-width="3" stroke-dasharray="6 6"/>
   <g class="tag" fill="#1d1d1f">
    <text x="40" y="115">Release plan</text><text x="175" y="115">Auth refactor</text><text x="320" y="115">Logo brief</text>
    <text x="545" y="335">Tauri update</text><text x="545" y="568" font-size="16" font-weight="800" fill="#0072bc">Sync engine ▸</text>
    <text x="40" y="455">Lisbon trip</text><text x="150" y="455">Budget</text><text x="395" y="280">Ollama GPU</text><text x="615" y="280">RAG test</text><text x="840" y="280">Price list</text>
    <text x="215" y="785">SQL index</text><text x="330" y="525">Studio diff</text><text x="660" y="125">Mobile APK</text><text x="660" y="205">Pairing</text>
    <text x="780" y="785">Weekly digest</text><text x="580" y="672">Conflict cards</text><text x="720" y="672">Tests</text><text x="850" y="672">Ship 5.0</text>
    <text x="40" y="605" fill="#8e44ad">Night service (local only)</text>
   </g>
  </svg>
  <div class="legend"><i style="background:#0072bc"></i>Omnex app<br><i style="background:#d62d20"></i>Personal<br><i style="background:#00a651"></i>Developer Studio<br><i style="background:#f7a800"></i>Automation</div>
  <div class="panel"><div class="roundel"><i></i><span class="line">OMNEX APP LINE · STATION 14 OF 22</span></div><h2>Sync engine</h2><p style="color:#666;margin:4px 0 22px;font-size:14px">Claude Opus 5.5 · interchange with Developer Studio</p>
   <div class="msg u">${Q}</div><div class="msg a">${A1}</div><div class="msg a">${A2}</div>
   <div class="comp">Next stop: ask Claude…<b>●</b></div></div>`)
},
{
  slug: "mixing-desk", name: "Studio Console", tag: "Every model is a channel on a mixing desk",
  concept: "Omnex becomes an audio mixing console. Each connected model is a channel strip: the fader sets its budget share, the VU meter shows tokens used against the usage limit, and Mute/Solo enable or isolate it for Multi-AI. The chat plays on the monitor screen above.",
  moves: ["Connections, Usage and Multi-AI merge into one console.", "The chat shrinks to a monitor at the top.", "Navigation becomes the transport bar (play/pause = queue)."],
  ideas: ["Physical MIDI controller support for faders.", "Record a 'take' of a Multi-AI run and replay it.", "Peak lights flash red when a limit is close."],
  html: page(`body{background:#15161a;color:#d9dce3;font-family:"Segoe UI",sans-serif}
  .monitor{position:absolute;left:30px;right:30px;top:24px;height:330px;background:#0b1410;border:10px solid #2a2c33;border-radius:14px;padding:22px 28px;font-family:Consolas,monospace;color:#8df5b5;box-shadow:inset 0 0 60px #0f3a22}
  .monitor h3{font-size:13px;color:#4fd88d;letter-spacing:2px;margin-bottom:14px}.monitor p{font-size:16px;line-height:1.6;margin-bottom:10px}.monitor .you{color:#fff}
  .transport{position:absolute;left:30px;right:30px;top:372px;height:52px;display:flex;align-items:center;gap:10px}
  .transport button{background:#2a2c33;border:1px solid #3b3e47;color:#d9dce3;border-radius:6px;padding:10px 16px;font-size:13px;font-weight:600}
  .transport .rec{background:#c0392b;color:#fff}.transport .lcd{margin-left:auto;background:#06090c;color:#ffb347;font-family:Consolas;padding:10px 18px;border-radius:6px;font-size:16px}
  .desk{position:absolute;left:30px;right:30px;top:440px;bottom:24px;display:flex;gap:10px;background:linear-gradient(#2b2d34,#1e2026);border-radius:12px;padding:16px}
  .ch{flex:1;background:#24262d;border-radius:8px;display:flex;flex-direction:column;align-items:center;padding:12px 8px;gap:10px;border:1px solid #33363e}
  .knob{width:38px;height:38px;border-radius:50%;background:radial-gradient(#5a5e69,#2a2c33);border:2px solid #111;position:relative}.knob:after{content:"";position:absolute;left:17px;top:3px;width:3px;height:12px;background:#ffb347}
  .ms{display:flex;gap:4px}.ms span{font-size:11px;font-weight:700;padding:4px 7px;border-radius:4px;background:#3b3e47}.ms .on{background:#f1c40f;color:#111}.ms .mute{background:#c0392b;color:#fff}
  .fadewrap{flex:1;display:flex;gap:10px;width:100%;justify-content:center}
  .track{width:8px;background:#0d0e11;border-radius:4px;position:relative}.cap{position:absolute;left:-18px;width:44px;height:26px;background:linear-gradient(#e9ebef,#9da3ad);border-radius:4px;border-bottom:4px solid #555}
  .vu{width:12px;background:#0d0e11;border-radius:3px;display:flex;flex-direction:column-reverse;padding:2px;gap:2px}.vu i{height:7px;border-radius:1px}
  .name{font-size:13px;font-weight:700;text-align:center}.sub{font-size:11px;color:#8b909b}.scribble{background:#f5e6a8;color:#222;font-size:11px;padding:3px 8px;border-radius:2px;transform:rotate(-2deg);font-weight:600}`,
  `<div class="monitor"><h3>▶ MONITOR · CH 1 CLAUDE OPUS 5.5 · SOLO</h3><p class="you">&gt; ${Q}</p><p>${A1}</p><p>${A2}</p><p style="color:#4fd88d">▌</p></div>
  <div class="transport"><button>⏮ History</button><button>▶ Run queue</button><button>⏸ Pause all</button><button class="rec">● Rec take</button><button>⇄ Routing</button><button>⚙ Settings</button><div class="lcd">TOKENS 48,210 · $1.84 · 02:14:09 TO RESET</div></div>
  <div class="desk">${[
    ["Claude Opus","Anthropic",0.72,0.62,"on"],["GPT-5","OpenAI",0.55,0.9,""],["Gemini 4","Google",0.4,0.35,""],["Llama 3.3","Ollama · local",0.85,0.2,""],
    ["Qwen3","LM Studio",0.3,0.15,"mute"],["DeepSeek","DeepSeek",0.2,0.5,""],["OmniRoute","Gateway",0.6,0.4,""],["Master","Budget $40/mo",0.66,0.46,""]
  ].map(([n,s,f,v,st],i)=>`<div class="ch" style="${i===7?"background:#2d2a22;border-color:#5a4c25":""}"><div class="knob"></div><div class="knob" style="transform:rotate(${i*35-60}deg)"></div>
    <div class="ms"><span class="${st==="mute"?"mute":""}">M</span><span class="${st==="on"?"on":""}">S</span></div>
    <div class="fadewrap"><div class="track"><div class="cap" style="top:${(1-f)*85}%"></div></div><div class="vu">${Array.from({length:22},(_,k)=>`<i style="background:${k/22<v?(k>17?"#e74c3c":k>13?"#f1c40f":"#2ecc71"):"#1c1e23"}"></i>`).join("")}</div></div>
    <div class="scribble">${i===1?"LIMIT 90%":i===3?"FREE":i===7?"MASTER":"ch "+(i+1)}</div><div class="name">${n}</div><div class="sub">${s}</div></div>`).join("")}</div>`)
},
{
  slug: "departure-board", name: "Departures", tag: "Tasks on an airport split-flap board",
  concept: "Automation becomes the home screen: a split-flap departure board lists every queued task with its model, scheduled time and status (Boarding, Delayed by usage limit, Departed). Chats are 'gates': selecting a row opens its gate announcement with the live conversation.",
  moves: ["Automation queue becomes the main screen instead of chat.", "Usage-limit waits read as flight delays with a new time.", "Chat moves into a lower gate panel."],
  ideas: ["Flip animation and soft clack sound on status changes.", "An Arrivals board for finished results.", "A second-monitor kiosk mode."],
  html: page(`body{background:#101215;color:#f4d03f;font-family:"Segoe UI",sans-serif}
  .hdr{display:flex;align-items:center;gap:20px;padding:22px 34px}.hdr h1{font:800 38px "Segoe UI";letter-spacing:4px;color:#fff}.plane{font-size:36px;color:#fff}
  .clock{margin-left:auto;font:700 34px Consolas;color:#fff;background:#000;padding:6px 16px;border-radius:6px}
  .tabs{display:flex;gap:8px;padding:0 34px 16px}.tabs span{padding:8px 16px;background:#1e2228;color:#cfd3da;border-radius:6px;font-weight:600;font-size:14px}.tabs .on{background:#f4d03f;color:#111}
  table{width:calc(100% - 68px);margin:0 34px;border-collapse:separate;border-spacing:0 6px}
  th{text-align:left;color:#9aa0a8;font-size:13px;letter-spacing:2px;padding:0 10px}
  td{background:#000;padding:0}td div{display:flex;gap:3px;padding:6px 8px}
  .f{display:inline-grid;place-items:center;width:24px;height:36px;background:linear-gradient(#26292e 50%,#1b1d21 50%);color:#f4d03f;font:700 20px Consolas;border-radius:3px;position:relative}
  .f:after{content:"";position:absolute;left:0;right:0;top:50%;height:1px;background:#000}
  .st-b .f{color:#2ecc71}.st-d .f{color:#e74c3c}.st-x .f{color:#9aa0a8}
  tr.sel td{outline:2px solid #f4d03f}
  .gate{position:absolute;left:34px;right:34px;bottom:26px;height:250px;background:#1a1d22;border-radius:12px;display:flex;overflow:hidden}
  .gnum{width:200px;background:#f4d03f;color:#111;display:grid;place-items:center;text-align:center;font-weight:800}.gnum b{font-size:72px;display:block;line-height:1}
  .ann{padding:22px 28px;color:#e8eaed;flex:1;font-size:16px;line-height:1.55}.ann .q{color:#f4d03f;font-weight:600;margin-bottom:8px}
  .comp{margin-top:14px;background:#000;border-radius:8px;padding:12px 16px;color:#777;font-size:15px}`,
  (()=>{const flap=s=>s.toUpperCase().padEnd(Math.max(s.length,1)).split("").map(c=>`<span class="f">${c===" "?"&nbsp;":c}</span>`).join("");
   const rows=[["21:40","SYNC FIX","CLAUDE","G14","BOARDING","b"],["22:05","NIGHT TESTS","LLAMA 3.3","G03","ON TIME",""],["23:15","PR REVIEW","GPT-5","G22","DELAY 01:10","d"],["00:30","DOCS PASS","GEMINI 4","G07","ON TIME",""],["02:30","DB BACKUP","LOCAL","G01","SCHEDULED",""],["19:10","PRICE LIST","DEEPSEEK","G09","DEPARTED","x"]];
   return `<div class="hdr"><span class="plane">✈</span><h1>DEPARTURES</h1><span style="color:#9aa0a8">Omnex task board · 6 tasks · 1 delayed by usage limit</span><span class="clock">21:38</span></div>
   <div class="tabs"><span class="on">Departures</span><span>Arrivals (results)</span><span>Gates (chats)</span><span>Airlines (providers)</span><span>Settings</span></div>
   <table><tr><th>TIME</th><th>TASK</th><th>MODEL</th><th>GATE</th><th>STATUS</th></tr>
   ${rows.map(r=>`<tr class="${r[0]==="21:40"?"sel":""} st-${r[5]}"><td><div>${flap(r[0])}</div></td><td><div>${flap(r[1].padEnd(11))}</div></td><td><div>${flap(r[2].padEnd(9))}</div></td><td><div>${flap(r[3])}</div></td><td class="st-${r[5]}"><div>${flap(r[4].padEnd(11))}</div></td></tr>`).join("")}</table>
   <div class="gate"><div class="gnum"><div>GATE<b>14</b>Claude Opus 5.5</div></div><div class="ann"><div class="q">Now boarding: ${Q}</div>${A1} ${A2}<div class="comp">Make an announcement to gate 14…</div></div></div>`})())
},
{
  slug: "node-graph", name: "Patchbay", tag: "Chats as wired nodes in a graph",
  concept: "Every prompt, model, file and tool is a node, and wires carry text between them. A normal chat is just Prompt → Model → Output; a review chain is a longer wire. The conversation lives inside the output node, so building a workflow and chatting are the same act.",
  moves: ["No pages: everything is a node on one grid.", "Model picker becomes dragging a model node in.", "Settings and budgets become node properties in the right inspector."],
  ideas: ["Save any sub-graph as a reusable block.", "Wires glow while data flows and show token counts.", "Mini-map in the corner for huge graphs."],
  html: page(`body{background:#1b1d23;background-image:radial-gradient(#2c2f38 1.2px,transparent 1.2px);background-size:24px 24px;color:#e6e8ee;font-family:"Segoe UI",sans-serif}
  .bar{position:absolute;left:0;right:0;top:0;height:48px;background:#121318;display:flex;align-items:center;gap:16px;padding:0 20px;font-size:13px;border-bottom:1px solid #2c2f38}
  .bar b{font-size:16px;color:#7aa2ff}.bar span{color:#9097a6}.run{margin-left:auto;background:#3ecf8e;color:#08130d;padding:7px 16px;border-radius:6px;font-weight:700}
  .palette{position:absolute;left:16px;top:66px;width:180px;background:#121318;border:1px solid #2c2f38;border-radius:10px;padding:12px;font-size:13px}
  .palette div{padding:8px 10px;border-radius:6px;margin-bottom:4px;background:#1f2129;display:flex;gap:8px;align-items:center}.palette i{width:10px;height:10px;border-radius:3px}
  .node{position:absolute;background:#23262f;border:1px solid #3a3e4a;border-radius:10px;width:260px;box-shadow:0 10px 30px #0006;font-size:13px}
  .node h4{padding:9px 12px;border-radius:10px 10px 0 0;font-size:13px;display:flex;justify-content:space-between}.node .b{padding:10px 12px;color:#c3c8d4;line-height:1.5}
  .port{position:absolute;width:14px;height:14px;border-radius:50%;border:3px solid #1b1d23;top:44px}.in{left:-8px}.out{right:-8px}
  .insp{position:absolute;right:16px;top:66px;width:250px;bottom:16px;background:#121318;border:1px solid #2c2f38;border-radius:10px;padding:16px;font-size:13px}
  .insp h3{font-size:14px;margin-bottom:12px}.row{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #23262f;color:#9097a6}.row b{color:#e6e8ee}
  .mini{position:absolute;right:282px;bottom:16px;width:160px;height:100px;background:#121318cc;border:1px solid #2c2f38;border-radius:8px}`,
  `<div class="bar"><b>◆ Omnex Patchbay</b><span>Graph: Sync engine fix</span><span>· 6 nodes · 7 wires</span><span>· est. $0.21</span><div class="run">▶ Run graph</div></div>
  <div class="palette"><div style="font-weight:700;background:none">Add node</div><div><i style="background:#7aa2ff"></i>Prompt</div><div><i style="background:#c792ea"></i>Model</div><div><i style="background:#3ecf8e"></i>Output / chat</div><div><i style="background:#f7b955"></i>File / repo</div><div><i style="background:#ff6b6b"></i>Approval gate</div><div><i style="background:#5ad1e6"></i>Tool / MCP</div><div><i style="background:#9097a6"></i>Note</div></div>
  <svg style="position:absolute;left:0;top:0" width="1440" height="900" fill="none" stroke-width="3">
   <path d="M480 160 C560 160 520 300 600 300" stroke="#7aa2ff"/><path d="M480 420 C540 420 540 320 600 320" stroke="#f7b955"/>
   <path d="M860 310 C920 310 880 210 920 210" stroke="#c792ea"/><path d="M860 330 C960 330 860 520 920 520" stroke="#c792ea" stroke-dasharray="8 6"/>
   <path d="M860 330 C900 330 560 450 600 600" stroke="#ff6b6b" stroke-dasharray="4 6"/><path d="M1170 520 C1200 640 880 640 850 600" stroke="#ff6b6b" stroke-dasharray="4 6"/>
  </svg>
  <div class="node" style="left:220px;top:110px"><h4 style="background:#2a3558">Prompt <span>✎</span></h4><div class="b">${Q}</div><i class="port out" style="background:#7aa2ff"></i></div>
  <div class="node" style="left:220px;top:370px"><h4 style="background:#4a3a1c">Repo files <span>3 files</span></h4><div class="b">src-tauri/src/sync.rs<br>src-tauri/src/storage.rs<br>migrations/v11.sql</div><i class="port out" style="background:#f7b955"></i></div>
  <div class="node" style="left:600px;top:256px"><h4 style="background:#3d2c55">Claude Opus 5.5 <span>$0.14</span></h4><div class="b">Temperature 0.3 · 200k ctx<br>Budget cap $0.50</div><i class="port in" style="background:#7aa2ff"></i><i class="port out" style="background:#c792ea"></i></div>
  <div class="node" style="left:920px;top:110px;width:250px"><h4 style="background:#1c4a36">Output · chat <span>live</span></h4><div class="b">${A1}<br><br>${A2}</div><i class="port in" style="background:#c792ea"></i></div>
  <div class="node" style="left:920px;top:470px;width:250px"><h4 style="background:#3d2c55">GPT-5 reviewer <span>$0.07</span></h4><div class="b">"Agree. Also add a test for simultaneous saves."</div><i class="port in" style="background:#c792ea"></i></div>
  <div class="node" style="left:600px;top:560px;width:250px"><h4 style="background:#5a2626">Approval gate</h4><div class="b">Apply patch to repo? Needs your OK.</div></div>
  <div class="mini"><svg width="160" height="100"><g fill="#3a3e4a"><rect x="20" y="15" width="26" height="12"/><rect x="20" y="45" width="26" height="12"/><rect x="62" y="30" width="26" height="12"/><rect x="62" y="68" width="26" height="12" fill="#5a2626"/><rect x="104" y="15" width="26" height="14" fill="#1c4a36"/><rect x="104" y="55" width="26" height="12"/></g><rect x="10" y="8" width="130" height="84" fill="none" stroke="#7aa2ff"/></svg></div>
  <div class="insp"><h3>Inspector · Claude Opus 5.5</h3><div class="row">Provider<b>Anthropic</b></div><div class="row">Context<b>200k</b></div><div class="row">Memory<b>Project</b></div><div class="row">Privacy<b>Redact secrets</b></div><div class="row">Fallback<b>Llama 3.3</b></div><div class="row">Usage<b>62% · 2h 14m</b></div><div class="row">Cost so far<b>$0.14</b></div></div>`)
},
{
  slug: "model-matrix", name: "Answer Sheet", tag: "A spreadsheet where rows are prompts and columns are models",
  concept: "Chat as a spreadsheet. Each row is a prompt, each column is a model, and each cell holds that model's answer with its cost and your score. The formula bar is the composer. Sheet tabs at the bottom replace the page navigation.",
  moves: ["Multi-AI becomes the default view, not a separate page.", "Navigation moves to sheet tabs at the bottom.", "Costs and scores become sortable columns."],
  ideas: ["Fill-down a prompt to run it across all models.", "Conditional formatting by cost or score.", "Export the sheet as CSV or an eval report."],
  html: page(`body{background:#fff;font-family:"Segoe UI",sans-serif;color:#202124;font-size:13px}
  .ribbon{height:40px;background:#1e7a46;color:#fff;display:flex;align-items:center;gap:20px;padding:0 16px;font-weight:600}.ribbon span{opacity:.85;font-weight:400}
  .tools{height:38px;border-bottom:1px solid #dadce0;display:flex;align-items:center;gap:6px;padding:0 12px;background:#f8f9fa}.tools span{padding:4px 9px;border-radius:4px;background:#fff;border:1px solid #dadce0}
  .fx{height:44px;border-bottom:1px solid #dadce0;display:flex;align-items:center}.fx .ref{width:80px;text-align:center;border-right:1px solid #dadce0;font-weight:600}.fx .f{padding:0 12px;color:#5f6368;font-style:italic;width:40px}.fx .v{flex:1;font-size:15px}
  table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border:1px solid #e0e0e0;padding:8px;vertical-align:top;overflow:hidden}
  th{background:#f1f3f4;font-weight:600;color:#5f6368;height:26px;padding:4px}th.rn{width:40px}
  .h td{background:#e8f0fe;font-weight:700}.cell{line-height:1.4;height:104px}.meta{display:flex;justify-content:space-between;margin-top:6px;font-size:11px;color:#5f6368}
  .best{background:#e6f4ea}.bad{background:#fce8e6}.sel{outline:2px solid #1a73e8;outline-offset:-2px}
  .tabs{position:absolute;bottom:0;left:0;right:0;height:38px;background:#f1f3f4;border-top:1px solid #dadce0;display:flex;align-items:end;gap:2px;padding:0 10px}
  .tabs span{padding:8px 16px;background:#e8eaed;border-radius:6px 6px 0 0}.tabs .on{background:#fff;color:#1e7a46;font-weight:700;border-bottom:3px solid #1e7a46}
  .star{color:#f9ab00}`,
  (()=>{const models=["Claude Opus 5.5","GPT-5","Gemini 4","Llama 3.3 (local)"];
  const rows=[[Q,[A1,"Both writes share the same timestamp, so one is overwritten without warning.","It's likely clock skew between PCs; sync NTP first.","The last save wins; add versioning."],[0.14,0.11,0.06,0],[5,4,2,3]],
   ["Write a migration adding a version column","ALTER TABLE ... ADD COLUMN version INTEGER NOT NULL DEFAULT 0; plus trigger","ALTER TABLE rows ADD version int default 0;","Here is a migration in Prisma syntax…","ALTER TABLE ADD version;"],
   ["Draft a test for two simultaneous saves","#[tokio::test] async fn concurrent_saves_conflict() { … }","it('rejects stale write', …)","def test_conflict(): …","fn test() { /* TODO */ }"],
   ["Summarize the fix for the changelog","Sync no longer drops edits saved on two PCs at once; you'll see a conflict card.","Fixed a sync race.","Improvements to sync reliability.","Sync fix."]];
  const fix=r=>Array.isArray(r[1])?r:[r[0],r.slice(1,5),[0.05,0.04,0.03,0],[5,3,1,2]];
  return `<div class="ribbon">▦ Omnex Answer Sheet<span>Project: Omnex app · Sheet: Sync engine</span><span style="margin-left:auto">Total $0.62 · Claude 62% used · resets 2h 14m</span></div>
  <div class="tools"><span>▶ Run row</span><span>⇣ Fill down to all models</span><span>＋ Model column</span><span>⇅ Sort by score</span><span>Σ Cost</span><span>⤓ Export CSV</span></div>
  <div class="fx"><div class="ref">A6</div><div class="f">ƒx</div><div class="v">Ask all models: What's the safest way to roll this out to both PCs?</div></div>
  <table><tr><th class="rn"></th><th style="width:250px">A · Prompt</th>${models.map((m,i)=>`<th>${"BCDE"[i]} · ${m}</th>`).join("")}</tr>
  ${rows.map(fix).map((r,i)=>`<tr><th class="rn">${i+2}</th><td class="cell" style="font-weight:600">${r[0]}</td>${r[1].map((a,j)=>`<td class="cell ${r[3][j]===5?"best":r[3][j]===1?"bad":""} ${i===0&&j===0?"sel":""}">${a}<div class="meta"><span>$${r[2][j].toFixed(2)}</span><span class="star">${"★".repeat(r[3][j])}${"☆".repeat(5-r[3][j])}</span></div></td>`).join("")}</tr>`).join("")}
  <tr><th class="rn">6</th><td class="cell sel" style="color:#1a73e8">What's the safest way to roll this out to both PCs?</td><td class="cell" style="color:#9aa0a6">running…</td><td class="cell" style="color:#9aa0a6">queued</td><td class="cell" style="color:#9aa0a6">queued</td><td class="cell" style="color:#9aa0a6">queued</td></tr></table>
  <div class="tabs"><span class="on">Sync engine</span><span>Overview</span><span>Automation</span><span>Local models</span><span>Usage</span><span>Settings</span><span>＋</span></div>`})())
},
{
  slug: "receipt", name: "Receipt Roll", tag: "Every answer prints as an itemized receipt",
  concept: "Built around cost awareness. Each exchange prints onto a paper receipt roll with line items for input tokens, output tokens, attachments and the total. The left side is a register-style keypad for switching pages and models; the right is the running daily tally.",
  moves: ["Cost moves from a corner chip to the center of the design.", "Navigation becomes big keypad buttons.", "Usage limits appear as a 'till float' running down."],
  ideas: ["Tear off a receipt to save it as a note.", "Monthly 'Z report' summary.", "Receipts for local models show $0.00 with energy used."],
  html: page(`body{background:#d9cbb4;font-family:"Segoe UI",sans-serif;color:#2b2622}
  .reg{position:absolute;left:40px;top:40px;width:360px;bottom:40px;background:#3b3a3f;border-radius:22px;padding:26px;box-shadow:0 16px 0 #29282c}
  .lcd{background:#9fb18a;color:#1d2618;font:700 28px Consolas;padding:16px 18px;border-radius:8px;text-align:right;box-shadow:inset 0 3px 8px #0005;margin-bottom:22px}.lcd small{display:block;font-size:13px;text-align:left}
  .keys{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.keys span{background:#eae5db;border-radius:10px;padding:16px 6px;text-align:center;font-weight:700;font-size:13px;box-shadow:0 5px 0 #a39c90}
  .keys .k2{background:#e9b949;box-shadow:0 5px 0 #a8822c}.keys .k3{background:#d65a4a;color:#fff;box-shadow:0 5px 0 #8f3428}.keys .wide{grid-column:span 3}
  .roll{position:absolute;left:470px;top:0;width:470px;height:900px;background:#fffdf8;padding:40px 36px;font-family:Consolas,monospace;font-size:14px;line-height:1.55;box-shadow:0 0 30px #0003;
   -webkit-mask:linear-gradient(#000,#000) top/100% calc(100% - 14px) no-repeat,radial-gradient(circle at 10px 0,transparent 8px,#000 8.5px) bottom/20px 14px repeat-x}
  .c{text-align:center}.dash{border-top:2px dashed #b8b0a3;margin:12px 0}.li{display:flex;justify-content:space-between}.big{font-size:20px;font-weight:700}
  .tally{position:absolute;right:40px;top:40px;width:400px;background:#f6efe2;border-radius:6px;padding:24px;font-size:14px;box-shadow:0 8px 20px #0002;transform:rotate(1.2deg)}
  .tally h3{font-family:Georgia,serif;font-size:22px;margin-bottom:10px}.bar{height:16px;border-radius:8px;background:#e1d6c3;margin:6px 0 14px;overflow:hidden}.bar i{display:block;height:100%}
  .note{position:absolute;right:70px;bottom:60px;width:330px;background:#fff59d;padding:18px;font-family:"Comic Sans MS",cursive;font-size:15px;transform:rotate(-3deg);box-shadow:0 8px 16px #0003}`,
  `<div class="reg"><div class="lcd"><small>TODAY · CLAUDE OPUS 5.5</small>$1.84</div><div class="keys">
   <span>CHAT</span><span>TASKS</span><span>MODELS</span><span>USAGE</span><span>STUDIO</span><span>MEMORY</span><span class="k2">CLAUDE</span><span class="k2">GPT-5</span><span class="k2">LOCAL</span>
   <span>MULTI</span><span>FILES</span><span>SET</span><span class="k3 wide">▶ SEND PROMPT</span><span class="wide" style="background:#c8c2b6">VOID LAST · BRANCH · TEAR OFF</span></div><div style="margin-top:26px;color:#cfcad2;font:13px Consolas;line-height:2"><div style="color:#e9b949;font-weight:700">RECENT RECEIPTS</div>#0411 Studio diff ....... $0.42<br>#0410 Price list ........ $0.09<br>#0409 Ollama GPU ........ $0.00<br>#0408 Lisbon trip ....... $0.21<br>#0407 PR review ......... $0.66</div></div>
  <div class="roll"><div class="c big">OMNEX</div><div class="c">AI desk · Chat #0412 · 21:38</div><div class="c">Project: Omnex app</div><div class="dash"></div>
   <div>YOU:</div><div>${Q}</div><div class="dash"></div><div>CLAUDE OPUS 5.5:</div><div>${A1}</div><div style="margin-top:8px">${A2}</div><div class="dash"></div>
   <div class="li"><span>Input tokens   2,140 @ $15/M</span><span>$0.032</span></div><div class="li"><span>Output tokens    412 @ $75/M</span><span>$0.031</span></div><div class="li"><span>Context (3 files)</span><span>$0.077</span></div><div class="li"><span>Cache discount</span><span>-$0.012</span></div>
   <div class="dash"></div><div class="li big"><span>TOTAL</span><span>$0.128</span></div><div class="li"><span>Saved vs GPT-5</span><span>$0.021</span></div><div class="dash"></div>
   <div class="c">USAGE FLOAT: 38% LEFT · RESET 23:52</div><div class="c" style="margin-top:8px">*** THANK YOU · KEEP THIS FOR YOUR RECORDS ***</div>
   <div class="dash"></div><div>YOU:</div><div>Write the migration too.</div><div style="color:#aaa">printing…</div></div>
  <div class="tally"><h3>Daily tally</h3><div>Claude Max · 62% used</div><div class="bar"><i style="width:62%;background:#d65a4a"></i></div><div>ChatGPT Plus · 90% used</div><div class="bar"><i style="width:90%;background:#e9b949"></i></div><div>API budget · $11.40 of $40</div><div class="bar"><i style="width:29%;background:#5b8c5a"></i></div><div>Local models · 1.2 kWh · $0.18 power</div><div class="bar"><i style="width:12%;background:#6b7fa6"></i></div></div>
  <div class="note">Remember: GPT-5 resets at 23:52. Queue the PR review for then!</div>`)
},
{
  slug: "comic", name: "Panel by Panel", tag: "Conversations told as a comic strip",
  concept: "A playful layout where each turn of a conversation is a comic panel with speech balloons. You and each model have a character. Navigation is a row of chapter tabs, and automation shows as a 'meanwhile…' caption panel.",
  moves: ["Messages become panels on a grid rather than a list.", "Model switches become new characters entering the scene.", "Status messages become narration captions."],
  ideas: ["Pick or generate characters for each model.", "Export a chat as a shareable comic page.", "A 'previously on…' recap panel for long chats."],
  html: page(`body{background:#fff8e7;font-family:"Comic Sans MS","Segoe UI",sans-serif;color:#111}
  .top{display:flex;align-items:center;gap:14px;padding:18px 30px}.title{font:900 44px Impact,"Arial Black",sans-serif;color:#e63946;-webkit-text-stroke:2px #111;letter-spacing:2px;transform:rotate(-2deg)}
  .chaps{display:flex;gap:8px;margin-left:30px}.chaps span{border:3px solid #111;padding:6px 14px;background:#fff;font-weight:700;font-size:14px;box-shadow:4px 4px 0 #111}.chaps .on{background:#ffd60a}
  .grid{position:absolute;left:30px;right:30px;top:100px;bottom:120px;display:grid;grid-template-columns:1.1fr 1fr 1fr;grid-template-rows:1fr 1fr;gap:16px}
  .p{border:5px solid #111;background:#fff;position:relative;overflow:hidden;background-image:radial-gradient(#0000001a 1.6px,transparent 1.6px);background-size:10px 10px}
  .cap{position:absolute;left:0;top:0;background:#ffd60a;border-right:4px solid #111;border-bottom:4px solid #111;padding:6px 12px;font-weight:700;font-size:14px}
  .bal{position:absolute;background:#fff;border:3px solid #111;border-radius:50% / 40%;padding:22px 26px;font-size:15px;line-height:1.35;text-align:center}
  .char{position:absolute;bottom:-10px;width:120px;height:150px;border:4px solid #111;border-radius:60px 60px 10px 10px}.char:before,.char:after{content:"";position:absolute;top:44px;width:16px;height:16px;border-radius:50%;background:#111}.char:before{left:28%}.char:after{right:28%}
  .boom{position:absolute;font:900 40px Impact;color:#ffd60a;-webkit-text-stroke:2px #111;transform:rotate(-12deg)}
  .comp{position:absolute;left:30px;right:30px;bottom:26px;height:74px;border:5px solid #111;background:#fff;display:flex;align-items:center;padding:0 20px;font-size:18px;box-shadow:8px 8px 0 #111}.comp b{margin-left:auto;background:#e63946;color:#fff;border:3px solid #111;padding:8px 20px;font-family:Impact;letter-spacing:1px}`,
  `<div class="top"><div class="title">OMNEX!</div><div class="chaps"><span class="on">Ch. 14 · Sync engine</span><span>Ch. 13 · Studio</span><span>Tasks</span><span>Models</span><span>Usage</span><span>Settings</span></div></div>
  <div class="grid">
   <div class="p" style="grid-row:span 2;background-color:#cdeffd"><div class="cap">Late one night at the PC…</div><div class="bal" style="left:30px;top:80px;width:320px">${Q}</div><div class="char" style="left:150px;background:#ffb4a2"></div></div>
   <div class="p" style="background-color:#e9d8fd"><div class="cap">Claude Opus 5.5 arrives!</div><div class="bal" style="left:20px;top:46px;width:290px">${A1}</div><div class="char" style="right:20px;background:#c77dff;width:90px;height:100px"></div></div>
   <div class="p" style="background-color:#d8f3dc"><div class="boom" style="right:30px;top:20px">FIX!</div><div class="bal" style="left:20px;top:70px;width:290px">${A2}</div><div class="char" style="left:10px;background:#c77dff;width:80px;height:90px"></div></div>
   <div class="p" style="background-color:#fff1c1"><div class="cap">Meanwhile, in Automation…</div><div class="bal" style="left:24px;top:56px;width:280px;border-radius:12px">GPT-5 is out of usage. Its PR review starts again at 23:52.</div><div class="char" style="right:16px;background:#90e0ef;width:90px;height:100px"></div></div>
   <div class="p" style="background-color:#ffd6e0"><div class="cap">To be continued…</div><div class="bal" style="left:40px;top:70px;width:260px">"Shall I write the migration and a test next?"</div><div class="char" style="right:16px;background:#c77dff;width:90px;height:100px"></div></div>
  </div>
  <div class="comp">What do you say next?…<b>SEND!</b></div>`)
},
{
  slug: "binder", name: "Ring Binder", tag: "A physical binder with tab dividers",
  concept: "A tactile, skeuomorphic notebook. Pages sit in a ring binder; the colored tab dividers sticking out of the right edge are the navigation. Chats are written on lined paper, usage limits are a sticky note, and queued tasks are paper-clipped index cards.",
  moves: ["Navigation moves to tabs on the right edge.", "The open chat looks like a handwritten page.", "Tasks become index cards clipped to the inside cover."],
  ideas: ["Page-turn animation between chats.", "Highlighter tool that saves quotes to memory.", "Doodle margin for sketching while you think."],
  html: page(`body{background:#5b4636;background-image:repeating-linear-gradient(90deg,#5b4636 0 18px,#614b3a 18px 36px);font-family:"Segoe UI",sans-serif}
  .cover{position:absolute;left:40px;top:30px;width:430px;height:840px;background:#1f4e5f;border-radius:14px 0 0 14px;padding:30px;box-shadow:0 20px 40px #0006}
  .cover h2{color:#e9f1f2;font-family:Georgia,serif;font-size:26px;margin-bottom:18px}
  .card{background:#fffdf5;padding:14px 16px 14px;margin-bottom:16px;border-radius:2px;background-image:linear-gradient(#e85d5d 0 0),repeating-linear-gradient(#fffdf5 0 22px,#cfe3f1 22px 23px);background-size:100% 2px,100% 100%;background-repeat:no-repeat;background-position:0 38px,0 0;font-size:14px;line-height:23px;position:relative;box-shadow:0 4px 8px #0004}
  .card b{display:block}.clip{position:absolute;right:20px;top:-14px;width:16px;height:44px;border:3px solid #b9c1c7;border-radius:8px}
  .rings{position:absolute;left:470px;top:30px;height:840px;width:40px;display:flex;flex-direction:column;justify-content:space-around;align-items:center;z-index:3}.rings i{width:56px;height:26px;border:6px solid #c9ced3;border-radius:14px;background:transparent}
  .paper{position:absolute;left:480px;top:30px;width:820px;height:840px;background:#fffef9;border-radius:0 6px 6px 0;padding:50px 60px 40px 110px;
   background-image:linear-gradient(90deg,transparent 88px,#f2a1a1 88px,#f2a1a1 90px,transparent 90px),repeating-linear-gradient(#fffef9 0 33px,#bcd6ea 33px 34px);font-family:"Segoe Print","Comic Sans MS",cursive;font-size:19px;line-height:34px;color:#24364b;box-shadow:0 20px 40px #0006}
  .paper h1{font-size:28px;line-height:68px;color:#1f4e5f}.you{color:#9b2c2c}.hl{background:linear-gradient(transparent 55%,#fff176 55%)}
  .tabs{position:absolute;left:1300px;top:70px;display:flex;flex-direction:column;gap:10px}.tabs span{width:110px;padding:14px 12px;border-radius:0 10px 10px 0;font-weight:700;font-size:14px;color:#222;box-shadow:3px 3px 6px #0004}
  .sticky{position:absolute;left:1060px;top:600px;width:230px;height:200px;background:#ffe066;padding:18px;font-family:"Comic Sans MS",cursive;font-size:16px;transform:rotate(4deg);box-shadow:0 10px 18px #0004;z-index:4}`,
  `<div class="cover"><h2>Task cards</h2>
   <div class="card"><i class="clip"></i><b>21:40 · Sync fix</b>Claude · running · $0.13</div>
   <div class="card"><i class="clip"></i><b>22:05 · Night tests</b>Llama 3.3 local · queued</div>
   <div class="card"><i class="clip"></i><b>23:52 · PR review</b>GPT-5 · waiting for usage reset</div>
   <div class="card"><b>02:30 · DB backup</b>Server · nightly</div></div>
  <div class="rings"><i></i><i></i><i></i><i></i><i></i></div>
  <div class="paper"><h1>Sync engine · Nov 28</h1><div class="you">Me: ${Q}</div><div>Claude: <span class="hl">${A1}</span></div><div>${A2}</div><div class="you">Me: write the migration next…</div><div style="color:#9aa">▏</div></div>
  <div class="tabs">${[["Chats","#ff8fab"],["Projects","#ffd166"],["Tasks","#06d6a0"],["Models","#8ecae6"],["Studio","#cdb4db"],["Usage","#f4a261"],["Memory","#b5e48c"],["Settings","#d9d9d9"]].map(([t,c],i)=>`<span style="background:${c};${i===0?"width:130px":""}">${t}</span>`).join("")}</div>
  <div class="sticky"><b>Usage</b><br>Claude 62%<br>GPT-5 90% (resets 23:52)<br>Budget $11 / $40</div>`)
},
{
  slug: "periodic", name: "Elements", tag: "Models laid out as a periodic table",
  concept: "The model picker is the home screen: every model you can use is an element tile grouped by provider family, with context size as its number and price as its weight. Pick one or more tiles to start a 'reaction' (a chat or Multi-AI run) in the bench below.",
  moves: ["Model choice moves from a dropdown to the main view.", "Chat sits in a lower 'bench' panel.", "Local models form their own group, colored by speed on your hardware."],
  ideas: ["Combine two tiles to create a Multi-AI preset.", "Tiles dim when a model is rate-limited.", "Hover a tile to see your personal stats for it."],
  html: page(`body{background:#0f1724;color:#e8eef8;font-family:"Segoe UI",sans-serif}
  .hdr{display:flex;align-items:baseline;gap:16px;padding:22px 36px 10px}.hdr h1{font-size:30px;font-weight:300;letter-spacing:6px}.hdr span{color:#8aa0bd;font-size:14px}
  .legend{margin-left:auto;display:flex;gap:14px;font-size:12px}.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px}
  .table{position:absolute;left:36px;top:76px;display:grid;grid-template-columns:repeat(12,104px);grid-auto-rows:96px;gap:8px}
  .el{border-radius:8px;padding:8px 10px;position:relative;color:#0d1420}.el .n{font-size:12px;font-weight:700}.el .s{font-size:30px;font-weight:800;line-height:1.05}.el .nm{font-size:11px;font-weight:600}.el .w{position:absolute;right:8px;top:8px;font-size:11px;font-weight:700}
  .sel{outline:4px solid #fff;outline-offset:2px}.dim{opacity:.35}
  .bench{position:absolute;left:36px;right:36px;bottom:26px;height:300px;background:#18233a;border-radius:14px;display:flex;overflow:hidden;border:1px solid #2a3a5a}
  .flask{width:260px;background:#121b2d;padding:22px;font-size:14px;color:#8aa0bd}.flask b{display:block;color:#fff;font-size:20px;margin:6px 0 14px}
  .chat{flex:1;padding:22px 28px;font-size:15px;line-height:1.55}.u{color:#9ad1ff;margin-bottom:8px}.comp{margin-top:16px;background:#0f1724;border-radius:10px;padding:12px 16px;color:#6b7f9e}`,
  (()=>{const fam={a:"#f4a261",o:"#90e0ef",g:"#b9fbc0",l:"#ffd6a5",m:"#cdb4db",d:"#a0c4ff",x:"#e0e0e0"};
  const els=[[1,1,"Op","Opus 5.5","a",200,"$75"],[1,2,"Sn","Sonnet 5.5","a",200,"$15"],[2,1,"Hk","Haiku 5.5","a",200,"$4"],[2,2,"Fb","Fable 5.2","a",200,"$20"],
   [1,11,"G5","GPT-5","o",256,"$40"],[1,12,"Gm","GPT-5 mini","o",256,"$4"],[2,11,"o4","o4","o",200,"$60"],[2,12,"Cx","Codex","o",256,"$30"],
   [3,3,"Ca","Gemini Carbon","g",1000,"$10"],[3,4,"Ar","Gemini Argon","g",1000,"$3"],[3,5,"Fl","Flash","g",1000,"$1"],
   [3,6,"Ml","Mistral L","m",128,"$6"],[3,7,"Cd","Codestral","m",256,"$1"],[3,8,"Ds","DeepSeek","d",128,"$1"],[3,9,"Dr","DS Reasoner","d",128,"$2"],[3,10,"Or","OmniRoute","x",128,"$0"],
   [4,3,"Ll","Llama 3.3","l",128,"local"],[4,4,"Qw","Qwen3","l",128,"local"],[4,5,"Ph","Phi-4","l",16,"local"],[4,6,"Ge","Gemma 3","l",128,"local"],[4,7,"Mx","Mixtral","l",32,"local"],[4,8,"Nm","nomic-embed","l",8,"local"],[4,9,"Lv","LLaVA","l",4,"local"],[4,10,"Dc","DS Coder","l",16,"local"]];
  return `<div class="hdr"><h1>OMNEX ELEMENTS</h1><span>24 models · pick one or more to start a reaction</span><div class="legend"><span><i style="background:#f4a261"></i>Anthropic</span><span><i style="background:#90e0ef"></i>OpenAI</span><span><i style="background:#b9fbc0"></i>Google</span><span><i style="background:#cdb4db"></i>Mistral</span><span><i style="background:#a0c4ff"></i>DeepSeek</span><span><i style="background:#ffd6a5"></i>Local</span></div></div>
  <div class="table">${els.map(([r,c,s,nm,f,ctx,w])=>`<div class="el ${s==="Op"?"sel":""} ${s==="G5"?"dim":""}" style="grid-row:${r};grid-column:${c};background:${fam[f]}"><div class="n">${ctx}k</div><div class="w">${w}</div><div class="s">${s}</div><div class="nm">${nm}</div></div>`).join("")}
   <div style="grid-row:1;grid-column:3/11;align-self:center;text-align:center;color:#8aa0bd;font-size:14px">GPT-5 is dimmed: usage limit, back at 23:52 · Selected: Opus 5.5</div></div>
  <div class="bench"><div class="flask">Reaction<b>Op + project files</b>Claude Opus 5.5<br>Context: 3 files<br>Cost so far: $0.13<br>Usage 62% · resets 2h 14m</div><div class="chat"><div class="u">You: ${Q}</div><div>${A1}</div><div style="margin-top:8px">${A2}</div><div class="comp">Add a reagent: type a prompt, or drop another element here…</div></div></div>`})())
},
{
  slug: "week-planner", name: "Planner Week", tag: "A calendar week of tasks and usage windows",
  concept: "Time is the organizing idea. A week view shows every queued and finished task as a calendar block, with usage-limit windows shaded so you can see when each account is free. The selected block's chat opens in a day-notes column on the right.",
  moves: ["Automation and Usage merge into a calendar.", "Chat moves into a narrow notes column.", "Navigation becomes a mini-month and filters on the left."],
  ideas: ["Drag a block to reschedule a task.", "Auto-place tasks in the next free window.", "Sync the plan to your real calendar."],
  html: page(`body{background:#fbf7f2;font-family:"Segoe UI",sans-serif;color:#2d2a32}
  .side{position:absolute;left:0;top:0;bottom:0;width:250px;background:#f3ece4;padding:26px 22px;font-size:13px}
  .side h1{font-family:Georgia,serif;font-size:26px;margin-bottom:18px}.mini{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;margin-bottom:22px}.mini span{padding:5px 0;border-radius:50%}.mini .t{background:#2d2a32;color:#fff}
  .side .f{display:flex;align-items:center;gap:8px;padding:7px 0}.side .f i{width:14px;height:14px;border-radius:4px}
  .side .nav{margin-top:20px;border-top:1px solid #e0d6ca;padding-top:14px}.side .nav div{padding:8px 10px;border-radius:8px}.side .nav .on{background:#fff;font-weight:700}
  .main{position:absolute;left:250px;top:0;right:360px;bottom:0;padding:22px 24px}
  .mh{display:flex;align-items:baseline;gap:14px;margin-bottom:14px}.mh h2{font-family:Georgia,serif;font-size:30px}.mh span{color:#8a8290}
  .cal{display:grid;grid-template-columns:50px repeat(7,1fr);grid-template-rows:34px repeat(12,60px);font-size:12px;position:relative}
  .dh{text-align:center;font-weight:700;color:#6b6472}.dh.t{color:#e76f51}.hr{color:#a39ba8;text-align:right;padding-right:8px;transform:translateY(-7px)}
  .cell{border-left:1px solid #ece4da;border-top:1px solid #ece4da}
  .blk{position:absolute;border-radius:8px;padding:6px 8px;font-size:12px;line-height:1.3;font-weight:600;box-shadow:0 2px 6px #0001}.blk small{display:block;font-weight:400;opacity:.8}
  .limit{position:absolute;background:repeating-linear-gradient(45deg,#f4a26133 0 6px,transparent 6px 12px);border:1px dashed #f4a261;border-radius:6px}
  .notes{position:absolute;right:0;top:0;bottom:0;width:360px;background:#fff;border-left:1px solid #ece4da;padding:26px 24px;font-size:14px;line-height:1.55}
  .notes h3{font-family:Georgia,serif;font-size:22px}.notes .m{color:#8a8290;font-size:12px;margin-bottom:16px}.bub{background:#f6f1ff;border-radius:12px;padding:12px 14px;margin-bottom:10px}.bub.u{background:#2d2a32;color:#fff}
  .comp{position:absolute;left:24px;right:24px;bottom:24px;border:1px solid #e0d6ca;border-radius:12px;padding:12px 14px;color:#a39ba8}`,
  (()=>{const days=["Mon 23","Tue 24","Wed 25","Thu 26","Fri 27","Sat 28","Sun 29"];const colW=(1440-250-360-48-50)/7;const x=d=>24+50+d*colW+3,y=h=>22+44+34+(h-12)*60;
  const blocks=[[0,13,1.5,"Release 4.8","Claude · done","#cde7ff"],[1,15,1,"Price research","GPT-5 · done","#ffe1c6"],[2,12.5,2,"OmniRoute gateway","Claude · done","#cde7ff"],[3,16,1,"Mac build","CI · done","#e2f0cb"],[4,14,1.5,"Usage & cost","Codex · done","#ffe1c6"],[5,20.5,1.5,"Sync fix","Claude · running","#b8a1ff"],[5,22,1,"Night tests","Llama · queued","#e2f0cb"],[6,12,1,"PR review","GPT-5 · after reset","#ffe1c6"],[6,14,2,"Ship 5.0 + 5.2","Owner review","#ffc8dd"],[2,17,1,"Studio diff","Claude · done","#cde7ff"]];
  return `<div class="side"><h1>Omnex</h1><div style="font-weight:700;margin-bottom:8px">November 2026</div><div class="mini">${"MTWTFSS".split("").map(c=>`<span style="font-weight:700">${c}</span>`).join("")}${"<span></span>".repeat(6)}${Array.from({length:30},(_,i)=>`<span class="${i===27?"t":""}">${i+1}</span>`).join("")}</div>
   <div class="f"><i style="background:#cde7ff"></i>Claude</div><div class="f"><i style="background:#ffe1c6"></i>GPT / Codex</div><div class="f"><i style="background:#e2f0cb"></i>Local & CI</div><div class="f"><i style="background:repeating-linear-gradient(45deg,#f4a26166 0 4px,transparent 4px 8px);border:1px dashed #f4a261"></i>Usage limit window</div>
   <div class="nav"><div class="on">Week</div><div>Chats</div><div>Projects</div><div>Models</div><div>Studio</div><div>Settings</div></div></div>
  <div class="main"><div class="mh"><h2>Nov 23 – 29</h2><span>10 tasks · $14.20 · next free GPT window Sun 00:00</span></div>
   <div class="cal"><div></div>${days.map((d,i)=>`<div class="dh ${i===5?"t":""}">${d}</div>`).join("")}${Array.from({length:12},(_,h)=>`<div class="hr">${(h+12)%24}:00</div>${days.map(()=>`<div class="cell"></div>`).join("")}`).join("")}</div>
   <div class="limit" style="left:${x(5)}px;top:${y(19)}px;width:${colW-6}px;height:${5*60-4}px"></div><div class="limit" style="left:${x(1)}px;top:${y(17)}px;width:${colW-6}px;height:${3*60}px"></div>
   ${blocks.map(([d,h,len,t,s,c])=>`<div class="blk" style="left:${x(d)}px;top:${y(h)}px;width:${colW-8}px;height:${len*60-4}px;background:${c};${t==="Sync fix"?"outline:3px solid #2d2a32":""}">${t}<small>${s}</small></div>`).join("")}</div>
  <div class="notes"><h3>Sat 28 · 20:30 Sync fix</h3><div class="m">Claude Opus 5.5 · 62% used · GPT-5 limited until 23:52</div><div class="bub u">${Q}</div><div class="bub">${A1}</div><div class="bub">${A2}</div><div class="comp">Add to this block…</div></div>`})())
},
];
