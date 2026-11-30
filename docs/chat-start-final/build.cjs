// AI Chat start screen: owner's mix of variation 06 (big greeting + orb) and 07 (pick up where you
// left off), with the Omnex hexagon as a 3D glowing gem. Ten background types and strengths.
// Mockups only, placeholder data. Run: node docs/chat-start-final/build.cjs
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const dir = __dirname, work = path.join(require("os").tmpdir(), "omnex-chat-start-final");
const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
const hex = (s, c = "#c4b5fd") => `<svg width="${s}" height="${s}" viewBox="0 0 32 32" style="flex:none"><path d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"/></svg>`;
const P = ["#d97757", "#6f7cf6", "#2bb6a8", "#e5a50a", "#e0607e", "#4c9be8", "#8a63d2", "#3fa66b"];
const tile = (ch, i = 0, s = 30) => `<div class="tile" style="width:${s}px;height:${s}px;font-size:${Math.round(s * 0.46)}px;background:linear-gradient(135deg,${P[i % 8]},${P[(i + 3) % 8]})">${ch}</div>`;

// The 3D Omnex gem: a faceted hexagon (six facets lit from the top left) with the orb's colors,
// an inner hexagon ring, a specular highlight and a soft glow.
function gem(size = 96) {
  const c = 50, R = 44, r = 20;
  const pt = (rad, k) => { const a = (Math.PI / 180) * (60 * k - 90); return [c + rad * Math.cos(a), c + rad * Math.sin(a)]; };
  const O = [0, 1, 2, 3, 4, 5].map((k) => pt(R, k)), I = [0, 1, 2, 3, 4, 5].map((k) => pt(r, k));
  const shades = ["url(#gTop)", "url(#gTR)", "url(#gBR)", "url(#gBot)", "url(#gBL)", "url(#gTL)"];
  const facets = [0, 1, 2, 3, 4, 5].map((k) => { const a = O[k], b = O[(k + 1) % 6], d = I[(k + 1) % 6], e = I[k]; return `<path d="M${a} L${b} L${d} L${e}Z" fill="${shades[k]}"/>`; }).join("");
  return `<div style="position:relative;width:${size}px;height:${size}px;filter:drop-shadow(0 0 28px rgba(244,114,182,.55)) drop-shadow(0 14px 30px rgba(124,58,237,.45))">
<svg width="${size}" height="${size}" viewBox="0 0 100 100"><defs>
<linearGradient id="gTop" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1c2"/><stop offset="1" stop-color="#fbbf9a"/></linearGradient>
<linearGradient id="gTR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fda4af"/><stop offset="1" stop-color="#f472b6"/></linearGradient>
<linearGradient id="gBR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e879f9"/><stop offset="1" stop-color="#9333ea"/></linearGradient>
<linearGradient id="gBot" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#4c1d95"/></linearGradient>
<linearGradient id="gBL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a855f7"/><stop offset="1" stop-color="#6d28d9"/></linearGradient>
<linearGradient id="gTL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="#f9a8d4"/></linearGradient>
<radialGradient id="gCore" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#ffffff" stop-opacity=".95"/><stop offset=".35" stop-color="#fbcfe8"/><stop offset="1" stop-color="#8b5cf6"/></radialGradient>
</defs>${facets}<path d="M${I.join(" L")}Z" fill="url(#gCore)"/><path d="M${O.join(" L")}Z" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.2"/><path d="M${I.join(" L")}Z" fill="none" stroke="rgba(255,255,255,.7)" stroke-width="1"/>
<ellipse cx="38" cy="27" rx="11" ry="5" fill="#fff" opacity=".55" transform="rotate(-28 38 27)"/></svg></div>`;
}

