'use strict';
const { C, LOGO, hex, bullets, page } = require('./common');

const looks = [];

/* ---------------------------------------------------------------- 11 */
looks.push({
  slug: 'spatial-floating', name: 'Spatial Panels',
  concept: 'visionOS-inspired floating windows with depth, a vertical ornament tab bar, and soft environment light.',
  mode: 'Dark', layoutShort: 'Floating windows + ornament', density: 'Low', effort: 'High',
  layout: 'An ornament tab bar floats left of the main chat window; the conversation list sits behind it in perspective; a model card floats right; a window grabber sits below.',
  type: 'Inter 400/600 with tight tracking; 17 px body, 28 px window titles.',
  palette: [['Dusk Sky', '#2B3A55'], ['Glass', '#5A5A6626'], ['Vibrant White', '#FFFFFF'], ['Secondary', '#C9CBD6'], ['Focus Blue', '#3B9CFF']],
  bestFor: 'A future-facing hero look and large high-DPI displays; depth helps separate tasks.',
  tradeoffs: 'Heavy blur and transforms are costly in WebView2; perspective wastes space on small laptops.',
  a11y: 'White on glass is approx. 10:1 but varies with the backdrop. White on Focus Blue bubbles is only 2.8:1; darken the blue to #0A6CD6 or use dark text. Offer solid-panel and reduced-motion modes.',
  contrast: [['#FFFFFF', '#3E4256', 'Text on glass (approx.)'], ['#C9CBD6', '#3E4256', 'Secondary on glass'], ['#FFFFFF', '#3B9CFF', 'On focus blue']],
  html: () => page('Spatial Panels', 'family=Inter:wght@400;500;600;700',
`body{font:17px/1.55 Inter,Segoe UI,sans-serif;color:#fff;position:relative;letter-spacing:-.01em;
background:radial-gradient(900px 300px at 50% 105%,#C98B5E 0,transparent 70%),linear-gradient(180deg,#1B2440 0%,#2B3A55 45%,#6B5A6E 75%,#B98262 100%)}
.hills{position:absolute;left:0;right:0;bottom:0;height:300px;background:radial-gradient(800px 220px at 20% 100%,#2A2438 60%,transparent 61%),radial-gradient(900px 260px at 85% 100%,#1F1B2C 60%,transparent 61%);opacity:.85}
.g{background:rgba(90,90,102,.38);backdrop-filter:blur(40px) saturate(160%);border:1px solid rgba(255,255,255,.18);box-shadow:0 30px 80px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.25)}
.orn{position:absolute;left:276px;top:250px;width:68px;border-radius:34px;padding:10px 0;display:flex;flex-direction:column;align-items:center;gap:6px}
.oi{width:48px;height:48px;border-radius:50%;display:grid;place-items:center;font-size:18px;color:#E6E7EE}.oi.on{background:rgba(255,255,255,.9);color:#1B2440}
.back{position:absolute;left:16px;top:150px;width:262px;height:560px;border-radius:36px;padding:26px 18px;transform:perspective(1400px) rotateY(18deg) scale(.94);transform-origin:left center;opacity:.92}
.back h3{font-size:22px;font-weight:700;margin:0 8px 14px}
.cv{padding:12px 14px;border-radius:18px;margin-bottom:4px}.cv b{display:block;font-weight:600;font-size:15.5px}.cv span{color:#C9CBD6;font-size:13px}.cv.on{background:rgba(255,255,255,.16)}
.main{position:absolute;left:310px;top:70px;width:800px;height:720px;border-radius:44px;display:flex;flex-direction:column;overflow:hidden}
.hd{display:flex;align-items:center;justify-content:space-between;padding:26px 34px 14px}
.hd h1{font-size:28px;font-weight:700}
.pill{display:flex;gap:8px;align-items:center;padding:10px 18px;border-radius:999px;background:rgba(255,255,255,.14);font-weight:600;font-size:15px}
.msgs{flex:1;padding:10px 34px;display:flex;flex-direction:column;gap:16px}
.u{align-self:flex-end;background:#3B9CFF;padding:12px 20px;border-radius:24px;font-weight:500}
.a{background:rgba(255,255,255,.1);padding:16px 22px;border-radius:24px;max-width:660px}
.a li{margin:6px 0;padding-left:18px;position:relative}.a li:before{content:'';position:absolute;left:0;top:11px;width:6px;height:6px;border-radius:50%;background:#fff}
.meta{color:#C9CBD6;font-size:13px;margin-top:6px}
.comp{margin:12px 26px 26px;border-radius:30px;padding:16px 22px;background:rgba(0,0,0,.18);display:flex;align-items:center;gap:12px;color:#C9CBD6}
.comp b{margin-left:auto;width:42px;height:42px;border-radius:50%;background:#fff;color:#1B2440;display:grid;place-items:center}
.grab{position:absolute;left:640px;top:806px;width:140px;height:10px;border-radius:5px;background:rgba(255,255,255,.55)}
.side{position:absolute;left:1146px;top:180px;width:260px;border-radius:32px;padding:22px;transform:perspective(1400px) rotateY(-14deg);transform-origin:right center}
.side h4{font-size:13px;color:#C9CBD6;font-weight:600;text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px}
.m{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.12);font-size:15px}.m span:last-child{color:#C9CBD6}`,
`<div class="hills"></div>
<section class="back g"><h3>Chats</h3>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><b>${c.t}</b><span>${c.s} \u00B7 ${c.time}</span></div>`).join('')}</section>
<main class="main g"><div class="hd"><div style="display:flex;gap:14px;align-items:center">${hex('#fff', 30, 11)}<h1>Q3 release plan</h1></div><div class="pill">${C.model} \u2304</div></div>
<div class="msgs"><div class="u">${C.user1}</div><div class="a">${C.intro}${bullets()}<div class="meta">${C.meta}</div></div><div class="u">${C.user2}</div><div class="a">${C.reply2} \u25CF</div></div>
<div class="comp">\uFF0B &nbsp;${C.placeholder}<b>\u2191</b></div></main>
<nav class="orn g">${C.icons.map((ic, i) => `<div class="oi${i === 1 ? ' on' : ''}">${ic}</div>`).join('')}</nav>
<aside class="side g"><h4>Model</h4><div class="m"><span>${C.model}</span><span>\u2713</span></div><div class="m"><span>GPT-5</span><span>Cloud</span></div><div class="m"><span>Llama 3.3 70B</span><span>Local</span></div><div class="m" style="border:0"><span>Qwen3 32B</span><span>Local</span></div>
<h4 style="margin-top:18px">Session</h4><div class="m" style="border:0"><span>Tokens</span><span>1,284</span></div></aside>
<div class="grab"></div>`),
});

/* ---------------------------------------------------------------- 12 */
looks.push({
  slug: 'eink-contrast', name: 'E-Ink High Contrast',
  concept: 'Pure black on white, thick rules, no gradients or gray: legibility first, like an e-reader.',
  mode: 'Light', layoutShort: 'Top tabs + two columns', density: 'Low', effort: 'Low',
  layout: 'Boxed top tabs, a two-column body with a heavy-bordered conversation list and a large-type chat, and a full-width boxed composer.',
  type: 'Atkinson Hyperlegible 400/700; 20 px body, 30 px headings.',
  palette: [['White', '#FFFFFF'], ['Black', '#000000'], ['Dither', '#000000 25%'], ['Focus', '#000000'], ['Paper (alt)', '#F5F5F0']],
  bestFor: 'Accessibility mode, low vision users, bright rooms, and Windows High Contrast parity.',
  tradeoffs: 'No color coding for providers or status; looks austere as a default.',
  a11y: '21:1 contrast throughout. State is shown with fill inversion and text, never with color.',
  contrast: [['#000000', '#FFFFFF', 'Body text'], ['#FFFFFF', '#000000', 'Inverted tab'], ['#000000', '#F5F5F0', 'Alt paper']],
  html: () => page('E-Ink', 'family=Atkinson+Hyperlegible:wght@400;700',
`body{background:#fff;color:#000;font:20px/1.5 'Atkinson Hyperlegible',Verdana,sans-serif;padding:20px 28px}
.top{display:flex;align-items:center;gap:0;border-bottom:4px solid #000}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:24px;padding:0 24px 10px 0}.brand img{width:44px;height:44px;filter:grayscale(1) contrast(4)}
.tab{border:3px solid #000;border-bottom:0;padding:8px 14px;font-size:16px;font-weight:700;margin-right:-3px}.tab.on{background:#000;color:#fff}
.bat{margin-left:auto;font-size:15px;padding-bottom:10px}
.body{display:grid;grid-template-columns:330px 1fr;gap:24px;margin-top:20px;height:690px}
.list{border:3px solid #000}
.lh{background:#000;color:#fff;font-weight:700;padding:8px 14px;font-size:17px}
.cv{border-top:2px solid #000;padding:10px 14px;font-size:17px}.cv:first-of-type{border-top:0}.cv b{display:block}.cv.on{background:repeating-linear-gradient(45deg,#fff 0 6px,#000 6px 7px)}.cv.on div{background:#fff;border:3px solid #000;padding:4px 8px;margin:-4px -8px}
.chat{border:3px solid #000;padding:20px 26px;overflow:hidden}
.hd{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #000;padding-bottom:12px;margin-bottom:12px}
.hd h1{font-size:30px}
.pick{border:3px solid #000;padding:6px 14px;font-weight:700;font-size:17px}.pick u{margin-left:12px}
.who{font-weight:700;font-size:15px;text-transform:uppercase;letter-spacing:.08em;margin-top:14px}
.u{font-weight:700}
.chat li{margin:4px 0;padding-left:26px;position:relative}.chat li:before{content:'';position:absolute;left:0;top:9px;width:12px;height:12px;background:#000}
.comp{display:flex;margin-top:18px;border:4px solid #000;height:74px}.comp .in{flex:1;padding:18px 20px;color:#000}.comp b{background:#000;color:#fff;display:grid;place-items:center;padding:0 40px;font-size:22px}`,
`<header class="top"><div class="brand"><img src="${LOGO}">OMNEX</div>${C.nav.map((n, i) => `<span class="tab${i === 1 ? ' on' : ''}">${n}</span>`).join('')}<span class="bat">\u25AE\u25AE\u25AE\u25AF 4 providers</span></header>
<div class="body"><section class="list"><div class="lh">CONVERSATIONS (6)</div>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><div><b>${c.t}</b>${c.s} \u00B7 ${c.time}</div></div>`).join('')}</section>
<main class="chat"><div class="hd"><h1>Q3 release plan</h1><span class="pick">MODEL: ${C.model}<u>Change</u></span></div>
<div class="who">You</div><div class="u">${C.user1}</div>
<div class="who">${C.model}</div><div>${C.intro}${bullets()}</div>
<div class="who">You</div><div class="u">${C.user2}</div>
<div class="who">${C.model} (writing\u2026)</div><div>${C.reply2} \u2588</div></main></div>
<div class="comp"><div class="in">${C.placeholder}</div><b>SEND</b></div>`),
});

/* ---------------------------------------------------------------- 13 */
looks.push({
  slug: 'synthwave-palette', name: 'Synthwave Command',
  concept: 'Command-palette-first: a keyboard launcher drives everything, set against an 80s sunset grid.',
  mode: 'Dark', layoutShort: 'Command palette first', density: 'Medium', effort: 'Med',
  layout: 'No sidebar. A persistent command panel (search, keycap navigation grid, recent conversations) sits left; the chat floats right over a sunset and perspective grid.',
  type: 'Audiowide for display, Outfit 400/600 for UI and body.',
  palette: [['Midnight Plum', '#1A0B2E'], ['Hot Pink', '#FF2E88'], ['Sunset Orange', '#FF9E3D'], ['Laser Cyan', '#2DE2E6'], ['Haze', '#F8E9FF']],
  bestFor: 'Keyboard-centric users and a memorable brand moment; makes Ctrl+K discoverable.',
  tradeoffs: 'Decorative background competes with content; retro styling may date quickly.',
  a11y: 'Pink on plum passes for large text only (approx. 4.4:1). Body text stays on the dark panel at 14:1+.',
  contrast: [['#F8E9FF', '#1A0B2E', 'Body text'], ['#FF2E88', '#1A0B2E', 'Hot pink'], ['#2DE2E6', '#1A0B2E', 'Cyan']],
  html: () => page('Synthwave', 'family=Audiowide&family=Outfit:wght@400;500;600;700',
`body{font:15.5px/1.55 Outfit,Segoe UI,sans-serif;color:#F8E9FF;background:linear-gradient(180deg,#120722 0%,#1A0B2E 40%,#4A1150 66%,#FF2E88 67.5%,#1A0B2E 67.6%);position:relative}
.sun{position:absolute;left:880px;top:300px;width:360px;height:310px;border-radius:180px 180px 0 0;background:linear-gradient(180deg,#FFD23D,#FF9E3D 45%,#FF2E88);-webkit-mask:repeating-linear-gradient(180deg,#000 0 22px,transparent 22px 30px);opacity:.9}
.floor{position:absolute;left:0;right:0;bottom:0;height:292px;background:linear-gradient(transparent 0 0),repeating-linear-gradient(90deg,rgba(45,226,230,.55) 0 2px,transparent 2px 80px),repeating-linear-gradient(0deg,rgba(255,46,136,.6) 0 2px,transparent 2px 34px);transform:perspective(300px) rotateX(55deg);transform-origin:top;opacity:.55}
.disp{font-family:Audiowide,sans-serif}
.cmd{position:absolute;left:32px;top:32px;bottom:32px;width:470px;background:rgba(26,11,46,.92);border:1px solid #FF2E8866;border-radius:20px;padding:22px;box-shadow:0 0 40px rgba(255,46,136,.25)}
.brand{display:flex;align-items:center;gap:12px;font-size:24px;margin-bottom:18px;background:linear-gradient(90deg,#2DE2E6,#FF2E88);-webkit-background-clip:text;color:transparent}
.q{display:flex;align-items:center;gap:12px;border:2px solid #2DE2E6;border-radius:14px;padding:14px 16px;font-size:17px;box-shadow:0 0 18px rgba(45,226,230,.35)}
.q .k{margin-left:auto;font-size:12px;border:1px solid #F8E9FF55;border-radius:6px;padding:2px 8px;color:#C9B3DA}
.gl{font-size:11.5px;letter-spacing:.16em;text-transform:uppercase;color:#FF9E3D;margin:18px 0 8px;font-weight:600}
.keys{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.key{border:1px solid #F8E9FF22;border-radius:10px;padding:8px 10px;font-size:13.5px;display:flex;justify-content:space-between;align-items:center;background:#ffffff08}.key kbd{font:600 11px Outfit;color:#1A0B2E;background:#C9B3DA;border-radius:4px;padding:1px 6px}
.key.on{background:linear-gradient(90deg,#FF2E88,#FF9E3D);border-color:transparent;font-weight:600}.key.on kbd{background:#1A0B2E;color:#FF9E3D}
.cv{display:flex;justify-content:space-between;padding:9px 12px;border-radius:10px}.cv span{color:#C9B3DA;font-size:13px}.cv.on{background:#2DE2E61f;outline:1px solid #2DE2E6}
.chat{position:absolute;left:540px;top:32px;right:32px;bottom:32px;background:rgba(18,7,34,.86);border:1px solid #2DE2E655;border-radius:20px;display:flex;flex-direction:column;backdrop-filter:blur(6px)}
.hd{display:flex;justify-content:space-between;align-items:center;padding:20px 28px;border-bottom:1px solid #F8E9FF1a}
.hd h1{font-size:22px;letter-spacing:.02em}
.pick{display:flex;gap:10px;align-items:center;border:1px solid #FF2E88;border-radius:999px;padding:7px 16px;font-weight:600}.pick i{width:9px;height:9px;border-radius:50%;background:#FF2E88;box-shadow:0 0 10px #FF2E88}
.msgs{flex:1;padding:22px 32px;display:flex;flex-direction:column;gap:16px}
.u{align-self:flex-end;background:linear-gradient(90deg,#FF2E88,#FF9E3D);padding:10px 18px;border-radius:16px 16px 4px 16px;font-weight:600;color:#1A0B2E}
.a{border-left:3px solid #2DE2E6;padding:4px 0 4px 18px;max-width:740px}.a li{margin:6px 0;padding-left:20px;position:relative}.a li:before{content:'\u25C6';position:absolute;left:0;color:#2DE2E6;font-size:11px;top:3px}
.meta{color:#C9B3DA;font-size:12.5px;margin-top:4px}
.comp{margin:0 24px 24px;display:flex;align-items:center;gap:12px;border:1px solid #F8E9FF33;border-radius:14px;padding:14px 16px;color:#C9B3DA}.comp b{margin-left:auto;color:#1A0B2E;background:#2DE2E6;border-radius:10px;padding:6px 14px}`,
`<div class="sun"></div><div class="floor"></div>
<section class="cmd"><div class="brand disp">${hex('#2DE2E6', 30, 12)}OMNEX</div>
<div class="q"><span style="color:#2DE2E6">\u203A</span>chat q3<span style="color:#2DE2E6">|</span><span class="k">Ctrl K</span></div>
<div class="gl">Jump to</div><div class="keys">${C.nav.map((n, i) => `<div class="key${i === 1 ? ' on' : ''}">${n}<kbd>${i + 1}</kbd></div>`).join('')}</div>
<div class="gl">Recent conversations</div>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}">${c.t}<span>${c.time}</span></div>`).join('')}
<div class="gl">Actions</div><div class="cv">Switch model\u2026<span>Ctrl M</span></div><div class="cv">Open split view<span>Ctrl \\</span></div></section>
<main class="chat"><div class="hd"><h1 class="disp">Q3 Release Plan</h1><div class="pick"><i></i>${C.model} \u25BE</div></div>
<div class="msgs"><div class="u">${C.user1}</div><div class="a">${C.intro}${bullets()}<div class="meta">${C.meta}</div></div><div class="u">${C.user2}</div><div class="a">${C.reply2} <span style="color:#2DE2E6">\u2588</span></div></div>
<div class="comp">${C.placeholder}<b>Enter \u21B5</b></div></main>`),
});

/* ---------------------------------------------------------------- 14 */
looks.push({
  slug: 'clinical-teal', name: 'Clinical Calm',
  concept: 'A calm, trustworthy clinical workspace in teal and slate with visible privacy and routing state.',
  mode: 'Light', layoutShort: 'Sidebar + 3 panes + inspector', density: 'Medium', effort: 'Low',
  layout: 'Labeled left sidebar, conversation list with status tags, chat with a structured answer card, and a right inspector for model, data residency, and audit trail; privacy chips in the header.',
  type: 'IBM Plex Sans 400/500/600; IBM Plex Mono for IDs and timestamps.',
  palette: [['Mist', '#F5F9F9'], ['Teal 700', '#0F766E'], ['Teal 100', '#CCFBF1'], ['Slate 800', '#1E293B'], ['Amber 700', '#B45309']],
  bestFor: 'Regulated and healthcare settings; makes local vs cloud routing and audit state explicit.',
  tradeoffs: 'Conservative look; the inspector pane reduces chat width on 1366 px laptops.',
  a11y: 'Teal 700 on white is about 5.5:1. Status chips pair color with an icon and text.',
  contrast: [['#1E293B', '#FFFFFF', 'Body text'], ['#0F766E', '#FFFFFF', 'Teal 700'], ['#64748B', '#F5F9F9', 'Muted']],
  html: () => page('Clinical Calm', 'family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500',
`body{background:#F5F9F9;color:#1E293B;font:14.5px/1.55 'IBM Plex Sans',Segoe UI,sans-serif;display:grid;grid-template-rows:60px 1fr;grid-template-columns:220px 280px 1fr 290px}
.mono{font-family:'IBM Plex Mono',monospace}
.hdr{grid-column:1/-1;background:#fff;border-bottom:1px solid #E2E8F0;display:flex;align-items:center;padding:0 20px;gap:14px}
.hdr img{width:36px;height:36px}.hdr .nm{font-weight:600;font-size:17px}.crumb{color:#64748B;margin-left:24px}.crumb b{color:#1E293B;font-weight:500}
.chip{border-radius:999px;padding:4px 12px;font-size:12.5px;font-weight:500;display:flex;gap:6px;align-items:center}
.ok{background:#CCFBF1;color:#115E59}.wa{background:#FEF3C7;color:#92400E}
.nav{background:#fff;border-right:1px solid #E2E8F0;padding:16px 12px}
.ni{display:flex;gap:12px;align-items:center;padding:9px 12px;border-radius:8px;color:#475569;font-weight:500;margin-bottom:2px}.ni i{font-style:normal;width:18px;text-align:center;color:#94A3B8}
.ni.on{background:#0F766E;color:#fff}.ni.on i{color:#CCFBF1}
.list{border-right:1px solid #E2E8F0;padding:16px}
.sh{font-size:12px;font-weight:600;color:#64748B;text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px;display:flex;justify-content:space-between}
.search{background:#fff;border:1px solid #CBD5E1;border-radius:8px;padding:8px 12px;color:#64748B;margin-bottom:12px}
.cv{background:#fff;border:1px solid #E2E8F0;border-radius:10px;padding:10px 12px;margin-bottom:8px}.cv.on{border-color:#0F766E;box-shadow:0 0 0 3px #CCFBF1}
.cv b{display:block;font-weight:600}.cv span{color:#64748B;font-size:12.5px}
.tg{font-size:11px;font-weight:600;border-radius:4px;padding:1px 6px;margin-left:6px}.tg.c{background:#E0F2FE;color:#075985}.tg.l{background:#CCFBF1;color:#115E59}
.chat{display:flex;flex-direction:column;background:#fff}
.ch{display:flex;justify-content:space-between;align-items:center;padding:14px 24px;border-bottom:1px solid #E2E8F0}
.sel{border:1px solid #CBD5E1;border-radius:8px;padding:7px 12px;display:flex;gap:10px;align-items:center;font-weight:500}.sel i{width:8px;height:8px;border-radius:50%;background:#0F766E}
.msgs{flex:1;padding:20px 28px;display:flex;flex-direction:column;gap:16px}
.m{display:flex;gap:12px}.av{width:32px;height:32px;border-radius:8px;display:grid;place-items:center;font-weight:600;font-size:13px;flex:none}
.av.u{background:#E2E8F0;color:#334155}.av.a{background:#0F766E;color:#fff}
.who{font-weight:600;font-size:13.5px}.who span{color:#94A3B8;font-weight:400;margin-left:8px}
.card{border:1px solid #E2E8F0;border-left:4px solid #0F766E;border-radius:8px;padding:12px 16px;margin-top:6px;background:#F8FAFC}
.card li{margin:5px 0;padding-left:18px;position:relative}.card li:before{content:'\u2713';position:absolute;left:0;color:#0F766E;font-weight:600}
.src{display:flex;gap:8px;margin-top:8px;font-size:12px}.src span{border:1px solid #CBD5E1;border-radius:4px;padding:1px 8px;color:#475569}
.comp{border-top:1px solid #E2E8F0;padding:14px 24px;display:flex;gap:12px;align-items:center}
.in{flex:1;border:1px solid #CBD5E1;border-radius:8px;padding:11px 14px;color:#64748B}
.btn{background:#0F766E;color:#fff;border-radius:8px;padding:10px 18px;font-weight:600}
.insp{border-left:1px solid #E2E8F0;padding:16px}
.box{background:#fff;border:1px solid #E2E8F0;border-radius:10px;padding:12px 14px;margin-bottom:12px}
.kv{display:flex;justify-content:space-between;padding:4px 0;font-size:13px}.kv span:first-child{color:#64748B}
.au{font-size:12px;padding:5px 0;border-bottom:1px dashed #E2E8F0;color:#475569}`,
`<header class="hdr"><img src="${LOGO}"><span class="nm">Omnex</span><span class="crumb">Workspace / AI Chat / <b>Q3 release plan</b></span><span style="margin-left:auto" class="chip ok">\u2713 PHI redaction on</span><span class="chip ok">\u2302 Local-first routing</span><span class="chip wa">\u26A0 1 provider degraded</span></header>
<nav class="nav">${C.nav.map((n, i) => `<div class="ni${i === 1 ? ' on' : ''}"><i>${C.icons[i]}</i>${n}</div>`).join('')}</nav>
<section class="list"><div class="sh"><span>Conversations</span><span style="color:#0F766E">+ New</span></div><div class="search">\u2315 Filter by title or model</div>
${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><b>${c.t}</b><span>${c.s}</span><span class="tg ${/local|LM|Llama/.test(c.s) ? 'l' : 'c'}">${/local|LM|Llama/.test(c.s) ? 'LOCAL' : 'CLOUD'}</span><span style="float:right">${c.time}</span></div>`).join('')}</section>
<main class="chat"><div class="ch"><div><div style="font-weight:600;font-size:16px">Q3 release plan</div><div class="mono" style="font-size:12px;color:#94A3B8">CONV-2026-1127-0042</div></div><div class="sel"><i></i>${C.model}<span style="color:#94A3B8">\u25BE</span></div></div>
<div class="msgs"><div class="m"><div class="av u">AK</div><div><div class="who">You<span class="mono">10:41</span></div>${C.user1}</div></div>
<div class="m"><div class="av a">${hex('#fff', 16, 14)}</div><div><div class="who">${C.model}<span class="mono">10:41 \u00B7 ${C.meta}</span></div><div class="card">${C.intro}${bullets()}</div><div class="src"><span>\u25A4 roadmap.json</span><span>\u25A4 release-notes.md</span></div></div></div>
<div class="m"><div class="av u">AK</div><div><div class="who">You<span class="mono">10:42</span></div>${C.user2}</div></div>
<div class="m"><div class="av a">${hex('#fff', 16, 14)}</div><div style="max-width:560px"><div class="who">${C.model}<span>Responding\u2026</span></div>${C.reply2} <span style="color:#0F766E">\u258D</span></div></div></div>
<div class="comp"><div class="in">${C.placeholder}</div><span class="btn">Send</span></div></main>
<aside class="insp"><div class="sh">Inspector</div><div class="box"><div style="font-weight:600;margin-bottom:6px">Model</div><div class="kv"><span>Name</span><span>${C.model}</span></div><div class="kv"><span>Route</span><span>Cloud (US)</span></div><div class="kv"><span>Context</span><span>18k / 1M</span></div></div>
<div class="box"><div style="font-weight:600;margin-bottom:6px">Data residency</div><div class="kv"><span>Stored</span><span>This device</span></div><div class="kv"><span>Retention</span><span>30 days</span></div><div class="kv"><span>Redaction</span><span style="color:#0F766E">Active</span></div></div>
<div class="box"><div style="font-weight:600;margin-bottom:6px">Audit trail</div><div class="au mono">10:42:18 stream.start</div><div class="au mono">10:41:04 redact.pass 0 hits</div><div class="au mono">10:41:02 route.cloud anthropic</div></div></aside>`),
});

/* ---------------------------------------------------------------- 15 */
looks.push({
  slug: 'pastel-dock', name: 'Pastel Playground',
  concept: 'Rounded, bouncy, and friendly: sticker-like conversation cards, candy pastels, and a floating bottom dock.',
  mode: 'Light', layoutShort: 'Bottom dock', density: 'Low', effort: 'Med',
  layout: 'Floating bottom dock for navigation; tilted sticky-note conversation cards on the left; a big rounded chat card in the center-right.',
  type: 'Fredoka 500/600 for headings and labels, Nunito 400/700 for body.',
  palette: [['Cream', '#FFF6EE'], ['Peach', '#FFB4A2'], ['Mint', '#B8F2D0'], ['Lavender', '#D9C8FF'], ['Ink Plum', '#2E2A3B']],
  bestFor: 'Students, families, and first-time AI users; lowers intimidation of a multi-model tool.',
  tradeoffs: 'Can read as unserious for professional use; pastel fills need dark text everywhere.',
  a11y: 'All text uses Ink Plum on pastels (10:1+). Never put white text on pastel fills.',
  contrast: [['#2E2A3B', '#FFF6EE', 'Body text'], ['#2E2A3B', '#D9C8FF', 'Text on lavender'], ['#FFFFFF', '#FFB4A2', 'White on peach (avoid)']],
  html: () => page('Pastel Playground', 'family=Fredoka:wght@500;600;700&family=Nunito:wght@400;600;700',
`body{background:#FFF6EE;color:#2E2A3B;font:16px/1.55 Nunito,Segoe UI,sans-serif;position:relative;background-image:radial-gradient(#F3DCCB 1.5px,transparent 1.5px);background-size:26px 26px}
.f{font-family:Fredoka,Nunito,sans-serif}
.top{position:absolute;left:40px;top:28px;display:flex;align-items:center;gap:12px;font-size:28px;font-weight:600}
.blob{width:48px;height:48px;border-radius:16px;background:#D9C8FF;display:grid;place-items:center;transform:rotate(-8deg);box-shadow:3px 3px 0 #2E2A3B}
.stack{position:absolute;left:40px;top:110px;width:330px}
.stack h3{font-size:20px;margin-bottom:12px;font-weight:600}
.st{border-radius:20px;padding:12px 16px;margin-bottom:12px;border:2.5px solid #2E2A3B;box-shadow:4px 4px 0 #2E2A3B}.st b{display:block;font-family:Fredoka;font-weight:600;font-size:17px}.st span{font-size:13.5px}
.chat{position:absolute;left:410px;top:28px;right:40px;bottom:136px;background:#fff;border:3px solid #2E2A3B;border-radius:36px;box-shadow:8px 8px 0 #2E2A3B;display:flex;flex-direction:column;overflow:hidden}
.hd{display:flex;align-items:center;justify-content:space-between;padding:18px 28px;background:#B8F2D0;border-bottom:3px solid #2E2A3B}
.hd h1{font-size:24px;font-weight:600}
.pick{background:#fff;border:2.5px solid #2E2A3B;border-radius:999px;padding:6px 16px;font-family:Fredoka;font-weight:600;display:flex;gap:8px;align-items:center}
.msgs{flex:1;padding:22px 30px;display:flex;flex-direction:column;gap:16px}
.u{align-self:flex-end;background:#FFB4A2;border:2.5px solid #2E2A3B;padding:10px 18px;border-radius:22px 22px 6px 22px;font-weight:700}
.a{display:flex;gap:12px;max-width:780px}.face{width:42px;height:42px;border-radius:14px;background:#D9C8FF;border:2.5px solid #2E2A3B;display:grid;place-items:center;flex:none}
.bub{background:#F4F0FF;border:2.5px solid #2E2A3B;border-radius:6px 22px 22px 22px;padding:12px 18px}
.bub li{margin:5px 0;padding-left:26px;position:relative}.bub li:before{content:'';position:absolute;left:0;top:5px;width:16px;height:16px;border-radius:6px;border:2px solid #2E2A3B}.bub li:nth-child(1):before{background:#FFE89A}.bub li:nth-child(2):before{background:#B8F2D0}.bub li:nth-child(3):before{background:#BDE0FE}
.meta{font-size:12.5px;color:#6B6480;margin-top:4px}
.comp{margin:0 22px 20px;display:flex;align-items:center;gap:12px;border:2.5px solid #2E2A3B;border-radius:22px;padding:10px 10px 10px 20px;color:#6B6480}.comp b{margin-left:auto;background:#FFE89A;border:2.5px solid #2E2A3B;border-radius:16px;padding:8px 18px;color:#2E2A3B;font-family:Fredoka}
.dock{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);display:flex;gap:10px;background:#fff;border:3px solid #2E2A3B;border-radius:30px;padding:10px 14px;box-shadow:6px 6px 0 #2E2A3B}
.d{display:flex;flex-direction:column;align-items:center;font-family:Fredoka;font-size:12px;font-weight:500;width:84px;gap:3px}.d i{width:48px;height:48px;border-radius:16px;border:2.5px solid #2E2A3B;display:grid;place-items:center;font-style:normal;font-size:19px}
.d.on i{transform:translateY(-8px) rotate(-6deg);box-shadow:3px 3px 0 #2E2A3B}.d.on{font-weight:700}`,
`<div class="top f"><div class="blob">${hex('#2E2A3B', 28, 13)}</div>Omnex</div>
<section class="stack"><h3 class="f">Your chats</h3>${C.convos.map((c, i) => { const bg = ['#D9C8FF', '#FFE89A', '#B8F2D0', '#BDE0FE', '#FFB4A2', '#FFFFFF'][i]; const r = [-2, 1.5, -1, 2, -1.5, 1][i]; return `<div class="st" style="background:${bg};transform:rotate(${r}deg)${c.active ? ';outline:3px dashed #2E2A3B;outline-offset:4px' : ''}"><b>${c.t}</b><span>${c.s} \u00B7 ${c.time}</span></div>`; }).join('')}</section>
<main class="chat"><div class="hd"><h1 class="f">Q3 release plan</h1><div class="pick">${hex('#2E2A3B', 16, 14, '#D9C8FF')}${C.model} \u25BE</div></div>
<div class="msgs"><div class="u">${C.user1}</div><div class="a"><div class="face">${hex('#2E2A3B', 22, 13)}</div><div class="bub">${C.intro}${bullets()}<div class="meta">${C.meta}</div></div></div>
<div class="u">${C.user2}</div><div class="a"><div class="face">${hex('#2E2A3B', 22, 13)}</div><div class="bub">${C.reply2} \u25CF\u25CF\u25CF</div></div></div>
<div class="comp">${C.placeholder}<b>Send!</b></div></main>
<nav class="dock">${C.nav.map((n, i) => { const bg = ['#FFE89A', '#D9C8FF', '#B8F2D0', '#BDE0FE', '#FFB4A2', '#FFE89A', '#B8F2D0', '#D9C8FF', '#FFB4A2'][i]; return `<div class="d${i === 1 ? ' on' : ''}"><i style="background:${bg}">${C.icons[i]}</i>${n}</div>`; }).join('')}</nav>`),
});

module.exports = looks;
