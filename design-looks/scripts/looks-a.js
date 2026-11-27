'use strict';
const { C, LOGO, hex, bullets, page } = require('./common');

const looks = [];

/* ---------------------------------------------------------------- 01 */
looks.push({
  slug: 'terminal-brutalist', name: 'TTY/0 Terminal Brutalist',
  concept: 'A tmux-style split-pane console: everything is monospace text, box-drawing rules, and keyboard shortcuts.',
  mode: 'Dark', layoutShort: 'Split panes', density: 'High', effort: 'Med',
  layout: 'Three tmux-like panes (sessions, log, inspector) under a numbered tab line, with a vim-style status bar and shell-prompt composer.',
  type: 'JetBrains Mono 400/700 for everything; size steps only 12/13/14 px.',
  palette: [['Void', '#0A0A0A'], ['Phosphor', '#D7D7D7'], ['Signal Green', '#3DFF7A'], ['Amber', '#FFB000'], ['Rule', '#3A3A3A']],
  bestFor: 'Power users and developers who live in terminals; very fast keyboard navigation and dense information.',
  tradeoffs: 'Intimidating for non-technical users; rich content (images, tables) needs ASCII fallbacks.',
  a11y: 'Strong text contrast. Green/amber status colors must also carry a text label for color-blind users.',
  contrast: [['#D7D7D7', '#0A0A0A', 'Body text'], ['#3DFF7A', '#0A0A0A', 'Assistant'], ['#FFB000', '#0A0A0A', 'Accent']],
  html: () => page('TTY/0', 'family=JetBrains+Mono:wght@400;700',
`body{background:#0A0A0A;color:#D7D7D7;font:13px/1.55 'JetBrains Mono',Consolas,monospace}
.top{height:34px;display:flex;align-items:center;gap:22px;padding:0 16px;border-bottom:1px solid #3A3A3A}
.brand{color:#0A0A0A;background:#FFB000;padding:2px 10px;font-weight:700;display:flex;gap:8px;align-items:center}
.tab{color:#8A8A8A}.tab b{color:#FFB000;font-weight:400}.tab.on{color:#0A0A0A;background:#D7D7D7;padding:2px 8px}.tab.on b{color:#0A0A0A}
.main{display:grid;grid-template-columns:300px 1fr 300px;height:calc(900px - 34px - 58px - 28px)}
.pane{border-right:1px solid #3A3A3A;padding:14px 16px;overflow:hidden}
.ph{color:#8A8A8A;margin-bottom:10px;white-space:nowrap}.ph b{color:#FFB000}
.cv{padding:6px 8px;margin:0 -8px;display:flex;justify-content:space-between}.cv .i{color:#666;margin-right:10px}
.cv.on{background:#1C1C1C;outline:1px solid #FFB000}.cv.on .t{color:#FFB000}
.cv .s{display:block;color:#777;font-size:12px}
.log{padding:18px 28px}
.u{color:#FFB000;margin:4px 0 2px}.u span{color:#666}
.a{color:#3DFF7A;margin:16px 0 2px}.a span{color:#666}
.txt{padding-left:18px;border-left:1px solid #3A3A3A;margin-left:4px;max-width:780px}
.txt li{margin:6px 0;padding-left:22px;text-indent:-22px}.txt li:before{content:'[*] ';color:#3DFF7A}
.txt b{color:#fff}
.cur{display:inline-block;width:9px;height:16px;background:#3DFF7A;vertical-align:-3px}
.meta{color:#555;font-size:12px;margin-top:6px}
.kv{display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px dashed #262626}.kv span:last-child{color:#fff}
.bar{height:8px;background:#1C1C1C;margin:6px 0 14px}.bar i{display:block;height:100%;background:#3DFF7A}
.sel{border:1px solid #FFB000;padding:8px 10px;margin:6px 0 16px;color:#FFB000;display:flex;justify-content:space-between}
.comp{height:58px;border-top:1px solid #3A3A3A;display:flex;align-items:center;padding:0 16px;gap:10px;font-size:14px}
.comp .p{color:#3DFF7A}.comp .ph2{color:#555}
.status{height:28px;background:#D7D7D7;color:#0A0A0A;display:flex;align-items:center;gap:0;font-size:12px}
.status span{padding:0 14px;height:100%;display:flex;align-items:center}.status .m{background:#3DFF7A;font-weight:700}.status .r{margin-left:auto;background:#FFB000}`,
`<div class="top"><span class="brand">${hex('#0A0A0A', 14, 14)}OMNEX</span>
${C.nav.slice(0, 8).map((n, i) => `<span class="tab${i === 1 ? ' on' : ''}"><b>${i + 1}</b>:${n.toLowerCase().replace(/ /g, '-')}</span>`).join('')}</div>
<div class="main">
 <section class="pane"><div class="ph">┌─ <b>SESSIONS</b> (6) ────────────┐</div>
 ${C.convos.map((c, i) => `<div class="cv${c.active ? ' on' : ''}"><div><span class="i">${String(i + 1).padStart(2, '0')}</span><span class="t">${c.t}</span><span class="s">&nbsp;&nbsp;&nbsp;&nbsp;${c.s}</span></div><span style="color:#666">${c.time}</span></div>`).join('')}
 <div class="ph" style="margin-top:22px">└─ n:new  /:search  d:delete ─┘</div></section>
 <section class="pane log"><div class="ph">── <b>LOG</b> q3-release-plan.chat ── split:off ── stream:on</div>
  <div class="u"><span>10:41:02</span> you&gt;</div><div class="txt">${C.user1}</div>
  <div class="a"><span>10:41:04</span> claude-opus-5.5&gt;</div><div class="txt">${C.intro}${bullets()}<div class="meta"># ${C.meta}</div></div>
  <div class="u"><span>10:42:17</span> you&gt;</div><div class="txt">${C.user2}</div>
  <div class="a"><span>10:42:18</span> claude-opus-5.5&gt; <span>streaming…</span></div><div class="txt">${C.reply2} <span class="cur"></span></div>
 </section>
 <aside class="pane" style="border-right:0"><div class="ph">── <b>MODEL</b> ──────────────</div>
  <div class="sel"><span>▸ ${C.model}</span><span>[m]</span></div>
  <div class="kv"><span>provider</span><span>anthropic</span></div><div class="kv"><span>route</span><span>cloud</span></div><div class="kv"><span>temp</span><span>0.7</span></div><div class="kv"><span>ctx</span><span>18k / 1M</span></div>
  <div class="ph" style="margin-top:22px">── <b>LOCAL</b> ──────────────</div>
  <div class="kv"><span>ollama</span><span style="color:#3DFF7A">up :11434</span></div><div class="kv"><span>lm-studio</span><span style="color:#3DFF7A">up :1234</span></div>
  <div style="margin-top:12px">vram 14.2 / 24 GB</div><div class="bar"><i style="width:59%"></i></div>
  <div>tokens today 48,211</div><div class="bar"><i style="width:34%;background:#FFB000"></i></div>
 </aside>
</div>
<div class="comp"><span class="p">you@omnex:~/chat$</span><span class="ph2">${C.placeholder}</span><span class="cur" style="background:#D7D7D7"></span><span style="margin-left:auto;color:#666">↵ send · ⇧↵ newline · ^K palette</span></div>
<div class="status"><span class="m">-- INSERT --</span><span>chat:q3-release-plan</span><span>model:claude-opus-5.5</span><span class="r">⬢ 4 providers online</span></div>`),
});