const grain = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .06 0'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>")`;
const stars = Array.from({ length: 90 }, (_, i) => `radial-gradient(1px 1px at ${(i * 137) % 1440}px ${(i * 89) % 900}px,rgba(255,255,255,${0.25 + (i % 5) * 0.12}),transparent)`).join(",");
const BG = [
  ["Aurora, softer", "The current aurora at about half strength.", `radial-gradient(60% 70% at 15% 10%,rgba(124,58,237,.3),transparent 60%),radial-gradient(50% 60% at 85% 20%,rgba(20,184,166,.22),transparent 60%),radial-gradient(60% 60% at 60% 100%,rgba(236,72,153,.16),transparent 60%),#0e0c1c`],
  ["Aurora whisper", "Just a hint of colour in the corners; almost dark.", `radial-gradient(55% 60% at 10% 5%,rgba(124,58,237,.16),transparent 60%),radial-gradient(45% 55% at 92% 12%,rgba(20,184,166,.12),transparent 60%),#0d0c17`],
  ["Halo behind the logo", "Dark everywhere, with one soft glow behind the gem and greeting.", `radial-gradient(38% 34% at 56% 34%,rgba(167,100,250,.26),transparent 70%),radial-gradient(22% 20% at 56% 30%,rgba(244,114,182,.18),transparent 70%),#0c0b16`],
  ["Corner glows", "Small teal and violet glows tucked into two corners.", `radial-gradient(30% 35% at 0% 100%,rgba(20,184,166,.28),transparent 70%),radial-gradient(30% 35% at 100% 0%,rgba(124,58,237,.3),transparent 70%),#0d0c18`],
  ["Midnight + grain", "Solid deep navy with a fine film grain for texture.", `${grain},linear-gradient(180deg,#10132a,#0b0c19)`],
  ["Muted mesh", "The aurora's colours, desaturated into a calm mesh.", `radial-gradient(60% 70% at 15% 10%,rgba(110,90,170,.3),transparent 60%),radial-gradient(50% 60% at 85% 20%,rgba(70,130,130,.26),transparent 60%),radial-gradient(60% 60% at 60% 100%,rgba(150,90,130,.22),transparent 60%),#13121c`],
  ["Starfield", "Near black with tiny stars and a faint violet haze.", `${stars},radial-gradient(60% 50% at 55% 40%,rgba(124,58,237,.14),transparent 70%),#08080f`],
  ["Vignette", "A gentle violet light in the middle that fades to black at the edges.", `radial-gradient(65% 65% at 55% 45%,rgba(60,38,110,.42),rgba(14,12,28,.96) 62%,#07060c 100%),#0c0a16`],
  ["Horizon", "Dark top, with a low sunrise band of pink and violet along the bottom.", `radial-gradient(80% 30% at 55% 105%,rgba(244,114,182,.28),transparent 70%),radial-gradient(70% 25% at 55% 100%,rgba(124,58,237,.32),transparent 75%),linear-gradient(180deg,#0b0b16,#0f0c1d)`],
  ["Frosted fog", "Large, very blurred blobs at low strength, like fog behind frosted glass.", `${grain},radial-gradient(40% 40% at 25% 30%,rgba(167,139,250,.14),transparent 70%),radial-gradient(45% 40% at 80% 70%,rgba(45,212,191,.11),transparent 70%),radial-gradient(35% 35% at 60% 15%,rgba(244,114,182,.09),transparent 70%),#111019`],
];

const css = (bg) => `*{box-sizing:border-box;margin:0;padding:0}
body{width:1440px;height:900px;overflow:hidden;font-family:'Segoe UI Variable Text','Segoe UI',sans-serif;font-size:13px;color:#f4f2ff;background:${bg}}
.g{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:18px;backdrop-filter:blur(18px)}
.row{display:flex;align-items:center;gap:8px}.col{display:flex;flex-direction:column;gap:10px}.grow{flex:1;min-width:0}
.mut{color:#b7b1d6}.sm{font-size:11.5px}.xs{font-size:10.5px}.mono{font-family:'Cascadia Mono',Consolas,monospace}
.chip{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);font-size:11.5px;white-space:nowrap}
.btn{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:10px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14);font-size:12px;white-space:nowrap}
.pri{background:linear-gradient(135deg,#8b6cf6,#2dd4bf);border-color:transparent;color:#fff;font-weight:600}
.tile{flex:none;display:grid;place-items:center;font-weight:800;color:#fff;border-radius:9px}
.lbl{font-size:10.5px;font-weight:700;letter-spacing:.13em;color:#b7b1d6}.ok{color:#5eead4}.acc{color:#c4b5fd}
.rail{width:62px;flex:none;margin:14px 0 14px 14px;padding:14px 0;border-radius:24px;display:flex;flex-direction:column;align-items:center;gap:8px}
.ri{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;color:#b7b1d6;font-size:15px}.ri.on{background:linear-gradient(135deg,#a78bfa,#2dd4bf);color:#fff}
.cli{display:flex;align-items:center;gap:9px;padding:7px 10px;border-radius:10px;color:#b7b1d6}.cli.on{background:rgba(167,139,250,.2);color:#fff;font-weight:600}`;

