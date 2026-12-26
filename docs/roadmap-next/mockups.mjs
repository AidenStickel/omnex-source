// 1280x800 HTML mockups, one per concept. Placeholder data only.
const hexPath = "M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z";
export const hex = (size, stroke = "#b794ff", sw = 3, fill = "none") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32"><path d="${hexPath}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/></svg>`;

const base = `*{box-sizing:border-box;margin:0;padding:0}html,body{width:1280px;height:800px;overflow:hidden}
body{font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#f3f2f6;background:radial-gradient(120% 80% at 0% 0%,#2b2436 0%,#1f1d24 55%)}
.tb{height:36px;display:flex;align-items:center;gap:10px;padding:0 14px;font-size:13px;color:#a9a6b3;border-bottom:1px solid rgba(255,255,255,.05)}
.tb b{color:#f3f2f6;font-weight:600}.tb .sp{flex:1}.tb .wc{letter-spacing:18px;font-size:12px}
.mut{color:#a9a6b3}.pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;background:rgba(255,255,255,.07)}
.card{background:rgba(42,40,48,.86);border:1px solid #3b3843;border-radius:10px}`;
const tb = (title, right = "") => `<div class="tb">${hex(16)}<b>Omnex</b><span>›</span><span>${title}</span><span class="sp"></span>${right}<span class="wc">–▢✕</span></div>`;
const doc = (css, body) => `<!doctype html><html><head><meta charset="utf-8"><style>${base}${css}</style></head><body>${body}</body></html>`;

// ---------------------------------------------------------------- 5.7 Mission Map
function transit() {
  const lines = [
    { c: "#b794ff", y: 170, name: "Research line", st: ["Find sources", "Read 14 pages", "Pull quotes", "Summarize"] },
    { c: "#4fd1c5", y: 330, name: "Writing line", st: ["Outline", "Draft", "Add charts", "Polish"] },
    { c: "#f6ad55", y: 490, name: "Review line", st: ["Fact check", "Tone check", "Checkpoint", "Publish"] },
  ];
  let svg = "";
  lines.forEach((l, i) => {
    svg += `<path d="M60 ${l.y} H300 C340 ${l.y} 340 ${l.y + (i === 1 ? 0 : i === 0 ? 40 : -40)} 380 ${l.y + (i === 1 ? 0 : i === 0 ? 40 : -40)} H520 C560 ${l.y + (i === 1 ? 0 : i === 0 ? 40 : -40)} 560 ${l.y} 600 ${l.y} H820" stroke="${l.c}" stroke-width="10" fill="none" stroke-linecap="round"/>`;
    svg += `<text x="60" y="${l.y - 26}" fill="${l.c}" font-size="13" font-weight="700" letter-spacing="1.5">${l.name.toUpperCase()}</text>`;
    l.st.forEach((s, j) => {
      const x = 80 + j * 240, yy = l.y + (j === 1 || j === 2 ? (i === 0 ? 40 : i === 2 ? -40 : 0) : 0);
      const done = i === 0 ? j < 3 : i === 1 ? j < 1 : false;
      const cx = j === 1 ? 440 : j === 2 ? 600 + 0 : x; // keep stations on the path
      const X = [80, 450, 650, 800][j];
      const Y = j === 1 ? l.y + (i === 1 ? 0 : i === 0 ? 40 : -40) : l.y;
      svg += `<circle cx="${X}" cy="${Y}" r="13" fill="${done ? l.c : "#1f1d24"}" stroke="${l.c}" stroke-width="5"/>`;
      svg += `<text x="${X}" y="${Y + 36}" fill="#e7e4ee" font-size="13" text-anchor="middle">${s}</text>`;
      void cx; void yy; void x;
    });
  });
  // interchange
  
  // trains
  const train = (x, y, c, t) => `<g><rect x="${x - 38}" y="${y - 30}" width="76" height="22" rx="11" fill="${c}"/><text x="${x}" y="${y - 15}" font-size="11" font-weight="700" fill="#1f1d24" text-anchor="middle">${t}</text></g>`;
  svg += train(650, 170, "#b794ff", "Claude") + train(260, 330, "#4fd1c5", "GPT") + train(270, 490, "#f6ad55", "Llama 3");
  const rows = [
    ["09:41", "Pull quotes", "Claude", "RUNNING", "#b794ff"], ["09:42", "Draft", "GPT", "RUNNING", "#4fd1c5"],
    ["09:44", "Fact check", "Llama 3", "BOARDING", "#f6ad55"], ["09:47", "Summarize", "Claude", "WAITING", "#a9a6b3"],
    ["09:51", "Checkpoint", "You", "ASK", "#f687b3"], ["09:55", "Publish", "—", "LATER", "#a9a6b3"],
  ];
  const board = rows.map(([t, s, m, st, c]) => `<div class="row"><span>${t}</span><span>${s}</span><span>${m}</span><span style="color:${c}">${st}</span></div>`).join("");
  return doc(`.top{display:flex;align-items:center;gap:14px;padding:16px 24px}.top h1{font-size:22px;font-weight:650}
  .map{position:absolute;left:0;top:96px}.board{position:absolute;right:24px;top:96px;width:360px;background:#0d0c10;border-radius:12px;padding:18px;border:1px solid #2c2933;font-family:"Cascadia Mono",Consolas,monospace}
  .board h2{font-size:13px;letter-spacing:3px;color:#f6d365;margin-bottom:12px}.row{display:grid;grid-template-columns:56px 1fr 70px 80px;gap:6px;font-size:13px;padding:9px 6px;border-top:1px solid #1d1b22;color:#f6f1e3}
  .row span{background:#17151c;padding:3px 5px;border-radius:3px}.foot{position:absolute;left:24px;bottom:22px;display:flex;gap:10px}
  .cost{position:absolute;right:24px;bottom:22px;width:360px;padding:14px 16px;display:flex;justify-content:space-between;font-size:13px}`,
  `${tb("Teams", '<span class="pill">● Live</span>')}<div class="top"><h1>Weekly market brief</h1><span class="pill" style="background:#3a1f6e">Running · 4 of 12 stops</span><span class="mut">3 lanes in parallel · limit 3</span></div>
  <svg class="map" width="860" height="600">${svg}</svg>
  <div class="board"><h2>DEPARTURES</h2>${board}</div>
  <div class="card cost"><span class="mut">Spent so far</span><b>$0.14</b><span class="mut">ETA</span><b>14 min</b></div>
  <div class="foot"><span class="pill">⏸ Pause all</span><span class="pill">↺ Re-run from station</span><span class="pill">⇄ Swap model</span><span class="pill">📱 Approve on phone</span></div>`);
}

// ---------------------------------------------------------------- 5.8 Halo
function halo() {
  const acts = ["Explain", "Rewrite", "Summarize", "Translate", "Ask about screen", "Remember"];
  const icons = ["?", "✎", "≡", "文", "▣", "★"];
  const cx = 470, cy = 430, R = 130;
  const items = acts.map((a, i) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / acts.length;
    const x = cx + R * Math.cos(ang), y = cy + R * Math.sin(ang);
    return `<div class="act ${i === 1 ? "on" : ""}" style="left:${x - 52}px;top:${y - 34}px"><i>${icons[i]}</i>${a}</div>`;
  }).join("");
  return doc(`body{background:#e9e7ef}.app{position:absolute;inset:0;background:#f7f6fa;color:#2a2830}
  .app .bar{height:44px;background:#fff;border-bottom:1px solid #e0dde8;display:flex;align-items:center;padding:0 18px;gap:18px;font-size:14px;color:#55505f}
  .app .mail{position:absolute;left:220px;top:70px;width:820px;font-size:16px;line-height:1.7;color:#3b3843}
  .app .mail h2{font-size:24px;margin-bottom:14px;color:#1f1d24}.side{position:absolute;left:0;top:44px;bottom:0;width:190px;background:#efedf4;padding:20px;font-size:14px;line-height:2.4;color:#6b6676}
  .dim{position:absolute;inset:0;background:rgba(20,18,26,.38)}
  .sel{position:absolute;left:214px;top:178px;width:640px;height:110px;border:2px dashed #b794ff;border-radius:8px;background:rgba(157,107,255,.12);box-shadow:0 0 0 2000px rgba(20,18,26,.12)}
  .ring{position:absolute;left:${cx - 175}px;top:${cy - 175}px;width:350px;height:350px;border-radius:50%;background:radial-gradient(circle,rgba(31,29,36,.92) 30%,rgba(31,29,36,.75) 70%);border:1px solid rgba(183,148,255,.4);box-shadow:0 30px 80px rgba(0,0,0,.45)}
  .core{position:absolute;left:${cx - 34}px;top:${cy - 34}px;width:68px;height:68px;display:grid;place-items:center}
  .act{position:absolute;width:104px;height:68px;border-radius:14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12px;color:#e7e4ee}
  .act i{font-style:normal;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:#34313b;font-size:15px}
  .act.on i{background:#9d6bff;color:#fff;box-shadow:0 0 18px #9d6bff}.act.on{color:#fff;font-weight:600}
  .ans{position:absolute;left:760px;top:310px;width:440px;padding:18px;background:#1f1d24;color:#f3f2f6;border-radius:14px;border:1px solid #3b3843;box-shadow:0 24px 60px rgba(0,0,0,.4)}
  .ans p{font-size:14px;line-height:1.6;margin:10px 0 14px;color:#e7e4ee}.ans .k{display:flex;gap:8px}
  .hint{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);background:#1f1d24;padding:9px 16px;border-radius:999px;font-size:13px;color:#a9a6b3}
  kbd{background:#34313b;border-radius:5px;padding:2px 7px;color:#f3f2f6;font-family:inherit}`,
  `<div class="app"><div class="bar"><b>Mail</b><span>Inbox</span><span>Sent</span><span>Drafts</span></div><div class="side">Inbox<br>Starred<br>Snoozed<br>Archive</div>
  <div class="mail"><h2>Re: Planning the spring workshop</h2>Hi team, following up on last week. We still need to settle the venue, the agenda for day two and who is presenting the budget review. I think we could move the hands-on session to the morning, since people were tired last time, and keep the afternoon for questions. Let me know what you think before Friday so I can book rooms.<br><br>Thanks, Sam</div></div>
  <div class="dim"></div><div class="sel"></div><div class="ring"></div><div class="core">${hex(54, "#b794ff", 3, "rgba(157,107,255,.15)")}</div>${items}
  <div class="ans"><div style="display:flex;align-items:center;gap:8px">${hex(16)}<b style="font-size:14px">Rewrite · shorter, friendlier</b><span class="pill" style="margin-left:auto">Llama 3 · local</span></div>
  <p>Hi all! Quick follow-up: we still need a venue, a day-two agenda and someone to present the budget. Idea: hands-on session in the morning, questions in the afternoon. Thoughts by Friday so I can book rooms?</p>
  <div class="k"><span class="pill" style="background:#9d6bff;color:#fff">↵ Paste back</span><span class="pill">Copy</span><span class="pill">Try again</span></div></div>
  <div class="hint"><kbd>Alt</kbd> + <kbd>Space</kbd> anywhere · drag to select part of the screen · <kbd>Esc</kbd> to close</div>`);
}

// ---------------------------------------------------------------- 5.9 Constellation
function constellation() {
  let seed = 7; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  let stars = "";
  for (let i = 0; i < 260; i++) stars += `<circle cx="${(rnd() * 1280).toFixed(0)}" cy="${(rnd() * 760 + 40).toFixed(0)}" r="${(rnd() * 1.3 + .2).toFixed(2)}" fill="#fff" opacity="${(rnd() * .5 + .15).toFixed(2)}"/>`;
  const clusters = [
    { n: "Omnex project", x: 380, y: 300, c: "#b794ff", pts: [[0, 0, 9], [-80, -50, 5], [70, -70, 6], [100, 30, 5], [-60, 70, 4], [20, 100, 6], [-120, 10, 3]] },
    { n: "Home", x: 780, y: 520, c: "#4fd1c5", pts: [[0, 0, 7], [-70, 40, 4], [60, -50, 5], [90, 40, 3], [-30, -80, 4]] },
    { n: "Learning Spanish", x: 690, y: 190, c: "#f6ad55", pts: [[0, 0, 6], [60, 50, 4], [-70, 30, 3], [30, -60, 4]] },
    { n: "Garden", x: 300, y: 600, c: "#68d391", pts: [[0, 0, 5], [70, -20, 3], [-50, 40, 3]] },
  ];
  let g = "";
  clusters.forEach((cl) => {
    cl.pts.forEach((p, i) => { if (i) g += `<line x1="${cl.x}" y1="${cl.y}" x2="${cl.x + p[0]}" y2="${cl.y + p[1]}" stroke="${cl.c}" stroke-opacity=".35" stroke-width="1.2"/>`; });
    cl.pts.forEach((p, i) => { g += `<circle cx="${cl.x + p[0]}" cy="${cl.y + p[1]}" r="${p[2] * 2.2}" fill="${cl.c}" opacity=".18"/><circle cx="${cl.x + p[0]}" cy="${cl.y + p[1]}" r="${p[2]}" fill="${i ? cl.c : "#fff"}"/>`; });
    g += `<text x="${cl.x}" y="${cl.y - 105}" fill="${cl.c}" font-size="14" font-weight="700" text-anchor="middle" letter-spacing="1">${cl.n.toUpperCase()}</text>`;
  });
  g += `<circle cx="450" cy="230" r="18" fill="none" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 4"/><line x1="468" y1="230" x2="930" y2="380" stroke="#fff" stroke-opacity=".3" stroke-dasharray="2 5"/>`;
  return doc(`body{background:radial-gradient(90% 90% at 40% 40%,#1d1830 0%,#0c0b12 70%)}
  .filters{position:absolute;left:24px;top:56px;display:flex;gap:8px}.on{background:#3a1f6e!important;color:#fff}
  .info{position:absolute;right:24px;top:110px;width:330px;padding:20px}.info h3{font-size:17px;margin:10px 0 8px}.info p{font-size:13px;line-height:1.6;color:#c9c5d3}
  .src{margin-top:14px;font-size:12px}.src div{padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05);margin-top:6px}
  .btns{display:flex;gap:6px;margin-top:16px}.time{position:absolute;left:24px;right:380px;bottom:26px;display:flex;align-items:center;gap:14px;font-size:12px;color:#a9a6b3}
  .track{flex:1;height:4px;border-radius:2px;background:#34313b;position:relative}.track:before{content:"";position:absolute;left:0;width:72%;height:4px;border-radius:2px;background:linear-gradient(90deg,#3a1f6e,#b794ff)}
  .knob{position:absolute;left:72%;top:-6px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 0 12px #b794ff}`,
  `${tb("Memory", '<span class="pill">138 memories · 4 private</span>')}<svg width="1280" height="800" style="position:absolute;left:0;top:0">${stars}${g}</svg>
  <div class="filters"><span class="pill on">All</span><span class="pill">Projects</span><span class="pill">People</span><span class="pill">Preferences</span><span class="pill">🔒 Private only</span><span class="pill">⌕ Search the sky</span></div>
  <div class="card info"><span class="pill" style="background:rgba(183,148,255,.18);color:#d6c2ff">Omnex project · preference</span><h3>Prefers the Dark theme by default</h3>
  <p>Learned from 4 conversations. Used 31 times by Claude, GPT and Llama 3 when answering about app design.</p>
  <div class="src mut">Where it came from<div>“Theme ideas for 5.5” · Nov 12</div><div>“Settings page cleanup” · Nov 20</div></div>
  <div class="btns"><span class="pill">✎ Edit</span><span class="pill">⇋ Merge</span><span class="pill">🔒 Keep local</span><span class="pill" style="color:#feb2b2">Forget</span></div></div>
  <div class="time"><span>Aug 1</span><div class="track"><div class="knob"></div></div><span>Today</span><span class="pill">▶ Replay</span></div>`);
}

// ---------------------------------------------------------------- 6.0 Arcade
function arcade() {
  const cart = (n, sub, c1, c2, perm, rot = 0, inst = false) => `<div class="cart" style="--a:${c1};--b:${c2};transform:rotate(${rot}deg)"><div class="notch"></div><div class="lbl"><b>${n}</b><span>${sub}</span></div><div class="perm">${perm}</div>${inst ? '<div class="ok">Installed</div>' : ""}</div>`;
  return doc(`.wrap{padding:20px 28px}.h{display:flex;align-items:center;gap:12px;margin-bottom:14px}.h h1{font-size:24px}.search{margin-left:auto;width:340px;padding:10px 14px;border-radius:10px;background:#2a2830;border:1px solid #3b3843;color:#a9a6b3;font-size:13px}
  .shelf{position:relative;padding:18px 18px 34px;margin-bottom:22px}.shelf:after{content:"";position:absolute;left:0;right:0;bottom:0;height:16px;border-radius:4px;background:linear-gradient(#5b4a3a,#3a2e24);box-shadow:0 10px 20px rgba(0,0,0,.5)}
  .shelf h2{font-size:12px;letter-spacing:2px;color:#a9a6b3;margin-bottom:12px}.row{display:flex;gap:22px;align-items:flex-end}
  .cart{width:170px;height:200px;border-radius:12px 12px 6px 6px;background:linear-gradient(160deg,var(--a),var(--b));position:relative;box-shadow:0 14px 26px rgba(0,0,0,.45),inset 0 -8px 0 rgba(0,0,0,.18);padding:30px 12px 12px}
  .notch{position:absolute;top:10px;left:20px;right:20px;height:8px;border-radius:4px;background:rgba(0,0,0,.25)}
  .lbl{background:#f8f5ec;color:#1f1d24;border-radius:6px;padding:10px;height:96px;display:flex;flex-direction:column;gap:4px}.lbl b{font-size:15px}.lbl span{font-size:11px;color:#55505f;line-height:1.4}
  .perm{margin-top:10px;font-size:10px;font-weight:700;letter-spacing:.5px;background:rgba(0,0,0,.28);color:#fff;padding:5px 7px;border-radius:5px}
  .ok{position:absolute;top:-10px;right:-8px;background:#68d391;color:#10261a;font-size:10px;font-weight:800;padding:3px 8px;border-radius:999px}
  .detail{position:absolute;right:28px;top:96px;width:330px;padding:20px}.detail h3{font-size:18px;margin:8px 0}.detail p{font-size:13px;line-height:1.6;color:#c9c5d3}
  .detail li{list-style:none;font-size:13px;padding:7px 0;border-top:1px solid #3b3843}.btn{margin-top:14px;text-align:center;padding:11px;border-radius:9px;background:#9d6bff;font-weight:600;font-size:14px}
  .cols{width:880px}`,
  `${tb("Arcade")}<div class="wrap"><div class="h"><h1>The Arcade</h1><span class="pill">Extensions</span><span class="pill">MCP servers</span><span class="pill">Workflows</span><div class="search">⌕ Search 412 add-ons</div></div>
  <div class="cols"><div class="shelf"><h2>ON YOUR SHELF</h2><div class="row">${cart("GitHub", "Repos, issues and pull requests", "#6e5494", "#3a2a5e", "REPOS YOU PICK", 0, true)}${cart("Calendar", "Read your schedule for briefings", "#2b6cb0", "#1a3e6e", "READ ONLY", 0, true)}${cart("Files", "One project folder", "#2f855a", "#1c4f36", "ONE FOLDER", 0, true)}${cart("Recipes", "Meal plans from your pantry", "#c05621", "#7b3413", "NO ACCESS", 0, true)}</div></div>
  <div class="shelf"><h2>FEATURED THIS WEEK</h2><div class="row">${cart("Web clipper", "Save any page to a project", "#d53f8c", "#83255a", "PAGES YOU CLIP", -3)}${cart("Postgres MCP", "Ask questions about a database", "#319795", "#1d5c5b", "READ ONLY · LOCAL", 2)}${cart("Podcast maker", "Workflow: doc to audio episode", "#805ad5", "#4c3482", "AUDIO OUT", -1)}${cart("Home lights", "Scenes from chat", "#d69e2e", "#86601a", "LOCAL NETWORK", 3)}</div></div></div></div>
  <div class="card detail"><span class="pill" style="background:#1d5c5b">MCP server · local</span><h3>Postgres MCP</h3><p>Lets your AI read the tables in one database you choose. It can't write, and it never leaves this computer.</p>
  <ul style="margin-top:10px"><li>✓ Reads: one database, read only</li><li>✕ Writes: nothing</li><li>✕ Internet: blocked</li><li>★ 96% success · $0.002 per run on your PC</li></ul><div class="btn">Install sandboxed</div></div>`);
}

// ---------------------------------------------------------------- 6.1 Time Machine
function river() {
  return doc(`.panes{position:absolute;left:24px;right:24px;top:56px;height:470px;display:grid;grid-template-columns:1fr 1fr;gap:18px}
  .pane{padding:18px}.pane h3{font-size:14px;display:flex;align-items:center;gap:8px;margin-bottom:14px}.msg{font-size:14px;line-height:1.65;padding:12px 14px;border-radius:10px;background:rgba(255,255,255,.04);margin-bottom:10px;color:#dcd9e4}
  .me{background:#3a1f6e;color:#fff;margin-left:60px}.add{background:rgba(104,211,145,.18);border-radius:3px;padding:0 2px}.del{background:rgba(252,129,129,.2);text-decoration:line-through;border-radius:3px;padding:0 2px}
  .riv{position:absolute;left:0;right:0;bottom:0;height:250px}.ctrl{position:absolute;left:24px;bottom:22px;display:flex;gap:8px}
  .lab{position:absolute;font-size:12px;color:#a9a6b3}`,
  `${tb("Chat · Garden planning", '<span class="pill">⑂ 3 branches</span>')}<div class="panes">
  <div class="card pane"><h3><span style="width:10px;height:10px;border-radius:50%;background:#b794ff"></span>Branch A · Raised beds <span class="pill" style="margin-left:auto">Nov 18, 2:14 PM</span></h3>
  <div class="msg me">What should I plant in the spring?</div><div class="msg">For a small sunny yard, start with <span class="del">tomatoes and peppers</span> lettuce, peas and radishes in raised beds. They tolerate cool nights and are ready in about 6 weeks.</div><div class="msg me">How deep should the beds be?</div><div class="msg">About 30 cm is plenty for these crops.</div></div>
  <div class="card pane" style="border-color:#4fd1c5"><h3><span style="width:10px;height:10px;border-radius:50%;background:#4fd1c5"></span>Branch B · Containers <span class="pill" style="margin-left:auto">Nov 18, 2:31 PM</span></h3>
  <div class="msg me">What should I plant in the spring?</div><div class="msg">For a small sunny yard, start with <span class="add">herbs and cherry tomatoes in containers</span>. They need little space and you can move them to follow the sun.</div><div class="msg me">Which containers work best?</div><div class="msg"><span class="add">Fabric pots of 20 litres or more drain well and keep roots cool.</span></div></div></div>
  <svg class="riv" width="1280" height="250"><defs><linearGradient id="r" x1="0" x2="1"><stop offset="0" stop-color="#3a1f6e"/><stop offset="1" stop-color="#9d6bff"/></linearGradient></defs>
  <path d="M0 120 C200 100 300 140 420 120 S700 100 1280 110" stroke="url(#r)" stroke-width="22" fill="none" stroke-linecap="round" opacity=".9"/>
  <path d="M520 116 C600 116 620 60 720 60 S1000 70 1280 60" stroke="#4fd1c5" stroke-width="12" fill="none" opacity=".85"/>
  <path d="M820 112 C880 112 900 170 980 172 S1180 176 1280 176" stroke="#f6ad55" stroke-width="9" fill="none" opacity=".85"/>
  ${[120, 260, 420, 520, 640, 820, 900, 1040, 1160].map((x, i) => `<circle cx="${x}" cy="${i === 4 ? 70 : i === 7 ? 64 : i === 6 ? 160 : 116}" r="6" fill="#fff"/>`).join("")}
  <line x1="520" y1="20" x2="520" y2="210" stroke="#fff" stroke-width="2"/><rect x="496" y="0" width="48" height="22" rx="11" fill="#fff"/><text x="520" y="15" font-size="11" text-anchor="middle" fill="#1f1d24" font-weight="700">2:14</text>
  <text x="24" y="160" fill="#a9a6b3" font-size="12">Main</text><text x="1150" y="46" fill="#4fd1c5" font-size="12">Containers</text><text x="1150" y="200" fill="#f6ad55" font-size="12">Herb spiral</text></svg>
  <div class="ctrl"><span class="pill">⑂ Branch from here</span><span class="pill">⇆ Compare</span><span class="pill">⤵ Merge into A</span><span class="pill">⟲ Restore this moment</span></div>`);
}

// ---------------------------------------------------------------- 6.2 Voice Mode
function voice() {
  const rings = [1, 2, 3, 4].map((i) => `<div class="ring" style="width:${220 + i * 70}px;height:${220 + i * 70}px;opacity:${0.5 - i * 0.1}"></div>`).join("");
  const bars = Array.from({ length: 48 }, (_, i) => `<i style="height:${(8 + Math.abs(Math.sin(i * 0.55) * 34) + Math.abs(Math.cos(i * 1.3)) * 10).toFixed(0)}px"></i>`).join("");
  return doc(`body{background:radial-gradient(70% 70% at 50% 42%,#3a1f6e 0%,#1a1424 55%,#0f0d14 100%)}
  .stage{position:absolute;left:0;right:0;top:36px;height:450px;display:grid;place-items:center}.ring{position:absolute;border-radius:50%;border:1.5px solid #b794ff}
  .orb{width:220px;height:220px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0%,#d6c2ff 18%,#9d6bff 45%,#4b1f9e 80%);box-shadow:0 0 90px #9d6bff,0 0 200px rgba(157,107,255,.45)}
  .wave{position:absolute;top:490px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:4px;height:60px}.wave i{width:5px;border-radius:3px;background:#d6c2ff;opacity:.8}
  .cap{position:absolute;top:565px;left:0;right:0;text-align:center;font-size:30px;font-weight:300;line-height:1.35;padding:0 180px}.cap b{font-weight:600}.cap .m{color:#a9a6b3;font-size:15px;display:block;margin-bottom:8px;font-weight:400}
  .left{position:absolute;left:28px;top:60px;display:flex;flex-direction:column;gap:8px}.ctl{position:absolute;bottom:22px;left:50%;transform:translateX(-50%);display:flex;gap:12px}
  .ctl span{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.08);font-size:20px}.ctl .end{background:#e53e3e}
  .phone{position:absolute;right:46px;top:110px;width:200px;height:400px;border-radius:30px;background:#0d0c10;border:6px solid #2c2933;padding:22px 14px;display:flex;flex-direction:column;gap:12px}
  .phone .big{flex:1;border-radius:18px;background:#9d6bff;display:grid;place-items:center;font-size:20px;font-weight:700}.phone .sm{height:60px;border-radius:18px;background:#34313b;display:grid;place-items:center;font-size:14px}`,
  `${tb("Voice", '<span class="pill">● Local speech · Whisper + Piper</span>')}<div class="stage">${rings}<div class="orb"></div></div><div class="wave">${bars}</div>
  <div class="cap"><span class="m">Omnex is answering · tap or just talk to interrupt</span>Your <b>workshop</b> is Thursday at 10. Want me to move the <b>hands-on session</b> to the morning and tell the team?</div>
  <div class="left"><span class="pill">🎙 “Hey Omnex” on</span><span class="pill">✎ Fix caption</span><span class="pill">↺ Read it again</span></div>
  <div class="phone"><div class="mut" style="font-size:11px;text-align:center">DRIVE MODE</div><div class="big">Hold to talk</div><div class="sm">Read my briefing</div><div class="sm">Next task</div></div>
  <div class="ctl"><span>⏸</span><span>🎙</span><span class="end">✕</span></div>`);
}

// ---------------------------------------------------------------- 6.3 Cockpit
function cockpit() {
  const gauge = (x, name, pct, c, sub, reset) => {
    const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2, a = a0 + (a1 - a0) * pct, r = 92, cx = x, cy = 210;
    const pt = (an) => `${(cx + r * Math.cos(an)).toFixed(1)} ${(cy + r * Math.sin(an)).toFixed(1)}`;
    const big = (a - a0) > Math.PI ? 1 : 0;
    const nx = cx + (r - 22) * Math.cos(a), ny = cy + (r - 22) * Math.sin(a);
    let ticks = ""; for (let i = 0; i <= 10; i++) { const t = a0 + (a1 - a0) * i / 10; ticks += `<line x1="${cx + (r + 10) * Math.cos(t)}" y1="${cy + (r + 10) * Math.sin(t)}" x2="${cx + (r + 18) * Math.cos(t)}" y2="${cy + (r + 18) * Math.sin(t)}" stroke="#6b6676" stroke-width="2"/>`; }
    return `<circle cx="${cx}" cy="${cy}" r="${r + 30}" fill="#17151c" stroke="#2c2933" stroke-width="2"/>${ticks}<path d="M${pt(a0)} A${r} ${r} 0 1 1 ${pt(a1)}" stroke="#2c2933" stroke-width="14" fill="none" stroke-linecap="round"/>
    <path d="M${pt(a0)} A${r} ${r} 0 ${big} 1 ${pt(a)}" stroke="${c}" stroke-width="14" fill="none" stroke-linecap="round"/><line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="7" fill="#fff"/>
    <text x="${cx}" y="${cy + 44}" font-size="30" font-weight="700" fill="#fff" text-anchor="middle">${Math.round(pct * 100)}%</text><text x="${cx}" y="${cy + 66}" font-size="12" fill="#a9a6b3" text-anchor="middle">${sub}</text>
    <text x="${cx}" y="${cy - 135}" font-size="14" font-weight="700" fill="${c}" text-anchor="middle" letter-spacing="1.5">${name}</text><text x="${cx}" y="${cy + 150}" font-size="13" fill="#e7e4ee" text-anchor="middle">${reset}</text>`;
  };
  const pts = Array.from({ length: 13 }, (_, i) => [60 + i * 50, 150 - (i * 9 + Math.sin(i) * 8)]);
  const fpts = [[660, 42], [710, 22], [760, 6]];
  return doc(`.panel{position:absolute;left:24px;top:56px;width:880px;height:420px;background:linear-gradient(#141218,#1b1921);border:1px solid #2c2933;border-radius:18px}
  .fc{position:absolute;left:24px;top:494px;width:880px;height:280px;padding:18px}.fc h3{font-size:14px;margin-bottom:6px}
  .route{position:absolute;right:24px;top:56px;width:328px;height:718px;padding:20px;display:flex;flex-direction:column;gap:12px}
  .sw{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:10px;background:rgba(255,255,255,.04);font-size:13px}
  .tg{width:40px;height:22px;border-radius:11px;background:#9d6bff;position:relative}.tg:after{content:"";position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff}.off{background:#3b3843}.off:after{left:3px;right:auto}
  .acct{padding:12px 14px;border-radius:10px;border:1px solid #3b3843;font-size:13px;display:flex;justify-content:space-between}`,
  `${tb("Usage", '<span class="pill">This month · $18.40 of $40</span>')}<svg class="panel" width="880" height="420">${gauge(160, "CLAUDE", 0.87, "#f6ad55", "Pro · account 1", "Resets in 2h 14m")}${gauge(440, "CHATGPT", 0.41, "#4fd1c5", "Plus", "Resets Monday")}${gauge(720, "LOCAL", 0.18, "#68d391", "GPU busy", "Free · always on")}</svg>
  <div class="card fc"><h3>Forecast</h3><div class="mut" style="font-size:13px">At this pace Claude runs out at <b style="color:#f6ad55">4:20 PM</b>. Omnex will route new requests to ChatGPT, then local.</div>
  <svg width="840" height="190" style="margin-top:8px"><path d="M${pts.map((p) => p.join(" ")).join(" L")}" stroke="#b794ff" stroke-width="3" fill="none"/><path d="M${pts[12].join(" ")} L${fpts.map((p) => p.join(" ")).join(" L")}" stroke="#b794ff" stroke-width="3" stroke-dasharray="6 6" fill="none"/>
  <line x1="40" y1="10" x2="840" y2="10" stroke="#e53e3e" stroke-dasharray="3 5"/><text x="44" y="26" fill="#feb2b2" font-size="11">Limit</text><line x1="760" y1="0" x2="760" y2="170" stroke="#f6ad55"/><text x="700" y="186" fill="#f6ad55" font-size="12">4:20 PM</text>
  ${["8 AM", "10", "12 PM", "2", "4"].map((t, i) => `<text x="${60 + i * 175}" y="186" fill="#6b6676" font-size="11">${t}</text>`).join("")}</svg></div>
  <div class="card route"><b style="font-size:15px">Routing</b><div class="sw">Auto-route when nearly out<div class="tg"></div></div><div class="sw">Cheapest model that passes<div class="tg"></div></div><div class="sw">Switch accounts without asking<div class="tg off"></div></div>
  <div class="mut" style="font-size:12px;margin-top:6px">ACCOUNT POOL</div><div class="acct"><span>Claude · account 1</span><span style="color:#f6ad55">87%</span></div><div class="acct"><span>Claude · account 2</span><span style="color:#68d391">12%</span></div><div class="acct"><span>ChatGPT Plus</span><span style="color:#68d391">41%</span></div><div class="acct"><span>Llama 3 · this PC</span><span style="color:#68d391">free</span></div>
  <div class="mut" style="font-size:12px;margin-top:6px">BUDGET</div><div class="sw">Soft warning at $30<span>✓</span></div><div class="sw">Hard stop at $40<span>✓</span></div></div>`);
}

// ---------------------------------------------------------------- 6.4 Spaces
function canvas() {
  return doc(`body{background:#1b1a20;background-image:radial-gradient(#3b3843 1px,transparent 1px);background-size:22px 22px}
  .c{position:absolute;padding:14px;border-radius:12px;background:#2a2830;border:1px solid #3b3843;box-shadow:0 14px 30px rgba(0,0,0,.35);font-size:13px;line-height:1.55}
  .c h4{font-size:12px;color:#a9a6b3;letter-spacing:1px;margin-bottom:8px;display:flex;gap:6px;align-items:center}.c p{color:#e7e4ee}
  .note{position:absolute;padding:14px;width:170px;height:150px;font-family:"Segoe Print","Comic Sans MS",cursive;font-size:14px;color:#3a2e10;box-shadow:0 10px 20px rgba(0,0,0,.35)}
  .dock{position:absolute;left:20px;top:200px;width:50px;padding:8px 0;border-radius:14px;background:#2a2830;border:1px solid #3b3843;display:flex;flex-direction:column;align-items:center;gap:14px;font-size:18px;color:#a9a6b3}
  .mini{position:absolute;right:20px;bottom:20px;width:180px;height:110px;border-radius:10px;background:#141218;border:1px solid #3b3843}
  .ask{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);width:560px;padding:13px 18px;border-radius:14px;background:#2a2830;border:1px solid #9d6bff;display:flex;gap:10px;align-items:center;font-size:14px;color:#a9a6b3;box-shadow:0 0 30px rgba(157,107,255,.25)}
  .frame{position:absolute;border:1.5px dashed #6b6676;border-radius:16px}.frame span{position:absolute;top:-11px;left:16px;background:#1b1a20;padding:0 8px;font-size:12px;color:#a9a6b3}`,
  `${tb("Spaces · Spring workshop", '<span class="pill">👥 Live on 2 devices</span><span class="pill">▶ Present</span>')}
  <div class="frame" style="left:100px;top:70px;width:640px;height:340px"><span>Planning</span></div>
  <svg width="1280" height="800" style="position:absolute;left:0;top:0"><path d="M400 190 C470 190 470 150 530 150" stroke="#b794ff" stroke-width="2" fill="none" marker-end="url(#a)"/><path d="M300 300 C300 420 420 470 520 480" stroke="#b794ff" stroke-width="2" fill="none"/><path d="M800 260 C860 300 880 360 900 400" stroke="#4fd1c5" stroke-width="2" fill="none"/>
  <defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="#b794ff"/></marker></defs></svg>
  <div class="c" style="left:130px;top:100px;width:270px"><h4>✦ CHAT</h4><p><b>Agenda ideas</b><br>Morning: hands-on session. Afternoon: questions and budget review. Keep day two short.</p></div>
  <div class="c" style="left:530px;top:100px;width:190px;padding:0;overflow:hidden"><div style="height:120px;background:linear-gradient(135deg,#f6ad55,#d53f8c 50%,#3a1f6e)"></div><div style="padding:10px"><h4 style="margin:0">▣ IMAGE · poster draft</h4></div></div>
  <div class="c" style="left:130px;top:250px;width:290px"><h4>▤ DOCUMENT</h4><p><b>Workshop brief</b> · 3 pages<br><span class="mut">2 AI edits waiting for review</span></p></div>
  <div class="note" style="left:470px;top:270px;background:#fbd38d;transform:rotate(-3deg)">Book the big room before Friday!</div>
  <div class="c" style="left:780px;top:90px;width:260px"><h4>⟳ WORKFLOW</h4><p><b>Invite everyone</b><br>Draft → Review → Send</p><div style="display:flex;gap:6px;margin-top:8px"><span class="pill">● Draft</span><span class="pill">○ Review</span><span class="pill">○ Send</span></div></div>
  <div class="c" style="left:520px;top:450px;width:300px"><h4>☑ TASKS</h4><p>☑ Pick dates<br>☐ Confirm presenters<br>☐ Order snacks</p></div>
  <div class="note" style="left:900px;top:400px;background:#9ae6b4;transform:rotate(2deg)">Ask the board: what are we missing?</div>
  <div class="c" style="left:1070px;top:220px;width:180px"><h4>🔗 LINK</h4><p>Venue page<br><span class="mut">saved Nov 21</span></p></div>
  <div class="dock"><span>↖</span><span>✋</span><span>▭</span><span>✎</span><span>🗒</span><span>⤳</span><span>＋</span></div>
  <div class="mini"><div style="position:absolute;left:30px;top:20px;width:80px;height:50px;border:1.5px solid #9d6bff;border-radius:4px"></div></div>
  <div class="ask">${hex(18)}<span>Ask the board… “Make a plan from everything here”</span><span class="pill" style="margin-left:auto">8 cards in context</span></div>`);
}

// ---------------------------------------------------------------- 6.5 Home Server
function control() {
  const devs = [["Gaming PC", "Windows · this PC", -90, "#68d391"], ["MacBook", "macOS · synced 1 min ago", -10, "#68d391"], ["Phone", "Android · live link", 70, "#68d391"], ["Old laptop", "Windows · offline 2 days", 150, "#f6ad55"], ["Mac mini", "macOS · synced", 220, "#68d391"]];
  const cx = 470, cy = 430, R = 230;
  const nodes = devs.map(([n, s, deg, c]) => { const a = deg * Math.PI / 180, x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
    return { svg: `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${c}" stroke-width="2" stroke-dasharray="${c === "#f6ad55" ? "4 6" : "0"}" opacity=".7"/>`, html: `<div class="dev" style="left:${x - 80}px;top:${y - 30}px"><i style="background:${c}"></i><b>${n}</b><span>${s}</span></div>` }; });
  const tile = (t, v, s, c) => `<div class="card tile"><span class="mut">${t}</span><b style="color:${c}">${v}</b><span class="mut">${s}</span></div>`;
  return doc(`.dev{position:absolute;width:160px;padding:10px 12px;border-radius:12px;background:#2a2830;border:1px solid #3b3843;font-size:12px;display:flex;flex-direction:column;gap:2px}.dev i{position:absolute;right:10px;top:12px;width:9px;height:9px;border-radius:50%}.dev b{font-size:14px}.dev span{color:#a9a6b3}
  .core{position:absolute;left:${cx - 80}px;top:${cy - 80}px;width:160px;height:160px;display:grid;place-items:center;text-align:center}.core div{position:absolute;font-size:13px;font-weight:600;top:62px;width:160px}
  .tiles{position:absolute;right:24px;top:56px;width:330px;display:grid;grid-template-columns:1fr 1fr;gap:12px}.tile{padding:14px;display:flex;flex-direction:column;gap:4px;font-size:12px}.tile b{font-size:22px}
  .bk{position:absolute;right:24px;top:400px;width:330px;padding:16px}.bk h3{font-size:14px;margin-bottom:10px}.bar{display:flex;gap:4px;align-items:flex-end;height:60px}.bar i{flex:1;background:#4fd1c5;border-radius:3px 3px 0 0;opacity:.8}
  .fix{position:absolute;right:24px;top:560px;width:330px;padding:16px;font-size:13px}.fix div{padding:9px 0;border-top:1px solid #3b3843;display:flex;justify-content:space-between}`,
  `${tb("Server", '<span class="pill" style="color:#68d391">● All systems normal</span>')}<svg width="1280" height="800" style="position:absolute;left:0;top:0"><circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#3b3843" stroke-width="1.5" stroke-dasharray="3 7"/><circle cx="${cx}" cy="${cy}" r="120" fill="rgba(157,107,255,.06)"/>${nodes.map((n) => n.svg).join("")}</svg>
  <div class="core">${hex(150, "#b794ff", 1.6, "#2a1a4e")}<div>Home server<br><span class="mut" style="font-weight:400;font-size:11px">Docker · Tailscale</span></div></div>${nodes.map((n) => n.html).join("")}
  <div class="tiles">${tile("Sync", "OK", "12 ms over Tailscale", "#68d391")}${tile("Storage", "41 GB", "of 500 GB", "#f3f2f6")}${tile("Database", "OK", "Postgres 16", "#68d391")}${tile("Uptime", "23 d", "since last restart", "#f3f2f6")}${tile("Backups", "Nightly", "2:00 AM · D: drive", "#4fd1c5")}${tile("Updates", "1", "server kit 5.6.1", "#f6ad55")}</div>
  <div class="card bk"><h3>Backups · last 14 nights</h3><div class="bar">${[40, 42, 41, 45, 44, 46, 48, 47, 50, 49, 52, 51, 53, 55].map((h) => `<i style="height:${h}px"></i>`).join("")}</div><div style="display:flex;gap:8px;margin-top:12px"><span class="pill">⟲ Restore</span><span class="pill">Back up now</span></div></div>
  <div class="card fix"><b>Quick fixes</b><div><span>Old laptop hasn't synced in 2 days</span><span style="color:#b794ff">Fix</span></div><div><span>Server kit update ready</span><span style="color:#b794ff">Update</span></div></div>`);
}

// ---------------------------------------------------------------- 7.0 Omnex Day
function day() {
  const hours = ["12 AM", "3 AM", "6 AM", "8 AM", "10 AM", "12 PM", "2 PM", "4 PM", "6 PM"];
  const ev = [
    [0, 90, "Overnight · autopilot finished 7 of 8 tasks", "Roadmap items 3–9 done · report saved", "#3a1f6e", "#b794ff"],
    [175, 60, "Morning briefing", "3 things need you · 2 workflows ran · usage is fine", "#1d5c5b", "#4fd1c5"],
    [270, 50, "Inbox triage workflow", "12 sorted, 2 drafts waiting", "#2a2830", "#a9a6b3"],
    [355, 46, "Claude usage resets · 11:40 AM", "Autopilot resumes the last task", "#5a3a12", "#f6ad55"],
    [460, 70, "Workshop planning (from your calendar)", "Board “Spring workshop” is ready", "#2a2830", "#a9a6b3"],
    [575, 50, "Weekly market brief · scheduled", "Runs at 4 PM on the Gaming PC", "#2a2830", "#a9a6b3"],
  ];
  return doc(`.hd{position:absolute;left:28px;top:54px}.hd h1{font-size:30px;font-weight:600}.hd p{color:#a9a6b3;margin-top:4px;font-size:15px}
  .rail{position:absolute;left:28px;top:140px;width:70px;height:640px}.rail div{position:absolute;font-size:12px;color:#6b6676}
  .line{position:absolute;left:104px;top:140px;width:2px;height:640px;background:#3b3843}.now{position:absolute;left:96px;top:${140 + 337}px;width:640px;height:2px;background:#f687b3}.now:before{content:"NOW";position:absolute;left:-60px;top:-8px;font-size:11px;font-weight:800;color:#f687b3}
  .ev{position:absolute;left:124px;width:600px;border-radius:10px;padding:10px 14px;font-size:13px;border-left:4px solid}.ev b{display:block;font-size:14px;margin-bottom:2px}.ev span{color:#c9c5d3}
  .nowc{position:absolute;right:28px;top:56px;width:470px;padding:22px;border:1px solid #f687b3;box-shadow:0 0 40px rgba(246,135,179,.12)}
  .nowc h2{font-size:22px;margin:8px 0 6px}.nowc p{font-size:14px;line-height:1.6;color:#c9c5d3}.nowc .k{display:flex;gap:8px;margin-top:14px}
  .chat{position:absolute;right:28px;bottom:24px;width:470px;padding:16px}.chat .in{margin-top:10px;padding:12px 14px;border-radius:10px;background:#1f1d24;border:1px solid #3b3843;color:#a9a6b3;font-size:14px}
  .mini{position:absolute;right:28px;top:330px;width:470px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}.mini .card{padding:12px;font-size:12px}.mini b{display:block;font-size:20px;margin-top:2px}`,
  `${tb("Day", '<span class="pill">Saturday, Nov 29</span>')}<div class="hd"><h1>Good morning.</h1><p>Omnex worked while you slept. Three things need you today.</p></div>
  <div class="rail">${hours.map((h, i) => `<div style="top:${i * 76}px">${h}</div>`).join("")}</div><div class="line"></div>
  ${ev.map(([t, h, a, b, bg, c]) => `<div class="ev" style="top:${140 + t}px;min-height:${h}px;background:${bg};border-color:${c}"><b>${a}</b><span>${b}</span></div>`).join("")}<div class="now"></div>
  <div class="card nowc"><span class="pill" style="background:rgba(246,135,179,.18);color:#fbb6ce">Now · needs you</span><h2>Approve 2 document edits</h2><p>The AI suggested a shorter intro and a new budget table for the workshop brief. Accept or reject each one.</p><div class="k"><span class="pill" style="background:#9d6bff;color:#fff">Review edits</span><span class="pill">Later</span><span class="pill">✦ Plan my day</span></div></div>
  <div class="mini"><div class="card"><span class="mut">Overnight</span><b>7 done</b></div><div class="card"><span class="mut">Usage</span><b>13% left</b></div><div class="card"><span class="mut">Devices</span><b>4 online</b></div></div>
  <div class="card chat"><b style="font-size:14px">Ask Omnex</b><div class="in">What did autopilot change in the roadmap last night?</div></div>`);
}

// ---------------------------------------------------------------- bonus
function paper() {
  return doc(`body{background:#efe6d3;color:#1f1b14;font-family:Georgia,"Times New Roman",serif}.tb{color:#6b604c;border-color:#d8ccb3}.tb b{color:#1f1b14}
  .mast{text-align:center;padding:14px 40px 8px;border-bottom:3px double #1f1b14;margin:0 40px}.mast h1{font-size:64px;letter-spacing:2px;font-weight:700}.mast div{display:flex;justify-content:space-between;font-size:13px;font-style:italic;border-top:1px solid #1f1b14;margin-top:6px;padding-top:6px}
  .g{display:grid;grid-template-columns:2fr 1fr 1fr;gap:26px;padding:18px 40px}.g h2{font-size:34px;line-height:1.1;margin-bottom:10px}.g h3{font-size:19px;margin:0 0 6px;border-top:1px solid #1f1b14;padding-top:8px}
  .g p{font-size:15.5px;line-height:1.6;text-align:justify}.dc:first-letter{float:left;font-size:54px;line-height:44px;padding-right:6px;font-weight:700}
  .wx{border:2px solid #1f1b14;padding:12px;margin-top:12px;font-family:"Segoe UI",sans-serif;font-size:12px}.wx b{font-size:22px;display:block}
  .pic{height:210px;margin:6px 0 10px;background:repeating-linear-gradient(45deg,#d9ccb0 0 6px,#e6dbc4 6px 12px);display:grid;place-items:center;font-size:12px;font-style:italic}`,
  `${tb("Briefing")}<div class="mast"><h1>The Omnex Morning</h1><div><span>Saturday, November 29</span><span>Your personal edition</span><span>4 projects · 7 overnight tasks</span></div></div>
  <div class="g"><div><h2>Autopilot clears seven roadmap items overnight</h2><div class="pic">Figure: tasks finished between 1 AM and 6 AM</div><p class="dc">While you slept, Omnex worked through seven of the eight tasks queued in your roadmap, pausing only when Claude usage dipped below ten percent. The progress report was updated at 5:52 AM, and the last task will resume automatically when usage resets at 11:40.</p></div>
  <div><h3>Workshop</h3><p>Two AI edits to the brief are waiting for your review. The venue page was saved to the board.</p><h3>Garden</h3><p>The container branch of your planting chat now has a shopping list.</p><div class="wx">USAGE FORECAST<b>Mostly clear</b>Claude 13% · resets 11:40 AM<br>ChatGPT 59% · Local always on</div></div>
  <div><h3>Inbox</h3><p>Twelve messages were sorted. Two replies are drafted and need a look before sending.</p><h3>Devices</h3><p>Four devices are online. The old laptop has not synced in two days.</p><h3>Today</h3><p>Weekly market brief runs at 4 PM on the Gaming PC.</p></div></div>`);
}
function bento() {
  const t = (style, inner) => `<div class="t" style="${style}">${inner}</div>`;
  return doc(`.grid{position:absolute;left:22px;right:22px;top:52px;bottom:22px;display:grid;grid-template-columns:repeat(6,1fr);grid-template-rows:repeat(4,1fr);gap:14px}
  .t{border-radius:20px;padding:18px;background:#2a2830;border:1px solid #3b3843;position:relative;overflow:hidden;font-size:13px}.t h4{font-size:12px;color:#a9a6b3;letter-spacing:1px;margin-bottom:8px}.big{font-size:44px;font-weight:700;line-height:1}`,
  `${tb("Home", '<span class="pill">✎ Rearrange</span>')}<div class="grid">
  ${t("grid-column:1/4;grid-row:1/3;background:linear-gradient(140deg,#3a1f6e,#2a2830)", `<h4>CHAT</h4><div style="font-size:26px;font-weight:600;line-height:1.3;max-width:420px">What should we work on first today?</div><div style="position:absolute;left:18px;right:18px;bottom:18px;padding:13px;border-radius:12px;background:rgba(0,0,0,.25);color:#a9a6b3">Message any model…</div>`)}
  ${t("grid-column:4/5;grid-row:1/2", `<h4>USAGE</h4><div class="big" style="color:#f6ad55">13%</div><span class="mut">Claude · resets 11:40</span>`)}
  ${t("grid-column:5/7;grid-row:1/2;background:linear-gradient(120deg,#f6ad55,#d53f8c 60%,#3a1f6e)", `<h4 style="color:#fff">LATEST IMAGE</h4><div style="position:absolute;bottom:16px;left:18px;font-weight:600">Workshop poster · v3</div>`)}
  ${t("grid-column:4/6;grid-row:2/4", `<h4>TASKS</h4><div style="line-height:2.1">☑ Pick dates<br>☐ Confirm presenters<br>☐ Review 2 AI edits<br>☐ Order snacks</div>`)}
  ${t("grid-column:6/7;grid-row:2/3;background:#1d5c5b", `<h4>DEVICES</h4><div class="big">4</div><span>online</span>`)}
  ${t("grid-column:1/2;grid-row:3/5", `<h4>OVERNIGHT</h4><div class="big" style="color:#b794ff">7</div><span class="mut">tasks done</span>`)}
  ${t("grid-column:2/4;grid-row:3/4", `<h4>NEXT WORKFLOW</h4><b style="font-size:17px">Weekly market brief</b><br><span class="mut">4:00 PM · Gaming PC</span>`)}
  ${t("grid-column:2/4;grid-row:4/5", `<h4>SPEND THIS MONTH</h4><div style="height:10px;border-radius:5px;background:#3b3843;margin-top:10px"><div style="width:46%;height:10px;border-radius:5px;background:#9d6bff"></div></div><span class="mut" style="display:block;margin-top:8px">$18.40 of $40</span>`)}
  ${t("grid-column:6/7;grid-row:3/5;background:#141218", `<h4>SERVER</h4><div style="display:grid;place-items:center;height:70%">${hex(90, "#68d391", 2)}</div><span style="color:#68d391">● Healthy</span>`)}
  ${t("grid-column:4/6;grid-row:4/5", `<h4>MEMORY</h4>3 new memories this week · <span style="color:#b794ff">Review</span>`)}</div>`);
}
function terminal() {
  const L = [
    ["#6b6676", "Omnex 7.0 · terminal mode · type / for commands, Tab to complete"],
    ["#68d391", "omnex ❯ <span style='color:#f3f2f6'>/usage</span>"],
    ["#c9c5d3", "  claude   ███████████████░░░  87%   resets in 2h 14m"],
    ["#c9c5d3", "  chatgpt  ███████░░░░░░░░░░░  41%   resets Monday"],
    ["#c9c5d3", "  local    ███░░░░░░░░░░░░░░░  18%   always on"],
    ["#68d391", "omnex ❯ <span style='color:#f3f2f6'>/team run \"weekly market brief\" --model auto</span>"],
    ["#b794ff", "  ▸ research  Find sources ✓  Read 14 pages ✓  Pull quotes …"],
    ["#4fd1c5", "  ▸ writing   Outline ✓  Draft …"],
    ["#f6ad55", "  ▸ review    waiting"],
    ["#68d391", "omnex ❯ <span style='color:#f3f2f6'>@llama3 explain this error in one line &lt; build.log</span>"],
    ["#f3f2f6", "  The linker can't find the icon file: the path in tauri.conf.json points to an old folder."],
    ["#68d391", "omnex ❯ <span style='color:#f3f2f6'>/remember</span> <span style='color:#6b6676'>build icons live in src-tauri/icons</span>"],
    ["#c9c5d3", "  ★ saved to Omnex project · private"],
    ["#68d391", "omnex ❯ <span style='color:#f3f2f6'>/br</span><span style='color:#6b6676'>anch   /briefing   /browse</span><span class='cur'></span>"],
  ];
  return doc(`body{background:#0b0a0e;font-family:"Cascadia Mono",Consolas,monospace}.scr{position:absolute;left:30px;top:56px;right:30px;bottom:60px;font-size:17px;line-height:1.85;white-space:pre}
  .cur{display:inline-block;width:10px;height:20px;background:#68d391;vertical-align:middle;margin-left:2px}.st{position:absolute;left:0;right:0;bottom:0;height:34px;background:#3a1f6e;display:flex;gap:26px;align-items:center;padding:0 20px;font-size:13px}`,
  `${tb("Terminal")}<div class="scr">${L.map(([c, t]) => `<div style="color:${c}">${t}</div>`).join("")}</div><div class="st"><span>⬢ Omnex project</span><span>model: auto</span><span>claude 87%</span><span>2 teams running</span><span style="margin-left:auto">Esc · back to app</span></div>`);
}
function zen() {
  return doc(`body{background:#f4efe6;color:#2d2a24;font-family:Georgia,serif}.tb{color:#9a917f;border:none}.tb b{color:#2d2a24}
  .col{position:absolute;left:50%;transform:translateX(-50%);top:150px;width:640px}.q{font-size:30px;line-height:1.4}.a{margin-top:36px;font-size:18px;line-height:1.8;color:#4a4539}
  .a .f{opacity:.45}.in{position:absolute;left:50%;transform:translateX(-50%);bottom:70px;width:640px;padding:18px 0;border-top:1px solid #d9cfbd;font-size:17px;color:#9a917f;display:flex}
  .esc{position:absolute;right:30px;bottom:26px;font-family:"Segoe UI",sans-serif;font-size:12px;color:#9a917f}`,
  `${tb("Focus")}<div class="col"><div class="q">How do I explain autopilot to someone who has never used Omnex?</div>
  <div class="a">Say it is a night shift for your AI. You give Omnex a list of things to build, and it works through them one at a time while you are away. <span class="f">When your usage runs low it writes down where it stopped, and when usage comes back it picks up from that exact spot, so nothing is lost and nothing runs twice.</span></div></div>
  <div class="in"><span>Keep writing…</span><span style="margin-left:auto">${hex(18, "#9a917f", 2)}</span></div><div class="esc">Esc · show everything</div>`);
}

export const MOCKS = { transit, halo, constellation, arcade, river, voice, cockpit, canvas, control, day, paper, bento, terminal, zen };