/* ---------------------------------------------------------------- 02 */
looks.push({
  slug: 'aurora-glass', name: 'Aurora Glass',
  concept: 'Frosted glass panels float over a slow northern-lights gradient; calm, premium, and atmospheric.',
  mode: 'Dark', layoutShort: 'Floating rail + panels', density: 'Medium', effort: 'Med',
  layout: 'Detached glass icon rail, glass conversation panel, and a large glass chat panel with a pill model picker.',
  type: 'Plus Jakarta Sans 400/600/700; 14 px body, 22 px titles.',
  palette: [['Night', '#070814'], ['Aurora Teal', '#2DE2C5'], ['Aurora Violet', '#7B5CFF'], ['Aurora Pink', '#FF4FD8'], ['Frost Text', '#EEF0FF']],
  bestFor: 'A flagship consumer look and marketing screenshots; signals "modern AI product."',
  tradeoffs: 'backdrop-filter costs GPU on low-end Windows laptops; legibility depends on what sits behind the glass.',
  a11y: 'Text over moving gradients can fall below 4.5:1. Provide a "reduce transparency" setting with solid panels.',
  contrast: [['#EEF0FF', '#1A1C33', 'Text on glass (approx.)'], ['#9EA3C8', '#1A1C33', 'Muted on glass'], ['#2DE2C5', '#070814', 'Teal accent']],
  html: () => page('Aurora Glass', 'family=Plus+Jakarta+Sans:wght@400;600;700',
`body{font:14px/1.6 'Plus Jakarta Sans',Segoe UI,sans-serif;color:#EEF0FF;background:#070814;position:relative}
.sky{position:absolute;inset:0;background:radial-gradient(600px 400px at 18% 20%,rgba(45,226,197,.55),transparent 70%),radial-gradient(700px 500px at 70% 10%,rgba(123,92,255,.6),transparent 70%),radial-gradient(600px 500px at 90% 85%,rgba(255,79,216,.45),transparent 70%),radial-gradient(500px 400px at 35% 95%,rgba(45,140,255,.35),transparent 70%)}
.glass{background:rgba(255,255,255,.07);backdrop-filter:blur(28px) saturate(140%);border:1px solid rgba(255,255,255,.14);box-shadow:0 20px 60px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.12)}
.wrap{position:absolute;inset:24px;display:grid;grid-template-columns:72px 300px 1fr;gap:18px}
.rail{border-radius:28px;display:flex;flex-direction:column;align-items:center;padding:18px 0;gap:10px}
.ri{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;font-size:18px;color:#B9BDE0}
.ri.on{background:linear-gradient(135deg,#2DE2C5,#7B5CFF);color:#fff;box-shadow:0 6px 20px rgba(123,92,255,.6)}
.list{border-radius:24px;padding:22px 16px}
h2{font-size:20px;font-weight:700;margin:0 6px 14px}
.search{border-radius:14px;padding:10px 14px;color:#9EA3C8;background:rgba(0,0,0,.2);border:1px solid rgba(255,255,255,.1);margin-bottom:14px}
.cv{padding:12px 14px;border-radius:16px;margin-bottom:6px}.cv b{font-weight:600;display:block}.cv span{color:#9EA3C8;font-size:12.5px}
.cv.on{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.18)}
.chat{border-radius:28px;display:flex;flex-direction:column;overflow:hidden}
.ch{display:flex;align-items:center;justify-content:space-between;padding:20px 28px;border-bottom:1px solid rgba(255,255,255,.1)}
.pill{display:flex;align-items:center;gap:10px;padding:8px 16px;border-radius:999px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.18);font-weight:600}
.dot{width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,#2DE2C5,#FF4FD8);box-shadow:0 0 12px #2DE2C5}
.msgs{flex:1;padding:28px 48px;display:flex;flex-direction:column;gap:20px}
.u{align-self:flex-end;background:linear-gradient(135deg,rgba(123,92,255,.85),rgba(255,79,216,.7));padding:12px 18px;border-radius:20px 20px 6px 20px;max-width:520px;font-weight:600}
.a{display:flex;gap:14px;max-width:760px}.av{width:34px;height:34px;border-radius:12px;display:grid;place-items:center;background:rgba(255,255,255,.1);flex:none}
.a li{margin:8px 0;padding-left:18px;position:relative}.a li:before{content:'';position:absolute;left:0;top:9px;width:7px;height:7px;border-radius:50%;background:#2DE2C5}
.meta{color:#9EA3C8;font-size:12px;margin-top:6px}
.cur{display:inline-block;width:8px;height:8px;border-radius:50%;background:#2DE2C5;box-shadow:0 0 10px #2DE2C5;margin-left:6px}
.comp{margin:0 28px 24px;border-radius:22px;padding:16px 18px;display:flex;align-items:center;gap:12px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.16)}
.send{margin-left:auto;width:40px;height:40px;border-radius:14px;background:linear-gradient(135deg,#2DE2C5,#7B5CFF);display:grid;place-items:center;font-weight:700}`,
`<div class="sky"></div><div class="wrap">
<nav class="rail glass">${hex('#2DE2C5', 34, 12)}<div style="height:12px"></div>${C.icons.map((ic, i) => `<div class="ri${i === 1 ? ' on' : ''}" title="${C.nav[i]}">${ic}</div>`).join('')}</nav>
<section class="list glass"><h2>Chats</h2><div class="search">⌕&nbsp; Search conversations</div>
${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><b>${c.t}</b><span>${c.s} · ${c.time}</span></div>`).join('')}</section>
<main class="chat glass"><div class="ch"><div style="font-size:18px;font-weight:700">Q3 release plan</div><div class="pill"><span class="dot"></span>${C.model} <span style="color:#9EA3C8">▾</span></div><div style="color:#9EA3C8">⇆ Split &nbsp; ⋯</div></div>
<div class="msgs"><div class="u">${C.user1}</div>
<div class="a"><div class="av">${hex('#2DE2C5', 18, 14)}</div><div>${C.intro}${bullets()}<div class="meta">${C.meta}</div></div></div>
<div class="u">${C.user2}</div>
<div class="a"><div class="av">${hex('#2DE2C5', 18, 14)}</div><div>${C.reply2}<span class="cur"></span></div></div></div>
<div class="comp"><span style="color:#9EA3C8">＋</span><span style="color:#9EA3C8">${C.placeholder}</span><span class="send">↑</span></div></main>
</div>`),
});

/* ---------------------------------------------------------------- 03 */
looks.push({
  slug: 'swiss-grid', name: 'Swiss International Grid',
  concept: 'Strict 12-column grid, oversized grotesque type, black rules, and a single signal red.',
  mode: 'Light', layoutShort: 'Top nav + grid', density: 'Medium', effort: 'Med',
  layout: 'Horizontal numbered top navigation; giant page title; 3-column conversation index beside a 9-column chat with a label gutter.',
  type: 'Inter Tight 500/800; 15 px body, 84 px display title, tabular numerals.',
  palette: [['Paper', '#FFFFFF'], ['Ink', '#111111'], ['Signal Red', '#E4002B'], ['Gray 10', '#F2F2F2'], ['Gray 60', '#6B6B6B']],
  bestFor: 'Teams that value clarity and order; reads as confident and professional in reviews and demos.',
  tradeoffs: 'Large display type consumes vertical space; rigid grid makes narrow windows harder.',
  a11y: 'Excellent contrast. Red is used for emphasis only; never as the sole state indicator.',
  contrast: [['#111111', '#FFFFFF', 'Body text'], ['#E4002B', '#FFFFFF', 'Signal red'], ['#6B6B6B', '#FFFFFF', 'Secondary']],
  html: () => page('Swiss Grid', 'family=Inter+Tight:wght@400;500;700;800',
`body{background:#fff;color:#111;font:15px/1.55 'Inter Tight',Helvetica,Arial,sans-serif}
.top{display:grid;grid-template-columns:repeat(12,1fr);gap:24px;padding:22px 48px;border-bottom:2px solid #111;align-items:center}
.logo{grid-column:span 2;display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;letter-spacing:-.02em}.logo img{width:40px;height:40px}
.nav{grid-column:span 10;display:flex;gap:26px;font-weight:500;font-size:14px}.nav span{color:#6B6B6B}.nav i{font-style:normal;font-size:11px;vertical-align:super;margin-right:3px}
.nav .on{color:#111;border-bottom:3px solid #E4002B;padding-bottom:4px}
.hero{display:grid;grid-template-columns:repeat(12,1fr);gap:24px;padding:26px 48px 18px;align-items:end;border-bottom:1px solid #111}
.hero h1{grid-column:span 8;font-size:84px;line-height:.9;font-weight:800;letter-spacing:-.045em}
.hero .r{grid-column:span 4;display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.sel{border:2px solid #111;padding:10px 14px;font-weight:700;display:flex;gap:40px;min-width:300px;justify-content:space-between}.sel em{font-style:normal;color:#E4002B}
.grid{display:grid;grid-template-columns:repeat(12,1fr);gap:24px;padding:0 48px;height:520px}
.idx{grid-column:span 3;border-right:1px solid #111;padding:18px 24px 0 0}
.lbl{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#6B6B6B;margin-bottom:10px}
.cv{display:grid;grid-template-columns:34px 1fr;padding:11px 0;border-top:1px solid #DADADA}.cv .n{font-weight:700;font-variant-numeric:tabular-nums}
.cv.on .n,.cv.on b{color:#E4002B}.cv b{display:block;font-weight:700}.cv span{color:#6B6B6B;font-size:13px}
.chat{grid-column:span 9;padding-top:18px}
.row{display:grid;grid-template-columns:150px 1fr;gap:24px;padding:14px 0;border-top:1px solid #DADADA}
.row .who{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em}.row .who span{display:block;color:#6B6B6B;font-weight:500;text-transform:none;letter-spacing:0}
.q{font-size:26px;font-weight:700;letter-spacing:-.02em;line-height:1.2}
.row li{display:grid;grid-template-columns:28px 1fr;margin:6px 0;max-width:760px}.row li:before{content:counter(c,decimal-leading-zero);counter-increment:c;color:#E4002B;font-weight:800;font-size:13px;padding-top:2px}.row ul{counter-reset:c}
.cur{display:inline-block;width:10px;height:18px;background:#E4002B;vertical-align:-3px}
.comp{position:absolute;left:48px;right:48px;bottom:24px;display:grid;grid-template-columns:repeat(12,1fr);gap:24px}
.comp .in{grid-column:4/span 9;border:2px solid #111;padding:16px 18px;display:flex;justify-content:space-between;color:#6B6B6B}.comp b{color:#fff;background:#E4002B;padding:2px 14px;font-weight:700}`,
`<header class="top"><div class="logo"><img src="${LOGO}">Omnex</div><nav class="nav">${C.nav.map((n, i) => `<span class="${i === 1 ? 'on' : ''}"><i>${String(i + 1).padStart(2, '0')}</i>${n}</span>`).join('')}</nav></header>
<section class="hero"><h1>AI Chat</h1><div class="r"><div class="lbl" style="margin:0">Model</div><div class="sel">${C.model}<em>▼</em></div><div style="font-size:13px;color:#6B6B6B">${C.provider} · Split view off</div></div></section>
<section class="grid"><div class="idx"><div class="lbl">Index — 6 conversations</div>${C.convos.map((c, i) => `<div class="cv${c.active ? ' on' : ''}"><span class="n">${String(i + 1).padStart(2, '0')}</span><div><b>${c.t}</b><span>${c.s} / ${c.time}</span></div></div>`).join('')}</div>
<div class="chat"><div class="lbl">Q3 release plan</div>
<div class="row"><div class="who">You<span>10:41</span></div><div class="q">${C.user1}</div></div>
<div class="row"><div class="who">${C.model}<span>${C.meta}</span></div><div>${C.intro}${bullets()}</div></div>
<div class="row"><div class="who">You<span>10:42</span></div><div class="q" style="font-size:20px">${C.user2}</div></div>
<div class="row"><div class="who">${C.model}<span>Streaming</span></div><div style="max-width:760px">${C.reply2} <span class="cur"></span></div></div></div></section>
<div class="comp"><div class="in">${C.placeholder}<b>Send →</b></div></div>`),
});

/* ---------------------------------------------------------------- 04 */
const bevel = 'box-shadow:inset -1px -1px #0a0a0a,inset 1px 1px #fff,inset -2px -2px #808080,inset 2px 2px #dfdfdf';
const sunk = 'box-shadow:inset -1px -1px #fff,inset 1px 1px #808080,inset -2px -2px #dfdfdf,inset 2px 2px #0a0a0a';
looks.push({
  slug: 'retro-90s-os', name: 'Retro 90s Desktop',
  concept: 'Omnex as a 1995 desktop: beveled gray windows, a teal desktop, and a Start-style taskbar.',
  mode: 'Light', layoutShort: 'MDI windows + taskbar', density: 'High', effort: 'High',
  layout: 'Multiple-document interface: desktop icons for navigation, a Conversations window, a main chat window with menu bar and toolbar, and a taskbar.',
  type: 'Tahoma / MS Sans Serif 11-12 px; bold title bars; no anti-aliasing feel.',
  palette: [['Desktop Teal', '#008080'], ['Chrome Gray', '#C0C0C0'], ['Title Navy', '#000080'], ['Title Blue', '#1084D0'], ['Window White', '#FFFFFF']],
  bestFor: 'A nostalgic theme option, launch-day novelty, and community goodwill; highly recognizable.',
  tradeoffs: 'Tiny type and dense chrome hurt readability at 4K scaling; not a credible default for enterprise.',
  a11y: '11 px type is below comfortable size; ship with a 125% scale default. Bevel edges convey state without color.',
  contrast: [['#000000', '#C0C0C0', 'Chrome text'], ['#FFFFFF', '#000080', 'Title bar'], ['#000000', '#FFFFFF', 'Content']],
  html: () => page('Retro 90s', 'family=VT323',
`body{background:#008080;font:12px/1.4 Tahoma,'MS Sans Serif',Arial,sans-serif;color:#000;position:relative}
.icons{position:absolute;left:14px;top:14px;display:grid;grid-template-rows:repeat(9,78px);gap:2px;width:84px}
.ic{display:flex;flex-direction:column;align-items:center;color:#fff;text-align:center;gap:4px}.ic .g{width:36px;height:36px;display:grid;place-items:center;background:#C0C0C0;${bevel};font-size:18px;color:#000080}
.ic.on span{background:#000080;outline:1px dotted #fff}
.win{position:absolute;background:#C0C0C0;${bevel};padding:3px}
.tb{background:linear-gradient(90deg,#000080,#1084D0);color:#fff;font-weight:700;height:22px;display:flex;align-items:center;padding:0 4px;gap:6px}
.tb .b{margin-left:auto;display:flex;gap:2px}.tb .b i{width:18px;height:16px;background:#C0C0C0;${bevel};color:#000;font-style:normal;font-size:10px;display:grid;place-items:center}
.tb.off{background:linear-gradient(90deg,#808080,#B5B5B5);color:#DCDCDC}
.menu{display:flex;gap:14px;padding:4px 6px}.menu u{text-decoration:underline}
.tool{display:flex;gap:6px;padding:4px 6px;align-items:center;border-top:1px solid #808080;border-bottom:1px solid #fff}
.btn{${bevel};padding:4px 12px;background:#C0C0C0;min-width:72px;text-align:center}
.combo{${sunk};background:#fff;display:flex;align-items:center;width:230px;padding:2px 2px 2px 6px;justify-content:space-between}.combo i{${bevel};width:16px;height:18px;font-style:normal;font-size:9px;display:grid;place-items:center;background:#C0C0C0}
.well{${sunk};background:#fff;margin:6px;padding:12px 14px;overflow:hidden}
.lb{${sunk};background:#fff;margin:6px;padding:2px}
.lb div{padding:5px 6px;display:flex;gap:6px}.lb .on{background:#000080;color:#fff}
.who{font-weight:700;margin-top:10px}.who.c{color:#000080}
.well li{margin:5px 0 5px 22px;list-style:square}
.st{display:flex;gap:4px;padding:2px}.st span{${sunk};padding:2px 6px;flex:1}
.comp{display:flex;gap:6px;margin:0 6px 6px;align-items:stretch}.comp .t{${sunk};background:#fff;flex:1;padding:8px;color:#808080;height:52px}
.task{position:absolute;left:0;right:0;bottom:0;height:34px;background:#C0C0C0;border-top:1px solid #fff;display:flex;align-items:center;gap:6px;padding:0 4px}
.start{${bevel};padding:3px 8px;font-weight:700;display:flex;gap:6px;align-items:center}
.tsk{${sunk};padding:4px 10px;width:200px;background:#dcdcdc;font-weight:700}.tsk.o{${bevel};background:#C0C0C0;font-weight:400}
.clock{margin-left:auto;${sunk};padding:4px 12px}`,
`<div class="icons">${C.nav.map((n, i) => `<div class="ic${i === 1 ? ' on' : ''}"><div class="g">${C.icons[i]}</div><span>${n}</span></div>`).join('')}</div>
<div class="win" style="left:122px;top:40px;width:300px;height:560px"><div class="tb off">${hex('#DCDCDC', 14, 14)}Conversations<div class="b"><i>_</i><i>□</i><i>✕</i></div></div>
<div class="menu"><span><u>F</u>ile</span><span><u>V</u>iew</span></div>
<div class="lb" style="height:430px">${C.convos.map(c => `<div class="${c.active ? 'on' : ''}">🗎&nbsp;${c.t}</div>`).join('').replace(/🗎/g, '▤')}</div>
<div style="display:flex;gap:6px;padding:0 6px"><span class="btn">New...</span><span class="btn">Delete</span></div></div>
<div class="win" style="left:400px;top:22px;width:1010px;height:790px;display:flex;flex-direction:column"><div class="tb">${hex('#fff', 14, 14)}Omnex AI Chat - [Q3 release plan]<div class="b"><i>_</i><i>□</i><i>✕</i></div></div>
<div class="menu"><span><u>F</u>ile</span><span><u>E</u>dit</span><span><u>V</u>iew</span><span><u>M</u>odel</span><span><u>S</u>plit</span><span><u>W</u>indow</span><span><u>H</u>elp</span></div>
<div class="tool"><span class="btn">▤ New</span><span class="btn">⇆ Split</span><span style="margin-left:14px">Model:</span><div class="combo">${C.model}<i>▼</i></div><span style="color:#404040">${C.provider}</span></div>
<div class="well" style="flex:1;font-size:13px">
<div class="who">You wrote:</div><div>${C.user1}</div>
<div class="who c">${C.model} wrote:</div><div>${C.intro}${bullets()}</div><div style="color:#808080">(${C.meta})</div>
<div class="who">You wrote:</div><div>${C.user2}</div>
<div class="who c">${C.model} is typing...</div><div style="max-width:780px">${C.reply2} █</div>
<div style="margin-top:18px;width:300px;${sunk};height:16px;padding:2px;background:#fff"><div style="width:70%;height:100%;background:repeating-linear-gradient(90deg,#000080 0 10px,transparent 10px 12px)"></div></div></div>
<div class="comp"><div class="t">${C.placeholder}</div><div style="display:flex;flex-direction:column;gap:4px"><span class="btn" style="font-weight:700;outline:1px solid #000">Send</span><span class="btn">Attach...</span></div></div>
<div class="st"><span>Ready</span><span>Streaming 42 tok/s</span><span>${C.meta}</span><span>4 providers online</span></div></div>
<div class="task"><span class="start">${hex('#000080', 16, 14)}Omnex</span><span class="tsk">▤ Omnex AI Chat</span><span class="tsk o">▤ Conversations</span><span class="tsk o">⬢ Ollama</span><span class="clock">10:42 AM</span></div>`),
});

/* ---------------------------------------------------------------- 05 */
const neuOut = 'box-shadow:8px 8px 18px #BEC5D1,-8px -8px 18px #FFFFFF';
const neuIn = 'box-shadow:inset 6px 6px 12px #C3CAD5,inset -6px -6px 12px #FFFFFF';
looks.push({
  slug: 'neumorphic-soft', name: 'Neumorphic Soft',
  concept: 'Extruded and pressed controls molded from one soft gray material; tactile and quiet.',
  mode: 'Light', layoutShort: 'Icon sidebar + cards', density: 'Low', effort: 'Med',
  layout: 'Round icon sidebar, raised conversation cards (active is pressed in), an inset chat well, and a pressed composer with a round send button.',
  type: 'Nunito 400/700/800; 15 px body with generous line height.',
  palette: [['Clay', '#E6EAF0'], ['Highlight', '#FFFFFF'], ['Shade', '#BEC5D1'], ['Indigo', '#5A4FE0'], ['Slate Text', '#343B4C']],
  bestFor: 'Calm personal-assistant use and touchscreen Windows devices; very friendly first impression.',
  tradeoffs: 'Low edge contrast makes boundaries hard to see; shadows are expensive to tune for dark mode.',
  a11y: 'Control boundaries are defined by shadow, below the 3:1 non-text contrast guideline. Add a 1 px outline in high-contrast mode.',
  contrast: [['#343B4C', '#E6EAF0', 'Body text'], ['#7D869A', '#E6EAF0', 'Muted text'], ['#BEC5D1', '#E6EAF0', 'Edge shadow (non-text)']],
  html: () => page('Neumorphic Soft', 'family=Nunito:wght@400;600;700;800',
`body{background:#E6EAF0;color:#343B4C;font:15px/1.65 Nunito,Segoe UI,sans-serif;display:grid;grid-template-columns:110px 330px 1fr;gap:28px;padding:30px}
.side{display:flex;flex-direction:column;align-items:center;gap:16px;padding:20px 0;border-radius:36px;${neuOut}}
.b{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;font-size:19px;color:#7D869A;${neuOut}}
.b.on{${neuIn};color:#5A4FE0}
.logo{width:62px;height:62px;border-radius:22px;display:grid;place-items:center;${neuOut};margin-bottom:8px}
.col{display:flex;flex-direction:column;gap:16px}
h2{font-weight:800;font-size:24px;padding:6px 8px 0}
.search{border-radius:20px;padding:14px 18px;color:#7D869A;${neuIn}}
.cv{border-radius:22px;padding:16px 20px;${neuOut}}.cv b{display:block;font-weight:700}.cv span{color:#7D869A;font-size:13px}
.cv.on{${neuIn}}.cv.on b{color:#5A4FE0}
.main{border-radius:40px;padding:26px;display:flex;flex-direction:column;${neuOut}}
.hd{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px}
.pick{border-radius:999px;padding:10px 22px;${neuOut};font-weight:700;display:flex;gap:10px;align-items:center}.pick i{width:10px;height:10px;border-radius:50%;background:#5A4FE0;box-shadow:0 0 0 4px #D9D7FA}
.well{flex:1;border-radius:30px;${neuIn};padding:28px 34px;display:flex;flex-direction:column;gap:20px}
.u{align-self:flex-end;border-radius:22px 22px 8px 22px;padding:12px 20px;background:#5A4FE0;color:#fff;font-weight:700;box-shadow:6px 6px 14px #B4BBCB,-6px -6px 14px #fff}
.a{border-radius:22px 22px 22px 8px;padding:16px 22px;max-width:760px;${neuOut};background:#E9EDF3}
.a li{margin:6px 0;padding-left:20px;position:relative}.a li:before{content:'';position:absolute;left:0;top:10px;width:8px;height:8px;border-radius:50%;background:#5A4FE0}
.meta{color:#7D869A;font-size:12.5px;margin-top:4px}
.comp{display:flex;gap:18px;margin-top:22px;align-items:center}.comp .in{flex:1;border-radius:24px;${neuIn};padding:18px 22px;color:#7D869A}
.send{width:60px;height:60px;border-radius:50%;display:grid;place-items:center;font-size:22px;color:#5A4FE0;${neuOut}}`,
`<nav class="side"><div class="logo">${hex('#5A4FE0', 34, 12)}</div>${C.icons.map((ic, i) => `<div class="b${i === 1 ? ' on' : ''}">${ic}</div>`).join('')}</nav>
<section class="col"><h2>Conversations</h2><div class="search">⌕ &nbsp;Search</div>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><b>${c.t}</b><span>${c.s} · ${c.time}</span></div>`).join('')}</section>
<main class="main"><div class="hd"><div><div style="font-weight:800;font-size:22px">Q3 release plan</div><div style="color:#7D869A;font-size:13px">AI Chat · started 10:41</div></div><div class="pick"><i></i>${C.model} <span style="color:#7D869A">⌄</span></div></div>
<div class="well"><div class="u">${C.user1}</div><div class="a">${C.intro}${bullets()}<div class="meta">${C.meta}</div></div><div class="u">${C.user2}</div><div class="a">${C.reply2} <span style="color:#5A4FE0">●</span></div></div>
<div class="comp"><div class="in">${C.placeholder}</div><div class="send">➤</div></div></main>`),
});

module.exports = looks;