const page = () => `<div class="row" style="height:900px;align-items:stretch;gap:0">
<div class="rail g">${hex(24)}<div style="height:4px"></div>${["◈", "✦", "▤", "✎", "⟳", "▥", "⇄", "⤓", "⚙"].map((x, i) => `<div class="ri ${i === 1 ? "on" : ""}">${x}</div>`).join("")}</div>
<div class="g col" style="width:252px;margin:14px 0 14px 14px;padding:14px 10px;gap:3px"><div class="cli on">✎ <span class="grow">New chat</span><span class="xs mono mut">Ctrl N</span></div><div class="cli" style="color:#c4b5fd">↺ Continue where you left off</div><div class="cli">⌕ <span class="grow">Search chats</span><span class="xs mono">Ctrl K</span></div><div class="cli">⇉ Multi-AI compare</div><div class="cli">🖼 Images</div><div class="cli">◫ Outputs & files</div>
<div class="lbl" style="margin:12px 10px 3px">PINNED</div><div class="cli">📌 Cover letter draft</div><div class="lbl" style="margin:12px 10px 3px">PROJECTS</div><div class="cli">▸ <span class="grow">Website refresh</span><span class="xs">3</span></div><div class="cli">▸ <span class="grow">General</span><span class="xs">12</span></div>
<div class="lbl" style="margin:12px 10px 3px">TODAY</div><div class="cli">Pricing page rewrite</div><div class="cli">Explain this SQL error</div><div class="lbl" style="margin:12px 10px 3px">YESTERDAY</div><div class="cli">Trip plan for Lisbon</div><span class="grow"></span><div class="g row sm" style="padding:9px 11px;border-radius:12px"><span class="ok">●</span><span class="grow">Every AI available</span><span class="mut">→</span></div></div>
<div class="col grow" style="gap:0"><div class="row" style="padding:12px 18px"><b>New chat</b><span class="chip">⚡ Auto picks the best AI with usage left</span><span class="grow"></span><span class="chip">$0</span><span class="btn">⇉ Ask another AI</span><span class="btn">Compare AIs</span><span class="btn">⧉</span><span class="btn">◧</span></div>
<div class="col grow" style="align-items:center;justify-content:center;gap:14px;padding-bottom:18px">
${gem(96)}
<div style="font-size:34px;font-weight:700;letter-spacing:-.01em;margin-top:4px">Good evening, Aiden</div><div class="mut" style="font-size:16px;margin-top:-8px">What should we work on today?</div>
<div class="g" style="width:780px;padding:14px 16px 12px;border-radius:20px;background:rgba(255,255,255,.07);box-shadow:0 18px 50px rgba(0,0,0,.35)"><div class="mut" style="font-size:14px;padding:2px 2px 22px">Ask anything…  (Enter to send, Shift+Enter for a new line)</div><div class="row"><span class="btn" style="border-radius:999px;padding:5px 9px">＋</span><span class="mut">☰</span><span>🌐</span><span class="mut">✎</span><span class="chip">▤ General</span><span class="grow"></span><span class="btn" style="width:250px;justify-content:space-between">Claude · plan default <span>▾</span></span><span style="color:#fcd34d">⚡</span><span>Auto</span><span class="mut">🎙</span><span class="btn pri" style="border-radius:50%;width:34px;height:34px;padding:0;justify-content:center">↑</span></div></div>
<div style="width:780px;display:grid;grid-template-columns:repeat(4,1fr);gap:10px">${[["✎", "Write", "Draft, rewrite or shorten"], ["⌨", "Code", "Fix, explain or review"], ["🔎", "Research", "Cited answers from the web"], ["📄", "Analyze a file", "PDF, sheet, image or code"]].map(([i, t, d]) => `<div class="g" style="padding:12px 13px;border-radius:14px"><div class="row"><span style="width:26px;height:26px;border-radius:8px;display:grid;place-items:center;background:rgba(167,139,250,.22)">${i}</span><b>${t}</b></div><div class="mut sm" style="margin-top:7px">${d}</div></div>`).join("")}</div>
<div class="row" style="width:780px;gap:6px"><span class="lbl grow">YOUR AIS</span>${[["M", 6, "Mock AI (offline test)"], ["C", 0, "Claude"], ["G", 1, "ChatGPT"]].map(([g, i, n]) => `<span class="chip">${tile(g, i, 16)} ${n} <span class="ok">ready</span></span>`).join("")}</div>
<div style="width:780px;margin-top:6px"><div class="row" style="margin-bottom:8px"><span class="lbl grow">PICK UP WHERE YOU LEFT OFF</span><span class="acc sm">See all →</span></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${[["⌨", 3, "Add CSV export", "Claude Code · 20 min ago"], ["⌘", 6, "Fix flaky login test", "Codex · 3 h ago"], ["✦", 1, "Pricing page rewrite", "Omnex · yesterday"]].map(([g, i, t, s]) => `<div class="g row" style="padding:11px;border-radius:14px">${tile(g, i, 28)}<div class="grow"><b class="sm">${t}</b><div class="xs mut">${s}</div></div><span class="acc">↺</span></div>`).join("")}</div></div>
</div></div></div>`;

