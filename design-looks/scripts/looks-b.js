'use strict';
const { C, LOGO, hex, bullets, page } = require('./common');

const looks = [];

/* ---------------------------------------------------------------- 06 */
looks.push({
  slug: 'editorial-serif', name: 'The Omnex Gazette',
  concept: 'A broadsheet newspaper: masthead, section bar, column rules, and answers set like articles.',
  mode: 'Light', layoutShort: 'Masthead + columns', density: 'Medium', effort: 'Med',
  layout: 'Masthead with dateline, section bar for navigation, three newspaper columns: "In this edition" list, the chat as an article, and a "Briefs" sidebar.',
  type: 'Playfair Display 700/900 headlines, Source Serif 4 body, Libre Franklin small caps for labels.',
  palette: [['Newsprint', '#F3EEE3'], ['Ink', '#1B1A17'], ['Editor Red', '#B3261E'], ['Column Rule', '#C9C1B0'], ['Caption Gray', '#6B655A']],
  bestFor: 'Long-form reading, research, and writing workflows; makes AI answers feel considered and citable.',
  tradeoffs: 'Serif body at small sizes is less crisp on low-DPI Windows screens; chat feels less "live."',
  a11y: 'High ink-on-paper contrast. Drop caps and small caps need real text (not images) for screen readers.',
  contrast: [['#1B1A17', '#F3EEE3', 'Body text'], ['#B3261E', '#F3EEE3', 'Editor red'], ['#6B655A', '#F3EEE3', 'Captions']],
  html: () => page('Gazette', 'family=Playfair+Display:wght@700;900&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=Libre+Franklin:wght@500;700',
`body{background:#F3EEE3;color:#1B1A17;font:16px/1.55 'Source Serif 4',Georgia,serif;padding:18px 44px}
.sc{font-family:'Libre Franklin',Arial,sans-serif;font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:700}
.dl{display:flex;justify-content:space-between;border-bottom:1px solid #1B1A17;padding-bottom:6px;color:#6B655A}
.mast{display:flex;align-items:center;justify-content:center;gap:18px;padding:8px 0 4px}
.mast h1{font-family:'Playfair Display',serif;font-weight:900;font-size:64px;letter-spacing:-.01em;line-height:1}
.mast img{width:58px;height:58px}
.tag{text-align:center;font-style:italic;color:#6B655A;margin-bottom:6px}
.sec{display:flex;justify-content:center;gap:26px;border-top:3px double #1B1A17;border-bottom:1px solid #1B1A17;padding:8px 0}
.sec span.on{color:#B3261E;border-bottom:2px solid #B3261E}
.cols{display:grid;grid-template-columns:250px 1fr 260px;margin-top:16px;height:560px}
.col{padding:0 22px;border-right:1px solid #C9C1B0}.col:first-child{padding-left:0}.col:last-child{border:0;padding-right:0}
.cv{padding:9px 0;border-bottom:1px solid #C9C1B0}.cv b{font-family:'Playfair Display',serif;font-size:17px;display:block;line-height:1.25}.cv span{font-size:13px;color:#6B655A;font-style:italic}
.cv.on b{color:#B3261E}
.kick{color:#B3261E;margin-bottom:4px}
h2{font-family:'Playfair Display',serif;font-size:40px;line-height:1.05;font-weight:900;margin-bottom:8px}
.by{display:flex;gap:12px;align-items:center;color:#6B655A;font-size:14px;border-top:1px solid #1B1A17;border-bottom:1px solid #C9C1B0;padding:6px 0;margin-bottom:12px}
.by .pick{color:#1B1A17;border:1px solid #1B1A17;padding:2px 10px;font-weight:600;font-style:normal}
.body{column-count:2;column-gap:28px;column-rule:1px solid #C9C1B0;font-size:15.5px}
.body p:first-child::first-letter{font-family:'Playfair Display',serif;float:left;font-size:58px;line-height:.85;padding:4px 8px 0 0;color:#B3261E;font-weight:900}
.body li{margin:6px 0;padding-left:16px;text-indent:-16px}.body li:before{content:'■ ';color:#B3261E;font-size:11px}
.pq{break-inside:avoid;border-top:3px solid #1B1A17;border-bottom:1px solid #1B1A17;margin:10px 0;padding:8px 0;font-family:'Playfair Display',serif;font-size:19px;font-style:italic;line-height:1.3}
.brief{padding:10px 0;border-bottom:1px solid #C9C1B0;font-size:14px}.brief b{font-family:'Playfair Display',serif;font-size:17px;display:block}
.comp{position:absolute;left:44px;right:44px;bottom:18px;border-top:3px double #1B1A17;padding-top:10px;display:flex;align-items:center;gap:16px}
.comp .in{flex:1;border-bottom:1px solid #1B1A17;padding:6px 2px;font-style:italic;color:#6B655A}
.comp .go{background:#1B1A17;color:#F3EEE3;padding:8px 18px}`,
`<div class="dl sc"><span>Friday, November 27, 2026</span><span>Vol. 1 · No. 9 · Local Edition</span><span>4 providers online</span></div>
<div class="mast"><img src="${LOGO}"><h1>The Omnex Gazette</h1></div><div class="tag">Every AI. One destination.</div>
<nav class="sec sc">${C.nav.map((n, i) => `<span class="${i === 1 ? 'on' : ''}">${n}</span>`).join('')}</nav>
<div class="cols"><section class="col"><div class="sc kick">In this edition</div>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><b>${c.t}</b><span>${c.s}, ${c.time}</span></div>`).join('')}</section>
<article class="col"><div class="sc kick">AI Chat · Asked by you at 10:41</div><h2>${C.user1}</h2>
<div class="by"><span>Answered by</span><span class="pick">${C.model} ▾</span><span>${C.provider}</span><span style="margin-left:auto">${C.meta}</span></div>
<div class="body"><p>${C.intro}</p>${bullets()}<div class="pq">“${C.user2}”<div class="sc" style="font-style:normal;color:#6B655A;margin-top:4px">Follow-up from you, 10:42</div></div><p>${C.reply2} <span style="color:#B3261E">▍</span></p></div></article>
<aside class="col"><div class="sc kick">Briefs</div><div class="brief"><b>Local desk</b>Ollama and LM Studio are online; 14.2 of 24 GB VRAM in use.</div><div class="brief"><b>Markets of thought</b>48,211 tokens today across 4 providers, 34% of budget.</div><div class="brief"><b>Automation</b>Two jobs scheduled tonight: weekly digest and repo summary.</div><div class="brief"><b>Split view</b>Compare any two models side by side from the Split menu.</div></aside></div>
<div class="comp"><span class="sc">Your next question</span><div class="in">${C.placeholder}</div><span class="go sc">Send to press</span></div>`),
});

/* ---------------------------------------------------------------- 07 */
const cut = 'clip-path:polygon(14px 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%,0 14px)';
looks.push({
  slug: 'cyberpunk-hud', name: 'Neon HUD (Split View)',
  concept: 'A cyberpunk heads-up display with angled frames and neon edges; shows the split view with two models racing.',
  mode: 'Dark', layoutShort: 'HUD + split canvas', density: 'High', effort: 'High',
  layout: 'Segmented HUD top bar, a narrow channel list, and a split canvas with two chat channels (cloud vs local) sharing one broadcast composer.',
  type: 'Orbitron 700 for labels, Rajdhani 500/600 for body, Share Tech Mono for telemetry.',
  palette: [['Black Ice', '#05060A'], ['Neon Cyan', '#00F0FF'], ['Hot Magenta', '#FF2A6D'], ['Volt Yellow', '#FCEE0A'], ['Hull', '#0E1A24']],
  bestFor: 'Showcasing split view and model comparison; appeals to gamers and enthusiasts running local models.',
  tradeoffs: 'Visual noise and clip-path frames raise implementation cost; can feel gimmicky for business users.',
  a11y: 'Neon on black is high contrast, but glow and scanlines reduce legibility. Respect prefers-reduced-motion and offer a "no effects" toggle.',
  contrast: [['#C8F7FF', '#05060A', 'Body text'], ['#FF2A6D', '#05060A', 'Magenta'], ['#00F0FF', '#0E1A24', 'Cyan on hull']],
  html: () => page('Neon HUD', 'family=Orbitron:wght@500;700;900&family=Rajdhani:wght@500;600;700&family=Share+Tech+Mono',
`body{background:#05060A;color:#C8F7FF;font:600 16px/1.45 Rajdhani,'Segoe UI',sans-serif;position:relative}
body:after{content:'';position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,240,255,.035) 0 1px,transparent 1px 3px);pointer-events:none}
.o{font-family:Orbitron,sans-serif;letter-spacing:.12em;text-transform:uppercase}
.m{font-family:'Share Tech Mono',monospace}
.top{height:56px;display:flex;align-items:center;gap:6px;padding:0 18px;border-bottom:1px solid #00F0FF44}
.brand{display:flex;gap:10px;align-items:center;font-weight:900;font-size:18px;color:#00F0FF;margin-right:18px;text-shadow:0 0 12px #00F0FF}
.seg{font-size:10.5px;padding:8px 12px;color:#5E8A96;border:1px solid #12323C;${cut}}.seg.on{color:#05060A;background:#00F0FF;box-shadow:0 0 18px #00F0FF}
.sys{margin-left:auto;font-size:13px;color:#FCEE0A}
.wrap{display:grid;grid-template-columns:250px 1fr 1fr;gap:14px;padding:14px 18px;height:calc(900px - 56px - 96px)}
.fr{background:#0E1A24;border:1px solid #00F0FF55;${cut};padding:14px;position:relative;overflow:hidden}
.fr.mg{border-color:#FF2A6D88}
.lbl{font-size:10px;color:#00F0FF;margin-bottom:10px;display:flex;justify-content:space-between}
.cv{padding:8px 10px;margin-bottom:6px;border-left:2px solid #12323C}.cv b{display:block;font-weight:700}.cv span{font-size:12px;color:#5E8A96}
.cv.on{border-left-color:#FCEE0A;background:#FCEE0A12}.cv.on b{color:#FCEE0A}
.hd{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #00F0FF33;padding-bottom:10px;margin-bottom:14px}
.pick{font-size:11px;padding:6px 12px;border:1px solid #00F0FF;color:#00F0FF;${cut}}.mg .pick{border-color:#FF2A6D;color:#FF2A6D}
.u{border:1px solid #FCEE0A66;background:#FCEE0A10;padding:8px 12px;margin:8px 0 14px;color:#FCEE0A}
.u:before{content:'>> USER  ';font-family:'Share Tech Mono';font-size:12px;color:#FCEE0A99}
.a{padding:4px 0 8px 12px;border-left:2px solid #00F0FF;margin-bottom:12px}.mg .a{border-left-color:#FF2A6D}
.a li{margin:5px 0;padding-left:16px;position:relative}.a li:before{content:'▸';position:absolute;left:0;color:#00F0FF}.mg .a li:before{color:#FF2A6D}
.a b{color:#fff}
.tel{font-size:12px;color:#5E8A96;display:flex;gap:16px;margin-top:6px}
.cur{display:inline-block;width:10px;height:17px;background:#00F0FF;box-shadow:0 0 10px #00F0FF;vertical-align:-3px}
.comp{position:absolute;left:18px;right:18px;bottom:16px;height:64px;display:flex;align-items:center;gap:14px;padding:0 18px;border:1px solid #FCEE0A;background:#FCEE0A0A;${cut}}
.comp .p{color:#FCEE0A}.comp .go{margin-left:auto;background:#FCEE0A;color:#05060A;padding:10px 18px;font-size:12px;font-weight:700;${cut}}`,
`<header class="top"><div class="brand o">${hex('#00F0FF', 26, 12)}Omnex</div>${C.nav.map((n, i) => `<span class="seg o${i === 1 ? ' on' : ''}">${n}</span>`).join('')}<span class="sys m">SYS ● 4/4 LINKS · VRAM 59%</span></header>
<div class="wrap">
<section class="fr"><div class="lbl o"><span>Channels</span><span>06</span></div>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><b>${c.t}</b><span class="m">${c.s} // ${c.time}</span></div>`).join('')}</section>
<section class="fr"><div class="hd"><span class="o" style="font-size:12px">CH-A // Cloud</span><span class="pick o">${C.model} ▾</span></div>
<div class="u">${C.user1}</div><div class="a">${C.intro}${bullets()}</div><div class="tel m"><span>LAT 2.1s</span><span>TOK 1,284</span><span>COST $0.031</span></div>
<div class="u" style="margin-top:14px">${C.user2}</div><div class="a">${C.reply2} <span class="cur"></span></div></section>
<section class="fr mg"><div class="hd"><span class="o" style="font-size:12px;color:#FF2A6D">CH-B // Local</span><span class="pick o">Llama 3.3 70B ▾</span></div>
<div class="u">${C.user1}</div><div class="a">Q3 covers three tracks:<ul><li><b>Split view</b> ships in v0.9 on Aug 14.</li><li><b>Local Models</b> adds one-click pulls for Ollama and LM Studio.</li><li><b>Automation</b> enters beta in September; Analytics follows.</li></ul></div><div class="tel m"><span>LAT 4.8s</span><span>TOK 1,102</span><span>COST $0.000</span><span style="color:#FF2A6D">GPU 0 · 38 tok/s</span></div>
<div class="u" style="margin-top:14px">${C.user2}</div><div class="a">Automation, because it waits on the scheduler rewrite. <span class="cur" style="background:#FF2A6D;box-shadow:0 0 10px #FF2A6D"></span></div></section>
</div>
<div class="comp"><span class="p o" style="font-size:11px">Broadcast ▸ A+B</span><span class="m" style="color:#5E8A96">${C.placeholder}</span><span class="go o">Transmit</span></div>`),
});

/* ---------------------------------------------------------------- 08 */
looks.push({
  slug: 'nordic-paper', name: 'Nordic Paper',
  concept: 'Warm off-white paper, sage and clay accents, lots of air; the app gets out of the way.',
  mode: 'Light', layoutShort: 'Focus column + drawer', density: 'Low', effort: 'Low',
  layout: 'Minimal top bar with breadcrumb and command hint, a text-only conversation drawer, and a centered 680 px reading column with an underline composer.',
  type: 'Manrope 300/500/700 UI and body; Fraunces 400 for the conversation title.',
  palette: [['Linen', '#F7F5F0'], ['Charcoal', '#2B2B28'], ['Sage', '#5F7359'], ['Clay', '#B0603F'], ['Hairline', '#E6E1D8']],
  bestFor: 'Writing, thinking, and long sessions; lowest visual fatigue; easiest to ship as a CSS-variable theme.',
  tradeoffs: 'Hides navigation behind a menu; low density shows fewer conversations at once.',
  a11y: 'Light-gray meta text (#8C887F) is about 3.4:1; use it only for 14 px+ bold or non-essential text.',
  contrast: [['#2B2B28', '#F7F5F0', 'Body text'], ['#8C887F', '#F7F5F0', 'Meta text'], ['#5F7359', '#F7F5F0', 'Sage accent']],
  html: () => page('Nordic Paper', 'family=Manrope:wght@300;400;500;700&family=Fraunces:opsz,wght@9..144,400',
`body{background:#F7F5F0;color:#2B2B28;font:400 16px/1.75 Manrope,Segoe UI,sans-serif}
.top{height:76px;display:flex;align-items:center;padding:0 40px;gap:20px;border-bottom:1px solid #E6E1D8}
.top img{width:34px;height:34px}.crumb{color:#8C887F;font-size:14px}.crumb b{color:#2B2B28;font-weight:500}
.nav{margin-left:auto;display:flex;gap:26px;font-size:14px;color:#8C887F}.nav .on{color:#2B2B28;font-weight:700}
.k{border:1px solid #E6E1D8;border-radius:6px;padding:2px 8px;font-size:12px;color:#8C887F;margin-left:18px}
.drawer{position:absolute;left:40px;top:116px;width:230px}
.dl{font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#8C887F;margin-bottom:12px}
.cv{padding:7px 0;font-size:14.5px;color:#6E6A62}.cv.on{color:#2B2B28;font-weight:700}.cv.on:before{content:'';display:inline-block;width:6px;height:6px;border-radius:50%;background:#B0603F;margin:0 10px 2px -16px}
.cv span{display:block;font-size:12px;color:#A9A49A;font-weight:400}
.col{width:680px;margin:0 auto;padding-top:40px}
h1{font-family:Fraunces,Georgia,serif;font-weight:400;font-size:38px;letter-spacing:-.01em}
.sub{display:flex;gap:14px;align-items:center;color:#8C887F;font-size:14px;margin:6px 0 34px}
.pick{color:#2B2B28;font-weight:500;border-bottom:1px solid #2B2B28}
.u{color:#5F7359;font-weight:500;margin:22px 0 8px}.u:before{content:'You — ';color:#A9A49A;font-weight:400}
.a li{margin:6px 0;padding-left:22px;position:relative}.a li:before{content:'';position:absolute;left:2px;top:13px;width:10px;height:1px;background:#B0603F}
.a b{font-weight:700}.meta{color:#A9A49A;font-size:12.5px;margin-top:6px}
.comp{position:absolute;bottom:52px;left:50%;transform:translateX(-50%);width:680px;display:flex;justify-content:space-between;border-bottom:1.5px solid #2B2B28;padding:10px 0;color:#8C887F}
.comp b{color:#B0603F;font-weight:700}
.foot{position:absolute;bottom:20px;left:50%;transform:translateX(-50%);font-size:12px;color:#A9A49A}`,
`<header class="top"><img src="${LOGO}"><span class="crumb">Omnex / <b>AI Chat</b></span>
<nav class="nav">${C.nav.slice(0, 7).map((n, i) => `<span class="${i === 1 ? 'on' : ''}">${n}</span>`).join('')}<span>More ⌄</span><span class="k">Ctrl K</span></nav></header>
<aside class="drawer"><div class="dl">Conversations</div>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}">${c.t}<span>${c.time}</span></div>`).join('')}<div class="cv" style="color:#5F7359;margin-top:14px">+ New conversation</div></aside>
<main class="col"><h1>Q3 release plan</h1><div class="sub"><span class="pick">${C.model} ⌄</span><span>${C.provider}</span><span>·</span><span>Today, 10:41</span></div>
<div class="u">${C.user1}</div><div class="a">${C.intro}${bullets()}<div class="meta">${C.meta}</div></div>
<div class="u">${C.user2}</div><div class="a">${C.reply2} <span style="color:#B0603F">▏</span></div></main>
<div class="comp"><span>${C.placeholder}</span><b>Send ↵</b></div><div class="foot">Responses may be inaccurate. Local models never leave this machine.</div>`),
});

/* ---------------------------------------------------------------- 09 */
looks.push({
  slug: 'material-you', name: 'Material Tonal',
  concept: 'Material 3 style: tonal color surfaces, pill indicators, big rounded cards, chips, and a FAB.',
  mode: 'Light', layoutShort: 'Nav rail + list-detail', density: 'Medium', effort: 'Low',
  layout: 'Navigation rail with FAB and pill indicators, a list pane with a search bar and colored avatars, and a detail pane with an app bar, chips, and tonal message cards.',
  type: 'Roboto 400/500; Material type scale (Title Large 22, Body Large 16, Label 14).',
  palette: [['Surface', '#FEF7FF'], ['Primary', '#6750A4'], ['Primary Container', '#EADDFF'], ['Tertiary Container', '#FFD8E4'], ['On Surface', '#1D1B20']],
  bestFor: 'A familiar, accessible default; maps cleanly to CSS variables and dynamic accent colors.',
  tradeoffs: 'Looks like many other apps; Android visual language can feel off on Windows.',
  a11y: 'Tonal pairs are designed for 4.5:1+ (on-container colors). Keep icon-only rail items labeled.',
  contrast: [['#1D1B20', '#FEF7FF', 'Body text'], ['#21005D', '#EADDFF', 'On primary container'], ['#FFFFFF', '#6750A4', 'On primary']],
  html: () => page('Material Tonal', 'family=Roboto:wght@400;500;700',
`body{background:#FEF7FF;color:#1D1B20;font:16px/1.5 Roboto,Segoe UI,sans-serif;display:grid;grid-template-columns:96px 380px 1fr}
.rail{display:flex;flex-direction:column;align-items:center;padding:16px 0;gap:6px;background:#F7F2FA}
.fab{width:56px;height:56px;border-radius:16px;background:#FFD8E4;color:#31111D;display:grid;place-items:center;font-size:24px;margin:10px 0 14px;box-shadow:0 2px 6px rgba(0,0,0,.18)}
.ri{display:flex;flex-direction:column;align-items:center;font-size:11.5px;font-weight:500;color:#49454F;gap:3px;margin-bottom:6px}
.ri i{width:56px;height:30px;border-radius:15px;display:grid;place-items:center;font-style:normal;font-size:16px}.ri.on i{background:#E8DEF8;color:#1D192B}
.list{padding:18px 14px;background:#FEF7FF}
.search{height:56px;border-radius:28px;background:#ECE6F0;display:flex;align-items:center;gap:14px;padding:0 20px;color:#49454F;margin-bottom:16px}
.chips{display:flex;gap:8px;margin-bottom:14px}.chip{border:1px solid #79747E;border-radius:8px;padding:5px 14px;font-size:14px;font-weight:500;color:#49454F}.chip.on{background:#E8DEF8;border-color:#E8DEF8;color:#1D192B}
.cv{display:flex;gap:14px;padding:14px;border-radius:16px;margin-bottom:4px;align-items:center}.cv.on{background:#EADDFF}
.av{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;font-weight:500;flex:none}
.cv b{display:block;font-weight:500}.cv span{font-size:14px;color:#49454F}
.det{background:#fff;margin:12px 12px 12px 0;border-radius:28px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.bar{display:flex;align-items:center;gap:14px;padding:18px 24px}
.bar h2{font-size:22px;font-weight:400}
.mchip{margin-left:auto;display:flex;align-items:center;gap:8px;background:#EADDFF;color:#21005D;border-radius:999px;padding:8px 16px;font-weight:500;font-size:14px}
.msgs{flex:1;padding:6px 32px;display:flex;flex-direction:column;gap:14px}
.u{align-self:flex-end;background:#6750A4;color:#fff;padding:12px 18px;border-radius:20px 20px 4px 20px}
.a{background:#F3EDF7;padding:16px 20px;border-radius:4px 20px 20px 20px;max-width:780px}
.a li{margin:6px 0;display:flex;gap:10px}.a li:before{content:'';width:8px;height:8px;border-radius:50%;background:#7D5260;flex:none;margin-top:8px}
.acts{display:flex;gap:8px;margin-top:10px}.acts span{border:1px solid #CAC4D0;border-radius:8px;padding:3px 12px;font-size:13px;color:#49454F}
.comp{margin:12px 24px 22px;display:flex;align-items:center;gap:12px}
.in{flex:1;height:56px;border-radius:28px;background:#ECE6F0;display:flex;align-items:center;padding:0 22px;color:#49454F}
.send{width:56px;height:56px;border-radius:16px;background:#6750A4;color:#fff;display:grid;place-items:center;font-size:20px}`,
`<nav class="rail">${hex('#6750A4', 36, 12)}<div class="fab">✎</div>${C.nav.map((n, i) => `<div class="ri${i === 1 ? ' on' : ''}"><i>${C.icons[i]}</i>${n.replace("What's New", 'New').replace('Local Models', 'Local').replace('Connections', 'Connect')}</div>`).join('')}</nav>
<section class="list"><div class="search">≡ <span>Search chats</span><span style="margin-left:auto">⌕</span></div>
<div class="chips"><span class="chip on">✓ All</span><span class="chip">Cloud</span><span class="chip">Local</span><span class="chip">Split</span></div>
${C.convos.map((c, i) => { const col = [['#EADDFF', '#21005D'], ['#FFD8E4', '#31111D'], ['#C4EED0', '#00210B'], ['#FFDDB3', '#291800'], ['#D3E3FD', '#041E49'], ['#E8DEF8', '#1D192B']][i]; return `<div class="cv${c.active ? ' on' : ''}"><div class="av" style="background:${col[0]};color:${col[1]}">${c.t[0]}</div><div><b>${c.t}</b><span>${c.s}</span></div><span style="margin-left:auto;font-size:12px">${c.time}</span></div>`; }).join('')}</section>
<main class="det"><div class="bar"><span style="font-size:20px">←</span><h2>Q3 release plan</h2><span class="mchip">${hex('#21005D', 14, 14)}${C.model} ▾</span><span style="font-size:20px;color:#49454F">⇆ ⋮</span></div>
<div class="msgs"><div class="u">${C.user1}</div><div class="a">${C.intro}${bullets()}<div class="acts"><span>⧉ Copy</span><span>↻ Retry</span><span>⇆ Compare</span><span style="border:0">${C.meta}</span></div></div>
<div class="u">${C.user2}</div><div class="a">${C.reply2} <span style="color:#6750A4">●</span></div></div>
<div class="comp"><div class="in">＋ &nbsp;&nbsp;${C.placeholder}</div><div class="send">➤</div></div></main>`),
});

/* ---------------------------------------------------------------- 10 */
looks.push({
  slug: 'bento-dashboard', name: 'Bento Board',
  concept: 'The chat is one tile in a bento grid of live widgets: models, usage, local runtimes, and automations.',
  mode: 'Dark', layoutShort: 'Tiles', density: 'High', effort: 'Med',
  layout: 'Thin top bar with nav pills; a 4-column bento grid where the chat tile spans two columns and the full height beside conversation, model, usage, and runtime tiles.',
  type: 'Space Grotesk 400/500/700; big numerals at 40 px for stats.',
  palette: [['Carbon', '#0E0E10'], ['Tile', '#18181B'], ['Lime', '#C6F432'], ['Signal Orange', '#FF7A1A'], ['Cobalt', '#5B8CFF']],
  bestFor: 'Users who juggle many providers and want status at a glance; a strong Overview screen candidate.',
  tradeoffs: 'Chat gets less width; tiles need responsive rules for small windows.',
  a11y: 'Lime on carbon is very high contrast; avoid lime-on-white in light mode. Charts need text values.',
  contrast: [['#F4F4F5', '#18181B', 'Body text'], ['#A1A1AA', '#18181B', 'Muted'], ['#0E0E10', '#C6F432', 'Text on lime']],
  html: () => page('Bento Board', 'family=Space+Grotesk:wght@400;500;700',
`body{background:#0E0E10;color:#F4F4F5;font:15px/1.5 'Space Grotesk',Segoe UI,sans-serif;padding:16px 20px}
.top{display:flex;align-items:center;gap:8px;height:48px;margin-bottom:14px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:18px;margin-right:18px}
.np{padding:7px 14px;border-radius:999px;color:#A1A1AA;font-size:13.5px}.np.on{background:#F4F4F5;color:#0E0E10;font-weight:500}
.grid{display:grid;grid-template-columns:1fr 1fr 1.05fr 1.05fr;grid-template-rows:240px 210px 1fr;gap:14px;height:806px}
.t{background:#18181B;border-radius:24px;padding:20px;border:1px solid #232327;overflow:hidden;position:relative}
.lbl{font-size:12px;color:#A1A1AA;text-transform:uppercase;letter-spacing:.08em;display:flex;justify-content:space-between;margin-bottom:10px}
.chat{grid-column:3/span 2;grid-row:1/span 3;display:flex;flex-direction:column}
.convos{grid-row:2/span 2}
.cv{padding:10px 12px;border-radius:14px;margin-bottom:4px}.cv.on{background:#C6F432;color:#0E0E10}.cv b{display:block;font-weight:500}.cv span{font-size:12.5px;color:#A1A1AA}.cv.on span{color:#3B4A08}
.big{font-size:40px;font-weight:700;line-height:1.1;letter-spacing:-.02em}
.mdl{background:#C6F432;color:#0E0E10;border:0}.mdl .lbl{color:#3B4A08}
.sel{display:flex;justify-content:space-between;align-items:center;background:#0E0E10;color:#F4F4F5;border-radius:14px;padding:10px 14px;margin-top:16px;font-weight:500}
.bars{display:flex;align-items:flex-end;gap:8px;height:110px;margin-top:12px}.bars i{flex:1;border-radius:6px 6px 2px 2px;background:#2A2A30}.bars i.h{background:#FF7A1A}
.rt{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #26262B}.ok{color:#C6F432}
.ch{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
.pick{background:#26262B;border-radius:999px;padding:7px 14px;font-size:13.5px;display:flex;gap:8px;align-items:center}.pick i{width:8px;height:8px;border-radius:50%;background:#C6F432}
.msgs{flex:1;display:flex;flex-direction:column;gap:14px}
.u{align-self:flex-end;background:#5B8CFF;color:#fff;padding:10px 16px;border-radius:18px 18px 4px 18px;font-weight:500}
.a{background:#202024;padding:14px 18px;border-radius:4px 18px 18px 18px}.a li{margin:5px 0;padding-left:18px;position:relative}.a li:before{content:'';position:absolute;left:0;top:9px;width:8px;height:8px;border-radius:2px;background:#C6F432}
.meta{font-size:12px;color:#A1A1AA;margin-top:6px}
.comp{display:flex;align-items:center;gap:10px;background:#0E0E10;border:1px solid #2A2A30;border-radius:18px;padding:12px 12px 12px 18px;margin-top:14px;color:#A1A1AA}
.comp b{margin-left:auto;background:#C6F432;color:#0E0E10;border-radius:12px;padding:8px 14px}`,
`<header class="top"><div class="brand">${hex('#C6F432', 28, 12)}Omnex</div>${C.nav.map((n, i) => `<span class="np${i === 1 ? ' on' : ''}">${n}</span>`).join('')}</header>
<div class="grid">
<div class="t mdl"><div class="lbl"><span>Active model</span><span>Cloud</span></div><div class="big">Opus 5.5</div><div style="font-weight:500">Anthropic · 1M context</div><div class="sel">${C.model}<span>▾</span></div></div>
<div class="t"><div class="lbl"><span>Tokens · 7 days</span><span style="color:#FF7A1A">+12%</span></div><div class="big">48.2k</div><div class="bars">${[40, 62, 35, 80, 55, 70, 95].map((h, i) => `<i class="${i === 6 ? 'h' : ''}" style="height:${h}%"></i>`).join('')}</div></div>
<div class="t convos"><div class="lbl"><span>Conversations</span><span>+ New</span></div>${C.convos.map(c => `<div class="cv${c.active ? ' on' : ''}"><b>${c.t}</b><span>${c.s} · ${c.time}</span></div>`).join('')}</div>
<div class="t"><div class="lbl"><span>Local runtimes</span><span class="ok">● 2 up</span></div><div class="rt"><span>Ollama</span><span class="ok">3 models</span></div><div class="rt"><span>LM Studio</span><span class="ok">1 loaded</span></div><div class="rt" style="border:0"><span>VRAM</span><span>14.2 / 24 GB</span></div></div>
<div class="t"><div class="lbl"><span>Automation</span><span>Tonight</span></div><div class="big" style="color:#5B8CFF">2</div><div style="color:#A1A1AA">jobs scheduled: weekly digest, repo summary</div></div>
<div class="t chat"><div class="ch"><div style="font-weight:700;font-size:18px">Q3 release plan</div><div class="pick"><i></i>${C.model} ▾</div></div>
<div class="msgs"><div class="u">${C.user1}</div><div class="a">${C.intro}${bullets()}<div class="meta">${C.meta}</div></div><div class="u">${C.user2}</div><div class="a">${C.reply2} <span style="color:#C6F432">█</span></div></div>
<div class="comp">${C.placeholder}<b>Send ↑</b></div></div>
</div>`),
});

module.exports = looks;