fs.mkdirSync(work, { recursive: true });
const shot = (file, html, w = 1440, h = 900) => {
  const f = path.join(work, path.basename(file, ".png") + ".html");
  fs.writeFileSync(f, html);
  try { execFileSync(edge, ["--headless", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--force-device-scale-factor=1", `--user-data-dir=${path.join(work, "p-" + path.basename(file, ".png"))}`, `--window-size=${w},${h}`, `--screenshot=${file}`, "file:///" + f.replace(/\\/g, "/")], { stdio: "ignore" }); } catch {}
};
const names = BG.map(([n], i) => `${String(i + 1).padStart(2, "0")}-${n.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "")}`);
BG.forEach(([, , bg], i) => shot(path.join(dir, names[i] + ".png"), `<!doctype html><html><head><meta charset="utf-8"><style>${css(bg)}</style></head><body>${page()}</body></html>`));
// The gem on its own, large, for a closer look.
shot(path.join(dir, "gem-closeup.png"), `<!doctype html><meta charset="utf-8"><body style="margin:0;width:900px;height:500px;display:grid;place-items:center;background:#0d0c17;font-family:Segoe UI;color:#eee"><div style="display:flex;gap:70px;align-items:center">${gem(260)}<div>${gem(96)}<div style="height:30px"></div>${gem(44)}<div style="height:30px"></div>${gem(24)}</div></div></body>`, 900, 500);
const cells = BG.map(([n, t], i) => `<figure><img src="file:///${dir.replace(/\\/g, "/")}/${names[i]}.png"><figcaption><b>${String(i + 1).padStart(2, "0")} · ${n}</b><br><span>${t}</span></figcaption></figure>`).join("");
shot(path.join(dir, "00-all.png"), `<!doctype html><meta charset="utf-8"><style>body{margin:0;width:2600px;background:#111;font-family:Segoe UI;color:#eee;padding:26px;box-sizing:border-box}h1{margin:0 0 16px;font-size:32px}.g{display:grid;grid-template-columns:repeat(5,1fr);gap:18px}img{width:100%;border-radius:8px;border:1px solid #333}figure{margin:0}figcaption{margin-top:6px;font-size:15px;line-height:1.35}span{color:#aaa;font-size:13px}</style><h1>AI Chat start screen · 3D logo · 10 backgrounds</h1><div class="g">${cells}</div>`, 2600, 1040);
console.log("ok");
