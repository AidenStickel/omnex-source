// Omnex side panel: Chat, Tasks, Shortcuts, Schedule, Settings.
// Talks only to the extension's service worker (port "panel"), which talks to Omnex.

import { toWav16k, base64 } from './lib/wav.js';

const VERSION = chrome.runtime.getManifest().version;

// ------------------------------------------------------------ DOM helpers

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}

const ICONS = {
  chat: 'M4 5h16v11H9l-5 4z',
  tasks: 'M10 6h10M10 12h10M10 18h10M4 6l1.2 1.2L7.5 5M4 12l1.2 1.2L7.5 11M4 18l1.2 1.2L7.5 17',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  send: 'M5 12h14M13 6l6 6-6 6',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4',
  play: 'M8 5l11 7-11 7z',
  rec: 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10',
  stop: 'M7 7h10v10H7z',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  tabs: 'M3 6h18v14H3zM3 10h18M8 6v4',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  plus: 'M12 5v14M5 12h14',
  sum: 'M5 6h14M5 10h14M5 14h9M5 18h6',
  translate: 'M4 5h9M8.5 3v2M6 5c0 4 3 7 6 8M11 5c-1 4-4 7-7 8M13 21l4-9 4 9M14.5 18h5',
  save: 'M6 3h12v18l-6-4-6 4z',
  form: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  chev: 'M6 9l6 6 6-6',
  speaker: 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'i');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.appendChild(p);
  return svg;
}

let toastTimer;
function toast(msg, ms = 2600) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', text: msg });
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), ms);
}

function ago(t) {
  if (!t) return 'never';
  const ms = typeof t === 'number' ? (t < 1e12 ? t * 1000 : t) : Date.parse(t);
  if (!Number.isFinite(ms)) return '';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 0) {
    const f = -s;
    if (f < 3600) return `in ${Math.max(1, Math.round(f / 60))} min`;
    if (f < 86400) return `in ${Math.round(f / 3600)} h`;
    return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const host = (u) => { try { return new URL(u).host; } catch { return u || ''; } };

/** Rebuilds a container but keeps typed values, focus and scroll of [data-keep] / [data-scroll] elements. */
function rerender(container, build) {
  const keep = {};
  let focusKey = null;
  let selS;
  let selE;
  container.querySelectorAll('[data-keep]').forEach((e) => {
    keep[e.dataset.keep] = e.type === 'checkbox' ? e.checked : e.value;
    if (e === document.activeElement) { focusKey = e.dataset.keep; selS = e.selectionStart; selE = e.selectionEnd; }
  });
  const scrolls = [...container.querySelectorAll('[data-scroll]')].map((e) => [e.dataset.scroll, e.scrollTop]);
  if (container.dataset.scroll) scrolls.push(['__self', container.scrollTop]);
  container.replaceChildren(...[build()].flat(Infinity).filter(Boolean));
  container.querySelectorAll('[data-keep]').forEach((e) => {
    const k = e.dataset.keep;
    if (k in keep) { if (e.type === 'checkbox') e.checked = keep[k]; else e.value = keep[k]; }
    if (k === focusKey) { e.focus(); try { e.setSelectionRange(selS, selE); } catch { /* not a text input */ } }
  });
  for (const [k, top] of scrolls) {
    const e = k === '__self' ? container : container.querySelector(`[data-scroll="${k}"]`);
    if (e) e.scrollTop = top;
  }
}

// ------------------------------------------------------------ minimal, safe markdown

function link(href, label) {
  return h('a', { href, target: '_blank', rel: 'noopener noreferrer', text: label });
}

function inline(s) {
  const out = [];
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(document.createTextNode(s.slice(last, m.index)));
    if (m[1]) out.push(h('code', { text: m[1].slice(1, -1) }));
    else if (m[2]) out.push(h('strong', { text: m[2].slice(2, -2) }));
    else if (m[3]) out.push(link(m[4], m[3].slice(1, m[3].indexOf(']('))));
    else if (m[5]) out.push(link(m[5], m[5]));
    last = re.lastIndex;
  }
  if (last < s.length) out.push(document.createTextNode(s.slice(last)));
  return out;
}

function md(text) {
  const root = h('div', { class: 'md' });
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const isUl = (l) => /^\s*[-*•]\s+/.test(l);
  const isOl = (l) => /^\s*\d+[.)]\s+/.test(l);
  const isH = (l) => /^#{1,6}\s/.test(l);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      root.append(h('pre', {}, h('code', { text: buf.join('\n') })));
    } else if (isUl(line) || isOl(line)) {
      const ol = isOl(line);
      const list = h(ol ? 'ol' : 'ul');
      while (i < lines.length && (ol ? isOl(lines[i]) : isUl(lines[i]))) list.append(h('li', {}, inline(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''))));
      root.append(list);
    } else if (isH(line)) {
      root.append(h('div', { class: 'h' }, inline(line.replace(/^#+\s*/, ''))));
      i++;
    } else if (!line.trim()) {
      i++;
    } else {
      const p = h('p');
      let first = true;
      while (i < lines.length && lines[i].trim() && !/^```/.test(lines[i]) && !isUl(lines[i]) && !isOl(lines[i]) && !isH(lines[i])) {
        if (!first) p.append(h('br'));
        p.append(...inline(lines[i++]));
        first = false;
      }
      root.append(p);
    }
  }
  return root;
}

const plain = (t) => String(t || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

// ------------------------------------------------------------ link to the service worker

let port = null;
const pending = new Map();
let seq = 0;

function connectPort() {
  port = chrome.runtime.connect({ name: 'panel' });
  port.onMessage.addListener(onMessage);
  port.onDisconnect.addListener(() => {
    for (const [, p] of pending) p.reject(new Error('The extension restarted. Try again.'));
    pending.clear();
    setTimeout(() => { connectPort(); loadAll(); }, 400);
  });
}

function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    try { port.postMessage({ kind: 'call', id, method, params }); } catch (e) { pending.delete(id); reject(e); }
  });
}

// ------------------------------------------------------------ state

const S = {
  view: 'chat',
  status: { state: 'off', mode: 'native', omnex: '', lastError: '' },
  local: { toolbar: true, slash: true, draftReply: true, translateTo: 'English', mode: 'native' },
  settings: { signinMethod: 'self', passwordManager: '', voice: 'off', browsingMemory: false, blocked: [], allowedSites: [] },
  hasToken: false,
  chat: [],
  tasks: new Map(),
  scope: { kind: 'page', tabIds: [] },
  activeTab: null,
  mini: null,
  tabsList: [],
  shortcuts: [],
  rec: null,
  editor: null,
  schedules: [],
  watches: [],
  schedForm: false,
  watchForm: false,
  sync: null,
  learned: [],
  spoken: new Set(),
  asked: new Set(),
};

const connected = () => S.status.state === 'connected';

// ------------------------------------------------------------ layout

const VIEWS = [
  { id: 'chat', label: 'Chat', icon: 'chat' },
  { id: 'tasks', label: 'Tasks', icon: 'tasks' },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'bolt' },
  { id: 'schedule', label: 'Schedule', icon: 'clock' },
  { id: 'settings', label: 'Settings', icon: 'sliders' },
];

const nav = document.getElementById('nav');
const main = document.getElementById('main');
const statBtn = document.getElementById('stat');
const views = {};

function buildNav() {
  nav.replaceChildren(...VIEWS.map((v) => {
    const waiting = v.id === 'tasks' ? [...S.tasks.values()].filter((t) => t.status === 'waiting').length : 0;
    return h('button', { class: S.view === v.id ? 'on' : '', onclick: () => show(v.id), title: v.label },
      icon(v.icon), v.label, waiting ? h('span', { class: 'badge', text: String(waiting) }) : null);
  }));
}

function show(id) {
  S.view = id;
  for (const [k, el] of Object.entries(views)) el.classList.toggle('hidden', k !== id);
  buildNav();
  if (id === 'tasks') renderTasks();
  if (id === 'shortcuts') { renderShortcuts(); if (connected()) loadShortcuts(); }
  if (id === 'schedule') { renderSchedule(); if (connected()) loadSchedule(); }
  if (id === 'settings') { renderSettings(); if (connected()) loadLearned(); }
  if (id === 'chat') setTimeout(() => ta.focus(), 0);
}

function renderStatus() {
  const st = S.status;
  let cls = '';
  let text = 'Not connected';
  if (st.state === 'connected') { cls = 'ok'; text = st.omnex ? `Omnex ${st.omnex}` : 'Connected'; }
  else if (st.state === 'connecting') { cls = 'run'; text = 'Connecting'; }
  else if (st.state === 'pair') { cls = 'need'; text = 'Pair with Omnex'; }
  statBtn.replaceChildren(h('span', { class: `dot ${cls}` }), h('span', { text }));
  statBtn.title = st.lastError || text;
  renderBanner();
}

statBtn.addEventListener('click', () => show('settings'));

// ------------------------------------------------------------ chat view

const chatView = h('div', { class: 'view' });
const bannerSlot = h('div');
const msgs = h('div', { class: 'msgs' });
const miniSlot = h('div');
const ta = h('textarea', { placeholder: 'Ask about this page, or tell Omnex what to do', rows: '2' });
const scopeBtn = h('button', { class: 'scope', title: 'What Omnex looks at' });
const micBtn = h('button', { class: 'mic hidden', title: 'Hold to talk' }, icon('mic'));
const taskBtn = h('button', { class: 'btn ghost sm', title: 'Let Omnex do it in the browser, step by step' }, icon('play'), 'Run as task');
const sendBtn = h('button', { class: 'send', title: 'Send' }, icon('send'));

const TOOLS = [
  { id: 'summarize', label: 'Summarize', icon: 'sum' },
  { id: 'tabs', label: 'Ask across tabs', icon: 'tabs' },
  { id: 'extract', label: 'Extract', icon: 'file' },
  { id: 'translate', label: 'Translate', icon: 'translate' },
  { id: 'history', label: 'Find in history', icon: 'clock' },
  { id: 'save', label: 'Save page', icon: 'save' },
  { id: 'fill', label: 'Fill form', icon: 'form' },
];
const toolsRow = h('div', { class: 'tools' }, TOOLS.map((t) => h('button', { class: 'chip', dataset: { tool: t.id }, onclick: () => runTool(t.id) }, icon(t.icon), t.label)));

chatView.append(bannerSlot, msgs, toolsRow, miniSlot,
  h('div', { class: 'composer' }, ta, h('div', { class: 'cbar' }, scopeBtn, h('span', { class: 'sp' }), micBtn, taskBtn, sendBtn)));

function renderBanner() {
  const st = S.status;
  if (st.state === 'connected') { bannerSlot.replaceChildren(); return; }
  const pair = st.state === 'pair';
  bannerSlot.replaceChildren(h('div', { class: 'banner' }, icon('plug'), h('div', {},
    h('b', { text: pair ? 'Pair this browser with Omnex' : 'Omnex is not connected' }),
    h('span', { text: pair ? 'Enter the 6-digit code from Omnex → Browser → Setup in Settings here.' : (st.lastError || 'Open Omnex on this PC. The extension connects on its own.') }),
    h('button', { text: pair ? 'Open Settings' : 'Connection settings', onclick: () => show('settings') }))));
}

function scopeTabIds() {
  if (S.scope.kind === 'none') return [];
  if (S.scope.kind === 'tabs') return S.scope.tabIds;
  return S.activeTab ? [S.activeTab.tabId] : [];
}

function renderScope() {
  let label;
  let ic = 'globe';
  if (S.scope.kind === 'tabs') { label = `${S.scope.tabIds.length} tabs`; ic = 'tabs'; }
  else if (S.scope.kind === 'none') { label = 'No page'; ic = 'x'; }
  else label = S.activeTab ? `This page: ${S.activeTab.title || host(S.activeTab.url)}` : 'This page';
  scopeBtn.replaceChildren(icon(ic), h('span', { text: label }));
  scopeBtn.title = S.scope.kind === 'page' ? 'Omnex reads this page. Click for no page.' : 'Click to use this page';
}

scopeBtn.addEventListener('click', () => {
  S.scope = S.scope.kind === 'page' ? { kind: 'none', tabIds: [] } : { kind: 'page', tabIds: [] };
  renderScope();
});

const TOOL_LABEL = { summarize: 'Summarize', translate: 'Translate', extract: 'Extract', history: 'History', ask: '' };

function renderMessages() {
  const nearBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 80;
  if (!S.chat.length) {
    msgs.replaceChildren(h('div', { class: 'hello' },
      h('img', { src: 'icons/icon128.png', alt: '' }),
      h('h2', { text: greeting() }),
      h('p', { text: 'Ask about this page, or give Omnex a task to do in the browser.' }),
      h('div', { class: 'sugs' },
        h('button', { class: 'sug', onclick: () => runTool('summarize') }, icon('sum'), 'Summarize this page'),
        h('button', { class: 'sug', onclick: () => runTool('tabs') }, icon('tabs'), 'Compare my open tabs'),
        h('button', { class: 'sug', onclick: () => { ta.value = 'Find the cheapest option on this page and tell me why.'; ta.focus(); } }, icon('chat'), 'Find the best deal here'),
        h('button', { class: 'sug', onclick: () => show('shortcuts') }, icon('rec'), 'Record a shortcut'))));
    return;
  }
  msgs.replaceChildren(...S.chat.map(renderEntry));
  if (nearBottom) msgs.scrollTop = msgs.scrollHeight;
}

function greeting() {
  const hr = new Date().getHours();
  if (hr < 5) return 'Working late';
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

function renderEntry(e) {
  if (e.role === 'user') {
    const label = e.text || ({ summarize: 'Summarize this page', translate: 'Translate this page', extract: 'Extract from this page' }[e.tool] || '');
    return h('div', { class: 'msg u' },
      h('div', { class: 'bub', text: label }),
      e.tabs?.length ? h('div', { class: 'ctx' }, e.tabs.map((t) => h('span', { text: t.title || host(t.url), title: t.url }))) : null);
  }
  const body = [];
  if (e.text) body.push(md(e.text));
  else if (!e.done) body.push(h('div', { class: 'typing' }, h('i'), h('i'), h('i')));
  if (e.error) body.push(h('div', { class: 'err', text: e.error }));
  if (e.file) {
    body.push(h('div', { class: 'file', title: e.file }, icon('file'), h('span', { text: e.file }),
      h('button', { class: 'ib sm', title: 'Copy the path', onclick: () => navigator.clipboard.writeText(e.file).then(() => toast('Path copied.')) }, icon('copy'))));
  }
  return h('div', { class: 'msg a' },
    h('div', { class: 'who' }, h('img', { src: 'icons/icon32.png', alt: '' }), 'Omnex', TOOL_LABEL[e.tool] ? ` · ${TOOL_LABEL[e.tool]}` : ''),
    body,
    e.done && e.text ? h('div', { class: 'mtools' },
      h('button', { class: 'ib sm', title: 'Copy', onclick: () => navigator.clipboard.writeText(e.text).then(() => toast('Copied.')) }, icon('copy')),
      h('button', { class: 'ib sm', title: 'Read aloud', onclick: () => call('ext.tts.speak', { text: plain(e.text) }) }, icon('speaker'))) : null);
}

function upsertChat(entry) {
  const i = S.chat.findIndex((x) => x.id === entry.id);
  if (i >= 0) S.chat[i] = entry; else S.chat.push(entry);
  renderMessages();
  if (entry.role === 'ai' && entry.done && entry.text && S.settings.voice === 'talk' && S.asked.has(entry.id) && !S.spoken.has(entry.id)) {
    S.spoken.add(entry.id);
    call('ext.tts.speak', { text: plain(entry.text) }).catch(() => {});
  }
}

async function ask(params) {
  try {
    const r = await call('ext.ask', params);
    if (r?.entryId) S.asked.add(r.entryId);
  } catch (e) { toast(e.message); }
}

function send() {
  const text = ta.value.trim();
  if (!text) return;
  ta.value = '';
  autoGrow();
  ask({ text, tabIds: scopeTabIds(), tool: 'ask' });
}

async function runTask() {
  const text = ta.value.trim();
  if (!text) { toast('Write what Omnex should do first.'); ta.focus(); return; }
  const tabId = S.scope.kind === 'page' && S.activeTab ? S.activeTab.tabId : undefined;
  try {
    await call('task.start', { goal: text, tabId });
    ta.value = '';
    autoGrow();
    show('tasks');
  } catch (e) { toast(e.message); }
}

function autoGrow() {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(160, Math.max(40, ta.scrollHeight))}px`;
}

ta.addEventListener('input', autoGrow);
ta.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); send(); }
});
sendBtn.addEventListener('click', send);
taskBtn.addEventListener('click', runTask);

async function runTool(id) {
  if (id === 'summarize') { S.mini = null; renderMini(); return ask({ text: '', tabIds: S.activeTab ? [S.activeTab.tabId] : [], tool: 'summarize' }); }
  if (id === 'save') {
    try { await call('ext.savePage', { target: 'notes' }); toast('Saved to Omnex Notes.'); } catch (e) { toast(e.message); }
    return;
  }
  if (id === 'fill') {
    try { const r = await call('ext.fillForm', {}); toast(r?.msg || 'Done.'); } catch (e) { toast(e.message); }
    return;
  }
  S.mini = S.mini === id ? null : id;
  if (S.mini === 'tabs') { try { S.tabsList = await call('ext.tabs'); } catch (e) { toast(e.message); } }
  renderMini();
}

function renderMini() {
  toolsRow.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.tool === S.mini));
  if (!S.mini) { miniSlot.replaceChildren(); return; }
  const close = () => { S.mini = null; renderMini(); };
  if (S.mini === 'tabs') {
    const chosen = new Set(S.scope.kind === 'tabs' ? S.scope.tabIds : S.tabsList.filter((t) => t.active).map((t) => t.tabId));
    miniSlot.replaceChildren(h('div', { class: 'mini' },
      h('div', { class: 'row' }, h('b', { text: 'Pick the tabs to ask about' }), h('span', { class: 'sp' }), h('button', { class: 'ib sm', onclick: close, title: 'Close' }, icon('x'))),
      h('div', { class: 'tl' }, S.tabsList.map((t) => h('label', {},
        h('input', { type: 'checkbox', checked: chosen.has(t.tabId), onchange: (ev) => { if (ev.target.checked) chosen.add(t.tabId); else chosen.delete(t.tabId); } }),
        h('span', { text: t.title || t.url, title: t.url })))),
      h('div', { class: 'row' }, h('span', { class: 'sp' }),
        h('button', { class: 'btn pri sm', onclick: () => {
          if (!chosen.size) { toast('Pick at least one tab.'); return; }
          S.scope = { kind: 'tabs', tabIds: [...chosen] };
          close();
          renderScope();
          ta.placeholder = 'Ask about these tabs';
          ta.focus();
        } }, 'Use these tabs'))));
  } else if (S.mini === 'extract') {
    const what = h('input', { class: 'in', placeholder: 'What to pull out, e.g. every product with its price' });
    let fmt = 'xlsx';
    const seg = h('div', { class: 'seg' });
    // 5.12 (BRW-33): no PDF; Omnex writes Excel-ready CSV, CSV or Word.
    const fmts = [['xlsx', 'Excel'], ['csv', 'CSV'], ['docx', 'Word']];
    const drawSeg = () => seg.replaceChildren(...fmts.map(([k, l]) => h('button', { class: fmt === k ? 'on' : '', onclick: () => { fmt = k; drawSeg(); } }, l)));
    drawSeg();
    miniSlot.replaceChildren(h('div', { class: 'mini' },
      h('div', { class: 'row' }, h('b', { text: 'Extract to a file' }), h('span', { class: 'sp' }), h('button', { class: 'ib sm', onclick: close, title: 'Close' }, icon('x'))),
      h('label', { class: 'lab', text: 'What to extract' }), what,
      h('label', { class: 'lab', text: 'File type' }), seg,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'sp' }),
        h('button', { class: 'btn pri sm', onclick: () => {
          const ids = scopeTabIds().length ? scopeTabIds() : (S.activeTab ? [S.activeTab.tabId] : []);
          ask({ text: what.value.trim() || 'The main data on the page as a table', tabIds: ids, tool: 'extract', format: fmt });
          close();
        } }, icon('file'), 'Extract'))));
    setTimeout(() => what.focus(), 0);
  } else if (S.mini === 'history') {
    // 5.12 (BRW-22): the AI looks through this browser's history (90 days) for what you describe.
    const what = h('input', { class: 'in', placeholder: 'e.g. the hiking boots review I read last week' });
    const go = () => {
      const q = what.value.trim();
      if (!q) { toast('Say what you are looking for.'); return; }
      ask({ text: q, tabIds: [], tool: 'history' });
      close();
    };
    what.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
    miniSlot.replaceChildren(h('div', { class: 'mini' },
      h('div', { class: 'row' }, h('b', { text: 'Find something in your history' }), h('span', { class: 'sp' }), h('button', { class: 'ib sm', onclick: close, title: 'Close' }, icon('x'))),
      h('label', { class: 'lab', text: 'What you saw' }), what,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'sp' }), h('button', { class: 'btn pri sm', onclick: go }, icon('clock'), 'Find'))));
    setTimeout(() => what.focus(), 0);
  } else if (S.mini === 'translate') {
    const lang = h('input', { class: 'in', value: S.local.translateTo || 'English', placeholder: 'Language' });
    const keepLang = () => { const l = lang.value.trim() || 'English'; if (l !== S.local.translateTo) { S.local.translateTo = l; call('ext.setLocal', { translateTo: l }).catch(() => {}); } return l; };
    miniSlot.replaceChildren(h('div', { class: 'mini' },
      h('div', { class: 'row' }, h('b', { text: 'Translate this page' }), h('span', { class: 'sp' }), h('button', { class: 'ib sm', onclick: close, title: 'Close' }, icon('x'))),
      h('label', { class: 'lab', text: 'Into' }), lang,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'sp' }),
        h('button', { class: 'btn sm', onclick: () => { const l = keepLang(); ask({ text: l, lang: l, tabIds: S.activeTab ? [S.activeTab.tabId] : [], tool: 'translate' }); close(); } }, 'Here in the panel'),
        h('button', { class: 'btn pri sm', onclick: async () => {
          const l = keepLang();
          close();
          toast(`Translating the page to ${l}...`, 60000);
          try { const r = await call('ext.translatePage', { lang: l }); toast(r?.msg || 'Done.'); } catch (e) { toast(e.message); }
        } }, 'On the page'))));
  }
}

// ---- voice: push-to-talk records, converts to 16 kHz mono WAV, sends stt.transcribe ----

let mediaRec = null;
let recStream = null;
let chunks = [];

function renderMic() {
  micBtn.classList.toggle('hidden', S.settings.voice === 'off' || !S.settings.voice);
  micBtn.title = S.settings.voice === 'talk' ? 'Hold to talk. Omnex reads the reply aloud.' : 'Hold to talk';
}

// 5.12 (BRW-46): true while the button is held; a release that comes before the microphone opens stops at once.
let micPressed = false;

async function micDown(ev) {
  ev.preventDefault();
  if (mediaRec || micPressed) return;
  micPressed = true;
  try {
    recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    micPressed = false;
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
      toast('Allow the microphone once in the tab that just opened, then try again.', 5000);
      call('ext.openMicSetup').catch(() => {});
    } else toast(`Microphone: ${e.message}`);
    return;
  }
  if (!micPressed) {
    recStream.getTracks().forEach((t) => t.stop());
    recStream = null;
    toast('Hold the mic button while you talk.');
    return;
  }
  chunks = [];
  mediaRec = new MediaRecorder(recStream);
  mediaRec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  mediaRec.start();
  micBtn.classList.add('rec');
}

async function micUp() {
  micPressed = false;
  const r = mediaRec;
  if (!r) return;
  mediaRec = null;
  micBtn.classList.remove('rec');
  const stopped = new Promise((res) => { r.onstop = res; });
  r.stop();
  await stopped;
  recStream?.getTracks().forEach((t) => t.stop());
  const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
  if (blob.size < 1500) { toast('Hold the mic button while you talk.'); return; }
  toast('Listening...', 20000);
  try {
    const wav = await toWav16k(blob);
    const res = await call('stt.transcribe', { audio: base64(wav), mime: 'audio/wav' });
    const text = String(res?.text || '').trim();
    document.querySelector('.toast')?.remove();
    if (!text) { toast('I did not catch that.'); return; }
    ta.value = text;
    send();
  } catch (e) { toast(e.message); }
}

micBtn.addEventListener('pointerdown', micDown);
micBtn.addEventListener('pointerup', micUp);
micBtn.addEventListener('pointerleave', micUp);

// ------------------------------------------------------------ tasks view

const tasksView = h('div', { class: 'view hidden' });
const tasksScroll = h('div', { class: 'scroll', dataset: { scroll: 'tasks' } });
tasksView.append(tasksScroll);
const openSteps = new Set();

const STATUS_DOT = { running: 'run', waiting: 'need', done: 'ok', failed: 'bad', stopped: '' };
const STATUS_TEXT = { running: 'Running', waiting: 'Needs you', done: 'Done', failed: 'Failed', stopped: 'Stopped' };

function lightbox(src) {
  const lb = h('div', { class: 'lightbox', onclick: () => lb.remove() }, h('img', { src, alt: 'Screenshot' }));
  document.body.appendChild(lb);
}

// 5.12 (BRW-23): a step's `shot` is a file name in Omnex; fetch each picture once with task.shot.
const shotCache = new Map();
function shotImg(t, s, cls, alt) {
  const img = h('img', { class: cls || undefined, alt: alt || '' });
  const key = `${t.id}/${s.shot}`;
  const show = (url) => { img.src = url; img.onclick = () => lightbox(url); };
  if (shotCache.has(key)) show(shotCache.get(key));
  else {
    call('task.shot', { taskId: t.id, name: s.shot }).then((r) => { if (r?.url) { shotCache.set(key, r.url); show(r.url); } }).catch(() => img.remove());
  }
  return img;
}

function aiName(t) {
  if (!t.ai) return '';
  if (typeof t.ai === 'string') return t.ai;
  return [t.ai.provider, t.ai.model].filter(Boolean).join(' · ');
}

function approvalCard(t) {
  const p = t.pending || {};
  const decide = async (allow) => {
    try { await call('task.decide', { taskId: t.id, allow }); } catch (e) { toast(e.message); }
  };
  if (p.kind === 'buy') {
    return h('div', { class: 'approve' },
      h('b', { text: 'Buy this?' }),
      h('dl', {},
        h('dt', { text: 'Item' }), h('dd', { text: p.item || 'Not shown' }),
        h('dt', { text: 'Total' }), h('dd', { text: p.total || 'Not shown' }),
        h('dt', { text: 'Card' }), h('dd', { text: p.cardLast4 ? `ending in ${p.cardLast4}` : 'Not shown' }),
        p.site || t.url ? [h('dt', { text: 'Site' }), h('dd', { text: host(p.site || t.url) })] : null),
      h('p', { text: 'Omnex clicks the final buy button only after you press Buy.' }),
      h('div', { class: 'row' }, h('button', { class: 'btn warn sm', onclick: () => decide(true) }, 'Buy'), h('button', { class: 'btn sm', onclick: () => decide(false) }, "Don't buy")));
  }
  if (p.kind === 'signin') {
    const method = p.method || S.settings.signinMethod;
    const how = method === 'chrome' ? 'Omnex put the cursor in the login field. Pick your saved login from the browser, then press Continue.'
      : method === 'manager' ? `Fill the login with your password manager${S.settings.passwordManager ? ` (${S.settings.passwordManager})` : ''}, then press Continue.`
        : 'Sign in on the page yourself, then press Continue. Omnex never sees your password.';
    return h('div', { class: 'approve' },
      h('b', { text: `Sign-in needed${p.site ? ` on ${host(p.site)}` : ''}` }),
      h('p', { text: how }),
      h('div', { class: 'row' },
        h('button', { class: 'btn pri sm', onclick: async () => { try { await call('task.continue', { taskId: t.id }); } catch (e) { toast(e.message); } } }, 'Continue'),
        t.tabId ? h('button', { class: 'btn sm', onclick: () => call('ext.focusTab', { tabId: t.tabId }) }, icon('eye'), 'Show tab') : null,
        h('button', { class: 'btn ghost sm', onclick: () => call('task.stop', { taskId: t.id }).catch((e) => toast(e.message)) }, 'Stop')));
  }
  if (p.kind === 'ask') {
    const key = `ans-${t.id}`;
    const inp = h('input', { class: 'in', placeholder: 'Your answer', dataset: { keep: key } });
    const reply = async () => { try { await call('task.continue', { taskId: t.id, answer: inp.value.trim() }); } catch (e) { toast(e.message); } };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') reply(); });
    return h('div', { class: 'approve' },
      h('b', { text: 'Omnex asks' }),
      h('p', { text: p.question || p.text || 'What should I do next?' }),
      inp,
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn pri sm', onclick: reply }, 'Reply'),
        h('button', { class: 'btn ghost sm', onclick: () => call('task.stop', { taskId: t.id }).catch((e) => toast(e.message)) }, 'Stop')));
  }
  return h('div', { class: 'approve' },
    h('b', { text: 'Allow this step?' }),
    h('p', { text: p.reason || p.text || p.action || 'This step sends, changes or deletes something.' }),
    p.thought ? h('p', { class: 'sm', text: p.thought }) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn pri sm', onclick: () => decide(true) }, icon('check'), 'Allow'), h('button', { class: 'btn sm', onclick: () => decide(false) }, 'Deny')));
}

function taskCard(t) {
  const steps = Array.isArray(t.steps) ? t.steps : [];
  const shots = steps.filter((s) => s.shot).slice(-6);
  const open = openSteps.has(t.id);
  return h('div', { class: `task ${t.status || ''}` },
    h('div', { class: 't-h' }, h('span', { class: `dot ${STATUS_DOT[t.status] || ''}` }), h('div', {},
      h('div', { class: 't-goal', text: t.goal || 'Task' }),
      h('div', { class: 't-meta' },
        h('span', { class: `pilltag ${STATUS_DOT[t.status] || ''}`, text: STATUS_TEXT[t.status] || t.status || 'Queued' }),
        aiName(t) ? h('span', { text: aiName(t) }) : null,
        t.source ? h('span', { text: `from ${t.source}` }) : null,
        steps.length ? h('span', { text: `${steps.length} step${steps.length === 1 ? '' : 's'}` }) : null,
        t.updated || t.started ? h('span', { text: ago(t.updated || t.started) }) : null))),
    t.status === 'waiting' ? approvalCard(t) : null,
    (t.result || t.error) && t.status !== 'running' ? h('div', { class: 't-res', text: t.error || t.result }) : null,
    shots.length && !open ? h('div', { class: 'thumbs' }, shots.map((s) => shotImg(t, s, '', 'Step screenshot'))) : null,
    steps.length ? h('div', { class: `steps ${open ? 'open' : ''}` },
      h('button', { onclick: () => { if (open) openSteps.delete(t.id); else openSteps.add(t.id); renderTasks(); } }, open ? 'Hide steps' : 'Show steps', icon('chev')),
      h('ol', {}, steps.map((s, i) => h('li', {},
        h('span', { class: 'n', text: String(s.n ?? i + 1) }),
        h('div', { class: 'b' }, `${s.action || s.op || 'step'}${s.text && s.action !== 'type' ? `: ${String(s.text).slice(0, 120)}` : s.action === 'type' ? ' text' : ''}`,
          s.thought ? h('small', { text: s.thought }) : null,
          s.msg ? h('small', { class: s.ok === false ? 'bad' : '', text: s.msg }) : null),
        s.shot ? shotImg(t, s) : null)))) : null,
    h('div', { class: 't-act' },
      t.tabId && t.pending?.kind !== 'signin' ? h('button', { class: 'btn ghost sm', onclick: () => call('ext.focusTab', { tabId: t.tabId }).catch((e) => toast(e.message)) }, icon('eye'), 'Show tab') : null,
      t.status === 'running' || t.status === 'waiting' ? h('button', { class: 'btn ghost sm danger', onclick: () => call('task.stop', { taskId: t.id }).catch((e) => toast(e.message)) }, icon('stop'), 'Stop') : null,
      ['done', 'failed', 'stopped'].includes(t.status) ? h('button', { class: 'btn ghost sm', onclick: () => { call('ext.forgetTask', { id: t.id }); S.tasks.delete(t.id); renderTasks(); buildNav(); } }, 'Clear') : null));
}

function renderTasks() {
  buildNav();
  if (S.view !== 'tasks') return;
  rerender(tasksScroll, () => {
    const goal = h('input', { class: 'in', placeholder: 'What should Omnex do in the browser?', dataset: { keep: 'goal' } });
    const start = async () => {
      const g = goal.value.trim();
      if (!g) return;
      try {
        // 5.12 (BRW-12): a task from here opens its own tab in the Omnex group ("Run as task" in Chat works
        // on this page when the scope says so).
        await call('task.start', { goal: g });
        goal.value = '';
      } catch (e) { toast(e.message); }
    };
    goal.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') start(); });
    const all = [...S.tasks.values()].sort((a, b) => String(b.updated || b.started || '').localeCompare(String(a.updated || a.started || '')));
    const waiting = all.filter((t) => t.status === 'waiting');
    const running = all.filter((t) => t.status === 'running' || !t.status);
    const done = all.filter((t) => ['done', 'failed', 'stopped'].includes(t.status));
    const out = [h('div', { class: 'newtask' }, goal, h('button', { class: 'btn pri', onclick: start }, icon('play'), 'Start'))];
    if (!connected()) out.push(h('div', { class: 'empty', text: 'Tasks run in Omnex. Connect to Omnex to start one.' }));
    if (waiting.length) out.push(h('div', { class: 'cap' }, 'Needs you', h('span', { class: 'cnt', text: String(waiting.length) })), waiting.map(taskCard));
    out.push(h('div', { class: 'cap' }, 'Running', h('span', { class: 'cnt', text: String(running.length) })));
    out.push(running.length ? running.map(taskCard) : h('div', { class: 'empty', text: 'Nothing running. Tasks you start in Omnex (Browser page or AI Chat), scheduled tasks and tasks from your phone show up here too.' }));
    if (done.length) out.push(h('div', { class: 'cap' }, 'Finished', h('span', { class: 'cnt', text: String(done.length) })), done.slice(0, 30).map(taskCard));
    return out;
  });
}

// ------------------------------------------------------------ shortcuts view

const scView = h('div', { class: 'view hidden' });
const scScroll = h('div', { class: 'scroll', dataset: { scroll: 'sc' } });
scView.append(scScroll);

async function loadShortcuts() {
  try {
    const l = await call('shortcut.list');
    S.shortcuts = Array.isArray(l) ? l : (l?.shortcuts || []);
  } catch { /* keep the last list */ }
  renderShortcuts();
}

const stepText = (s) => {
  if (s.op === 'type') return s.masked ? 'masked (you type it)' : `"${s.text || ''}"`;
  if (s.op === 'navigate') return s.url || '';
  if (s.op === 'select' || s.op === 'check') return s.text || '';
  return '';
};

function stepRows(steps, editable) {
  return h('ol', { class: 'stl' }, steps.map((s, i) => {
    if (!editable) return h('li', {}, h('span', { class: 'op', text: s.op }), h('span', { class: 'lb', text: [s.label, stepText(s)].filter(Boolean).join('  ') }));
    const ed = S.editor;
    const move = (d) => { const j = i + d; if (j < 0 || j >= ed.steps.length) return; [ed.steps[i], ed.steps[j]] = [ed.steps[j], ed.steps[i]]; renderShortcuts(); };
    const label = h('input', { class: 'in', value: s.label || '', placeholder: 'Label', oninput: (ev) => { s.label = ev.target.value; } });
    const hasText = s.op === 'type' || s.op === 'select' || s.op === 'navigate' || s.op === 'check';
    const txt = hasText ? h('input', {
      class: 'in',
      value: s.op === 'navigate' ? (s.url || '') : (s.text || ''),
      placeholder: s.masked ? 'Masked: you type it' : s.op === 'navigate' ? 'Address' : s.op === 'type' ? 'Text to type' : 'Option',
      disabled: s.masked ? true : undefined,
      title: s.masked ? 'Masked: you type this yourself when the shortcut runs' : undefined,
      oninput: (ev) => { if (s.op === 'navigate') s.url = ev.target.value; else s.text = ev.target.value; },
    }) : null;
    return h('li', {}, h('span', { class: 'op', text: s.op }), h('div', { class: 'ed' }, label, txt),
      h('button', { class: 'ib sm', title: 'Move up', disabled: i === 0 ? true : undefined, onclick: () => move(-1) }, icon('up')),
      h('button', { class: 'ib sm', title: 'Move down', disabled: i === steps.length - 1 ? true : undefined, onclick: () => move(1) }, icon('down')),
      h('button', { class: 'ib sm', title: 'Remove step', onclick: () => { ed.steps.splice(i, 1); renderShortcuts(); } }, icon('trash')));
  }));
}

function openEditor(sc, fromRecording) {
  S.editor = {
    id: sc?.id || null,
    name: sc?.name || '',
    trigger: sc?.trigger || '',
    steps: JSON.parse(JSON.stringify(sc?.steps || [])),
    chain: [...(sc?.chain || [])],
    url: sc?.url || '',
    fromRecording: !!fromRecording,
  };
  renderShortcuts();
}

async function saveEditor() {
  const ed = S.editor;
  if (!ed.name.trim()) { toast('Give the shortcut a name.'); return; }
  if (!ed.steps.length && !ed.chain.length) { toast('Add steps or chain other shortcuts.'); return; }
  const body = { name: ed.name.trim(), trigger: ed.trigger.trim().replace(/^\//, '') || undefined, steps: ed.steps, chain: ed.chain };
  try {
    if (ed.fromRecording && !ed.id) await call('recording.save', { ...body, url: ed.url || undefined });
    else await call('shortcut.save', { id: ed.id || undefined, ...body });
    S.editor = null;
    call('ext.rec.clearLast').catch(() => {});
    toast('Shortcut saved in Omnex.');
    loadShortcuts();
  } catch (e) { toast(e.message); }
}

function confirmBtn(label, fn) {
  const b = h('button', { class: 'ib sm', title: label }, icon('trash'));
  let armed = false;
  b.addEventListener('click', () => {
    if (!armed) { armed = true; b.replaceChildren(h('span', { class: 'sm', text: 'Sure?', style: 'color:var(--bad);padding:0 4px' })); b.style.width = 'auto'; setTimeout(() => { if (b.isConnected) { armed = false; b.replaceChildren(icon('trash')); b.style.width = ''; } }, 3000); return; }
    fn();
  });
  return b;
}

function renderShortcuts() {
  if (S.view !== 'shortcuts') return;
  rerender(scScroll, () => {
    if (S.rec) {
      return h('div', { class: 'recbox' },
        h('div', { class: 'row' }, h('span', { class: 'recdot' }), h('b', { text: 'Recording' }),
          h('button', { class: 'btn sm', onclick: async () => { const r = await call('ext.rec.stop').catch((e) => toast(e.message)); if (r) { S.rec = null; openEditor({ steps: r.steps, url: r.url }, true); } } }, icon('stop'), 'Stop')),
        h('p', { class: 'm sm', style: 'margin:6px 0 0', text: 'Do the task in the page. Clicks, typing, choices and page changes become steps. Password and card fields are masked.' }),
        S.rec.steps?.length ? stepRows(S.rec.steps, false) : h('div', { class: 'empty', text: 'Waiting for your first step...' }));
    }
    if (S.editor) {
      const ed = S.editor;
      const others = S.shortcuts.filter((s) => s.id !== ed.id);
      return [
        h('div', { class: 'cap' }, ed.id ? 'Edit shortcut' : 'New shortcut'),
        h('div', { class: 'card' },
          h('label', { class: 'lab', text: 'Name' }), h('input', { class: 'in', value: ed.name, placeholder: 'e.g. Download my monthly invoice', oninput: (ev) => { ed.name = ev.target.value; } }),
          h('label', { class: 'lab', text: 'Slash word (type /word in Omnex or any text field)' }), h('input', { class: 'in', value: ed.trigger, placeholder: 'invoice', oninput: (ev) => { ed.trigger = ev.target.value; } }),
          h('label', { class: 'lab', text: `Steps (${ed.steps.length})` }),
          ed.steps.length ? stepRows(ed.steps, true) : h('div', { class: 'empty', text: 'No steps. A shortcut can also just chain other shortcuts.' }),
          h('label', { class: 'lab', text: 'Then run these shortcuts' }),
          others.length ? h('div', { class: 'chain' }, others.map((o) => h('label', {},
            h('input', { type: 'checkbox', checked: ed.chain.includes(o.id), onchange: (ev) => { if (ev.target.checked) ed.chain.push(o.id); else ed.chain = ed.chain.filter((x) => x !== o.id); } }),
            o.name || 'Shortcut'))) : h('div', { class: 'empty', text: 'No other shortcuts yet.' }),
          h('div', { class: 'row', style: 'margin-top:12px' }, h('span', { class: 'sp' }),
            h('button', { class: 'btn ghost sm', onclick: () => { S.editor = null; call('ext.rec.clearLast').catch(() => {}); renderShortcuts(); } }, 'Cancel'),
            h('button', { class: 'btn pri sm', onclick: saveEditor }, icon('check'), 'Save'))),
      ];
    }
    const out = [
      h('div', { class: 'card' },
        h('h3', { text: 'Record a shortcut' }),
        h('p', { text: 'Do a task once in this tab. Omnex saves the steps so it can repeat them, on its own or on a schedule.' }),
        h('div', { class: 'row' },
          h('button', { class: 'btn pri sm', onclick: async () => { try { await call('ext.rec.start', {}); } catch (e) { toast(e.message); } } }, icon('rec'), 'Record'),
          h('button', { class: 'btn sm', onclick: () => openEditor(null, false) }, icon('plus'), 'Chain shortcuts'))),
      h('div', { class: 'cap' }, 'Your shortcuts', h('span', { class: 'cnt', text: String(S.shortcuts.length) })),
    ];
    if (!connected()) out.push(h('div', { class: 'empty', text: 'Shortcuts live in Omnex. Connect to see them.' }));
    else if (!S.shortcuts.length) out.push(h('div', { class: 'empty', text: 'None yet. Record one above.' }));
    for (const s of S.shortcuts) {
      const chainNames = (s.chain || []).map((id) => S.shortcuts.find((x) => x.id === id)?.name).filter(Boolean);
      out.push(h('div', { class: 'sc' },
        h('div', { class: 'sc-h' }, h('b', { text: s.name || 'Shortcut' }),
          h('button', { class: 'btn sm', onclick: async () => { try { await call('shortcut.run', { id: s.id }); show('tasks'); } catch (e) { toast(e.message); } } }, icon('play'), 'Run'),
          h('button', { class: 'ib sm', title: 'Edit', onclick: () => openEditor(s, false) }, icon('edit')),
          confirmBtn('Delete', async () => { try { await call('shortcut.delete', { id: s.id }); loadShortcuts(); } catch (e) { toast(e.message); } })),
        h('div', { class: 'sc-m' },
          s.trigger ? h('code', { text: `/${String(s.trigger).replace(/^\//, '')}` }) : null,
          h('span', { text: `${(s.steps || []).length} steps` }),
          chainNames.length ? h('span', { text: `then ${chainNames.join(', ')}` }) : null)));
    }
    return out;
  });
}

// ------------------------------------------------------------ schedule view

const schView = h('div', { class: 'view hidden' });
const schScroll = h('div', { class: 'scroll', dataset: { scroll: 'sch' } });
schView.append(schScroll);

async function loadSchedule() {
  const [a, b] = await Promise.allSettled([call('schedule.list'), call('watch.list')]);
  if (a.status === 'fulfilled') S.schedules = Array.isArray(a.value) ? a.value : (a.value?.schedules || []);
  if (b.status === 'fulfilled') S.watches = Array.isArray(b.value) ? b.value : (b.value?.watches || []);
  renderSchedule();
}

const REPEATS = [['once', 'Once'], ['hourly', 'Every hour'], ['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekly', 'Every week']];
const EVERY = [[15, 'Every 15 minutes'], [60, 'Every hour'], [360, 'Every 6 hours'], [1440, 'Every day']];

function repeatText(s) {
  const r = REPEATS.find(([k]) => k === s.repeat)?.[1] || s.repeat || '';
  if (s.repeat === 'once' && s.at) return `Once, ${new Date(s.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
  return s.time && s.repeat !== 'hourly' ? `${r} at ${s.time}` : r;
}

function scheduleForm() {
  const goal = h('textarea', { class: 'ta', placeholder: 'What should Omnex do? e.g. Check my bank for new statements and save them', dataset: { keep: 'sch-goal' } });
  const url = h('input', { class: 'in', placeholder: 'https://... (optional)', dataset: { keep: 'sch-url' } });
  const repeat = h('select', { class: 'in', dataset: { keep: 'sch-repeat' } }, REPEATS.map(([k, l]) => h('option', { value: k, text: l, selected: k === 'daily' ? true : undefined })));
  const time = h('input', { class: 'in', type: 'time', value: '09:00', dataset: { keep: 'sch-time' } });
  const at = h('input', { class: 'in', type: 'datetime-local', dataset: { keep: 'sch-at' } });
  const sync = () => { time.classList.toggle('hidden', repeat.value === 'once' || repeat.value === 'hourly'); at.classList.toggle('hidden', repeat.value !== 'once'); };
  repeat.addEventListener('change', sync);
  setTimeout(sync, 0);
  const save = async () => {
    if (!goal.value.trim()) { toast('Write what Omnex should do.'); return; }
    const body = { goal: goal.value.trim(), url: url.value.trim() || undefined, repeat: repeat.value, kind: 'chrome', enabled: true };
    if (repeat.value === 'once') { if (!at.value) { toast('Pick a date and time.'); return; } body.at = new Date(at.value).toISOString(); } else if (repeat.value !== 'hourly') body.time = time.value || '09:00';
    try { await call('schedule.save', body); S.schedForm = false; toast('Scheduled in Omnex.'); loadSchedule(); } catch (e) { toast(e.message); }
  };
  return h('div', { class: 'card' },
    h('label', { class: 'lab', text: 'Task' }), goal,
    h('label', { class: 'lab', text: 'Start page' }), h('div', { class: 'row' }, url, h('button', { class: 'btn sm', onclick: () => { url.value = S.activeTab?.url || ''; } }, 'This page')),
    h('label', { class: 'lab', text: 'When' }), h('div', { class: 'grid2' }, repeat, h('div', {}, time, at)),
    h('div', { class: 'row', style: 'margin-top:12px' }, h('span', { class: 'sp' }),
      h('button', { class: 'btn ghost sm', onclick: () => { S.schedForm = false; renderSchedule(); } }, 'Cancel'),
      h('button', { class: 'btn pri sm', onclick: save }, icon('check'), 'Save')));
}

function watchForm() {
  const name = h('input', { class: 'in', placeholder: 'e.g. Price of the blue jacket', dataset: { keep: 'w-name' } });
  const url = h('input', { class: 'in', placeholder: 'https://...', value: S.activeTab?.url || '', dataset: { keep: 'w-url' } });
  const sel = h('input', { class: 'in', placeholder: 'Whole page', dataset: { keep: 'w-sel' } });
  const every = h('select', { class: 'in', dataset: { keep: 'w-every' } }, EVERY.map(([k, l]) => h('option', { value: String(k), text: l, selected: k === 60 ? true : undefined })));
  const save = async () => {
    if (!/^https?:\/\//.test(url.value.trim())) { toast('Enter the page address.'); return; }
    try {
      await call('watch.save', { url: url.value.trim(), selector: sel.value.trim() || undefined, everyMinutes: Number(every.value), name: name.value.trim() || undefined });
      S.watchForm = false;
      toast('Omnex will tell you when it changes.');
      loadSchedule();
    } catch (e) { toast(e.message); }
  };
  return h('div', { class: 'card' },
    h('label', { class: 'lab', text: 'Name' }), name,
    h('label', { class: 'lab', text: 'Page' }), h('div', { class: 'row' }, url, h('button', { class: 'btn sm', onclick: () => { url.value = S.activeTab?.url || ''; } }, 'This page')),
    h('label', { class: 'lab', text: 'Part of the page' }), h('div', { class: 'row' }, sel,
      h('button', { class: 'btn sm', title: 'Click the part of the page to watch', onclick: async () => {
        try { const r = await call('ext.pick', {}); if (r?.url) url.value = r.url; if (r?.selector) { sel.value = r.selector; if (!name.value && r.text) name.value = r.text.slice(0, 60); } } catch (e) { toast(e.message); }
      } }, icon('target'), 'Pick')),
    h('label', { class: 'lab', text: 'Check' }), every,
    h('div', { class: 'row', style: 'margin-top:12px' }, h('span', { class: 'sp' }),
      h('button', { class: 'btn ghost sm', onclick: () => { S.watchForm = false; renderSchedule(); } }, 'Cancel'),
      h('button', { class: 'btn pri sm', onclick: save }, icon('check'), 'Watch')));
}

function renderSchedule() {
  if (S.view !== 'schedule') return;
  rerender(schScroll, () => {
    const out = [];
    out.push(h('div', { class: 'cap' }, 'Scheduled tasks', h('span', { class: 'sp' }),
      !S.schedForm ? h('button', { class: 'btn ghost sm', onclick: () => { S.schedForm = true; renderSchedule(); } }, icon('plus'), 'New') : null));
    if (S.schedForm) out.push(scheduleForm());
    if (!connected()) out.push(h('div', { class: 'empty', text: 'Schedules live in Omnex. Connect to see them.' }));
    else if (!S.schedules.length && !S.schedForm) out.push(h('div', { class: 'empty', text: 'No scheduled tasks. Omnex opens the browser when one is due.' }));
    for (const s of S.schedules) {
      out.push(h('div', { class: 'li' }, icon('clock'), h('div', {},
        h('b', { text: s.goal || s.name || 'Task', title: s.goal || '' }),
        h('small', { text: [repeatText(s), s.nextRun ? `next ${ago(s.nextRun)}` : null, s.enabled === false ? 'paused' : null].filter(Boolean).join(' · ') }),
        s.lastResult ? h('small', { text: `Last: ${s.lastResult}` }) : null),
        confirmBtn('Delete', async () => { try { await call('schedule.delete', { id: s.id }); loadSchedule(); } catch (e) { toast(e.message); } })));
    }
    out.push(h('div', { class: 'cap' }, 'Page watches', h('span', { class: 'sp' }),
      !S.watchForm ? h('button', { class: 'btn ghost sm', onclick: () => { S.watchForm = true; renderSchedule(); } }, icon('plus'), 'New') : null));
    if (S.watchForm) out.push(watchForm());
    if (connected() && !S.watches.length && !S.watchForm) out.push(h('div', { class: 'empty', text: 'Watch a price, a stock level or a new post. Omnex tells you in its Inbox and on your phone.' }));
    for (const w of S.watches) {
      out.push(h('div', { class: 'li' }, icon('eye'), h('div', {},
        h('b', { text: w.name || host(w.url), title: w.url }),
        h('small', { text: [`every ${w.everyMinutes >= 60 ? `${Math.round(w.everyMinutes / 60)} h` : `${w.everyMinutes} min`}`, w.selector ? w.selector : 'whole page'].join(' · ') }),
        h('small', { text: w.lastChange ? `Changed ${ago(w.lastChange)}` : (w.lastCheck ? `Checked ${ago(w.lastCheck)}, no change` : 'Not checked yet') })),
        confirmBtn('Delete', async () => { try { await call('watch.delete', { id: w.id }); loadSchedule(); } catch (e) { toast(e.message); } })));
    }
    return out;
  });
}

// ------------------------------------------------------------ settings view

const setView = h('div', { class: 'view hidden' });
const setScroll = h('div', { class: 'scroll', dataset: { scroll: 'set' } });
setView.append(setScroll);
let pairErr = '';

async function setOmnex(patch) {
  const before = { ...S.settings };
  Object.assign(S.settings, patch);
  renderSettings();
  renderMic();
  try { await call('settings.set', patch); } catch (e) {
    S.settings = before;
    renderSettings();
    renderMic();
    toast(e.message);
  }
}

async function setLocal(patch) {
  Object.assign(S.local, patch);
  renderSettings();
  try { await call('ext.setLocal', patch); } catch (e) { toast(e.message); }
}

function toggle(on, title, sub, fn) {
  return h('button', { class: 'tgl', onclick: fn }, h('span', {}, title, sub ? h('small', { text: sub }) : null), h('i', { class: `sw ${on ? 'on' : ''}` }));
}

// ---- 5.14 (N189): Learn from pages I read ----

async function loadLearned() {
  try { const r = await call('learn.list'); S.learned = Array.isArray(r) ? r : (r?.list || []); } catch { /* older Omnex */ }
  renderSettings();
}

async function forgetLearned(params, done) {
  try {
    const r = await call('learn.forget', params);
    toast(r?.removed ? `Forgot ${r.removed} page${r.removed === 1 ? '' : 's'}.` : (done || 'Nothing to forget.'));
  } catch (e) { toast(e.message); }
  loadLearned();
}

function learnCard() {
  const on = !!S.settings.learnPages;
  const scope = S.settings.learnScope === 'all' ? 'all' : 'listed';
  const sites = S.settings.learnSites || [];
  const siteIn = h('input', { class: 'in', placeholder: 'example.com', dataset: { keep: 'learnsite' } });
  const addSite = () => {
    const v = siteIn.value.trim();
    const hst = host(v.includes('://') ? v : `https://${v}`).toLowerCase().replace(/^www\./, '');
    if (!hst) return;
    siteIn.value = '';
    setOmnex({ learnSites: [...sites.filter((x) => x !== hst), hst] });
  };
  siteIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') addSite(); });
  const tab = S.activeTab;
  const tabHost = tab?.url ? host(tab.url).replace(/^www\./, '') : '';
  const list = S.learned || [];
  return h('div', { class: 'card' },
    toggle(on, 'Learn from pages I read', 'Pages you read for 30 seconds become notes your home AI can search. They stay on this PC. Off by default.', () => setOmnex({ learnPages: !on })),
    on ? h('div', { class: 'seg', style: 'margin-top:8px' },
      h('button', { class: scope === 'listed' ? 'on' : '', onclick: () => setOmnex({ learnScope: 'listed' }) }, 'Only sites I list'),
      h('button', { class: scope === 'all' ? 'on' : '', onclick: () => setOmnex({ learnScope: 'all' }) }, 'Every site except blocked ones')) : null,
    on && scope === 'listed' ? [
      sites.length ? h('div', { class: 'sites' }, sites.map((x) => h('span', { class: 'site' }, x,
        h('button', { class: 'ib', title: `Stop learning from ${x}`, onclick: () => setOmnex({ learnSites: sites.filter((y) => y !== x) }) }, icon('x'))))) : h('div', { class: 'empty', text: 'No sites yet.' }),
      h('div', { class: 'row' }, siteIn, h('button', { class: 'btn sm', onclick: addSite }, 'Add'))] : null,
    h('p', { style: 'margin:8px 0 0', text: 'Never private windows, pages with password or card fields, email, work, bank, health or government sites, or sites you blocked.' }),
    h('label', { class: 'lab', text: `Learned pages (${list.length})` }),
    list.length ? list.slice(0, 50).map((l) => h('div', { class: 'blk' }, icon('globe'), h('span', { class: 'sp', title: l.url, text: l.title || l.host }), h('small', { class: 'm', text: l.host }),
      h('button', { class: 'ib', title: 'Forget this page', onclick: () => forgetLearned({ what: 'page', url: l.url }) }, icon('trash')))) : h('div', { class: 'empty', text: 'None yet.' }),
    h('div', { class: 'row wrap', style: 'margin-top:8px' },
      h('button', { class: 'btn ghost sm', disabled: !tab?.url ? true : undefined, onclick: () => forgetLearned({ what: 'page', url: tab.url }, 'Omnex had not learned this page.') }, 'Forget this page'),
      h('button', { class: 'btn ghost sm', disabled: !tabHost ? true : undefined, onclick: () => forgetLearned({ what: 'site', host: tabHost }) }, tabHost ? `Forget ${tabHost}` : 'Forget this site'),
      h('button', { class: 'btn ghost sm', onclick: () => forgetLearned({ what: 'today' }) }, 'Forget today'),
      h('button', { class: 'btn ghost sm', onclick: () => { if (confirm('Forget every page Omnex learned from your browsing? This cannot be undone.')) forgetLearned({ what: 'all' }); } }, 'Forget everything')));
}

function syncRow(key, label) {
  const st = S.sync?.[key];
  let line = 'Not synced yet';
  if (st?.running) line = 'Syncing now...';
  else if (st?.signedIn === false) line = `Not signed in to ${label} in this browser`;
  else if (st?.lastSync) line = `Last sync ${ago(st.lastSync)} · ${st.count} chat${st.count === 1 ? '' : 's'}`;
  return h('div', { class: 'blk' }, h('span', { class: `dot ${st?.running ? 'run' : st?.signedIn === false ? 'need' : st?.lastSync ? 'ok' : ''}` }),
    h('span', { class: 'sp' }, h('b', { text: label, style: 'font-weight:600' }), h('div', { class: 'sm m', text: line }), st?.error ? h('div', { class: 'sm', style: 'color:var(--warn)', text: st.error }) : null));
}

function renderSettings() {
  if (S.view !== 'settings') return;
  rerender(setScroll, () => {
    const st = S.status;
    const ws = S.local.mode === 'ws';
    const out = [];

    // connection
    const statusLine = st.state === 'connected'
      ? `Connected to Omnex ${st.omnex || ''} (${ws ? 'WebSocket' : 'native'})`
      : st.state === 'connecting' ? 'Connecting...' : st.state === 'pair' ? 'Waiting for the pairing code' : 'Not connected';
    const code = h('input', { class: 'in mono', placeholder: '6-digit code', maxlength: '6', inputmode: 'numeric', dataset: { keep: 'pair' }, style: 'max-width:130px;letter-spacing:.2em' });
    const pair = async () => {
      pairErr = '';
      try { await call('ext.pair', { code: code.value }); code.value = ''; S.hasToken = true; toast('Paired with Omnex.'); } catch (e) { pairErr = e.message; }
      renderSettings();
    };
    code.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') pair(); });
    out.push(h('div', { class: 'cap' }, 'Connection'), h('div', { class: 'card' },
      h('div', { class: 'seg' },
        h('button', { class: !ws ? 'on' : '', onclick: async () => { S.local.mode = 'native'; renderSettings(); await call('ext.setMode', { mode: 'native' }).catch((e) => toast(e.message)); } }, 'Native'),
        h('button', { class: ws ? 'on' : '', onclick: async () => { S.local.mode = 'ws'; renderSettings(); await call('ext.setMode', { mode: 'ws' }).catch((e) => toast(e.message)); } }, 'WebSocket')),
      h('p', { style: 'margin-top:8px', text: ws ? 'Connects to ws://127.0.0.1:47319 on this PC. Pair once with the code from Omnex → Browser → Setup.' : 'The browser starts Omnex\'s helper directly. Omnex sets this up when you install the extension from Omnex → Browser → Setup.' }),
      h('div', { class: 'row' }, h('span', { class: `dot ${st.state === 'connected' ? 'ok' : st.state === 'pair' ? 'need' : st.state === 'connecting' ? 'run' : 'bad'}` }), h('span', { class: 'sp', text: statusLine }),
        h('button', { class: 'btn ghost sm', onclick: () => call('ext.reconnect').catch((e) => toast(e.message)) }, icon('refresh'), 'Reconnect')),
      st.state === 'pair' && !st.lastError ? h('p', { style: 'margin:8px 0 0', text: 'Enter the 6-digit code shown in Omnex (Browser → Setup → Get a pairing code).' }) : null,
      st.lastError && st.state !== 'connected' ? h('div', { class: 'err', text: st.lastError }) : null,
      ws && st.state !== 'connected' ? h('div', { class: 'row', style: 'margin-top:10px' }, code, h('button', { class: 'btn pri sm', onclick: pair }, 'Pair')) : null,
      pairErr ? h('div', { class: 'err', text: pairErr }) : null,
      ws && S.hasToken ? h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'sm m sp', text: 'This browser is paired.' }),
        h('button', { class: 'btn ghost sm', onclick: async () => { await call('ext.unpair').catch((e) => toast(e.message)); S.hasToken = false; renderSettings(); } }, 'Forget pairing')) : null));

    // sign-in
    const si = S.settings.signinMethod || 'self';
    const opt = (val, title, sub) => h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'signin', checked: si === val, onchange: () => setOmnex({ signinMethod: val }) }), h('span', {}, title, h('small', { text: sub })));
    const pm = h('input', { class: 'in', placeholder: 'Its fill shortcut, e.g. Ctrl+Shift+L', value: S.settings.passwordManager || '', dataset: { keep: 'pm' } });
    pm.addEventListener('change', () => setOmnex({ passwordManager: pm.value.trim() }));
    out.push(h('div', { class: 'cap' }, 'Sign-ins'), h('div', { class: 'card' },
      h('p', { text: 'When a site asks you to sign in, the task pauses. Omnex never sees or types a password.' }),
      opt('self', 'I sign in', 'You sign in on the page, then press Continue.'),
      opt('chrome', 'Chrome fills it', 'Omnex puts the cursor in the login field; you pick your saved login.'),
      opt('manager', 'Password manager fills it', '1Password, Bitwarden or similar fills the login after your OK.'),
      si === 'manager' ? pm : null));

    // voice
    const v = S.settings.voice || 'off';
    out.push(h('div', { class: 'cap' }, 'Voice'), h('div', { class: 'card' },
      h('div', { class: 'seg' },
        h('button', { class: v === 'push' ? 'on' : '', onclick: () => setOmnex({ voice: 'push' }) }, 'Push to talk'),
        h('button', { class: v === 'talk' ? 'on' : '', onclick: () => setOmnex({ voice: 'talk' }) }, 'Talk and hear'),
        h('button', { class: v === 'off' ? 'on' : '', onclick: () => setOmnex({ voice: 'off' }) }, 'Off')),
      h('p', { style: 'margin:8px 0 0', text: v === 'off' ? 'Typing only.' : v === 'talk' ? 'Hold the mic button to talk. Omnex reads replies aloud.' : 'Hold the mic button in Chat to talk.' })));

    // chat sync
    const syncOn = S.sync ? S.sync.on !== false : true;
    out.push(h('div', { class: 'cap' }, 'Chat sync'), h('div', { class: 'card' },
      toggle(syncOn, 'Sync my Claude and ChatGPT chats into Omnex', 'Reads your chats on claude.ai and chatgpt.com every 5 minutes and after each reply. Read only.', async () => {
        try { S.sync = await call('ext.sync.set', { on: !syncOn }); } catch (e) { toast(e.message); }
        renderSettings();
      }),
      syncRow('claude', 'Claude'), syncRow('chatgpt', 'ChatGPT'),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'sp' }),
        h('button', { class: 'btn sm', disabled: !syncOn || !connected() ? true : undefined, onclick: async () => {
          toast('Syncing your chats...', 60000);
          try { const r = await call('ext.sync.now', {}); toast(r?.off ? 'Chat sync is off.' : `Synced ${r?.conversations || 0} changed chat${r?.conversations === 1 ? '' : 's'}.`); } catch (e) { toast(e.message); }
          S.sync = await call('ext.sync.state').catch(() => S.sync);
          renderSettings();
        } }, icon('refresh'), 'Sync now'))));

    // blocked sites
    const allowIn = h('input', { class: 'in', placeholder: 'example.com', dataset: { keep: 'allow' } });
    const allow = async () => {
      const hst = host(allowIn.value.trim().includes('://') ? allowIn.value.trim() : `https://${allowIn.value.trim()}`).toLowerCase();
      if (!hst) return;
      try { await call('sites.allow', { host: hst }); allowIn.value = ''; } catch (e) { toast(e.message); }
    };
    allowIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') allow(); });
    const blocked = S.settings.blocked?.length ? S.settings.blocked : [];
    out.push(h('div', { class: 'cap' }, 'Blocked sites'), h('div', { class: 'card' },
      h('p', { text: 'Omnex will not work on these kinds of sites until you allow a site, one at a time.' }),
      blocked.map((b) => h('div', { class: 'blk' }, icon('shield'), h('span', { class: 'sp', text: b.label || b.name || b.id }), h('span', { class: 'pilltag', text: b.on === false ? 'Allowed' : 'Blocked' }))),
      h('label', { class: 'lab', text: 'Allowed sites' }),
      // 5.12 (BRW-28): x undoes the allow only; sites you blocked yourself are listed with their own x.
      S.settings.allowedSites?.length ? h('div', { class: 'sites' }, S.settings.allowedSites.map((s) => h('span', { class: 'site' }, s,
        h('button', { class: 'ib', title: `Stop allowing ${s}`, onclick: () => call('sites.unallow', { host: s }).catch((e) => toast(e.message)) }, icon('x'))))) : h('div', { class: 'empty', text: 'None.' }),
      h('div', { class: 'row' }, allowIn, h('button', { class: 'btn sm', onclick: allow }, 'Allow')),
      S.settings.blockedSites?.length ? [h('label', { class: 'lab', text: 'Sites you blocked' }), h('div', { class: 'sites' }, S.settings.blockedSites.map((s) => h('span', { class: 'site' }, s,
        h('button', { class: 'ib', title: `Unblock ${s}`, onclick: () => call('sites.unblock', { host: s }).catch((e) => toast(e.message)) }, icon('x')))))] : null));

    // 5.14 (N189): learn from pages I read
    out.push(h('div', { class: 'cap' }, 'Learn from pages I read'), learnCard());

    // browsing memory and page helpers
    out.push(h('div', { class: 'cap' }, 'Memory and page helpers'), h('div', { class: 'card' },
      toggle(!!S.settings.browsingMemory, 'Browsing memory', 'Omnex remembers pages you read for 30 seconds or more. Off by default.', () => setOmnex({ browsingMemory: !S.settings.browsingMemory })),
      toggle(S.local.toolbar !== false, 'Writing toolbar', 'Fix, Rewrite, Shorten and Translate on selected text.', () => setLocal({ toolbar: S.local.toolbar === false })),
      toggle(S.local.slash !== false, '"/" commands', 'Type / in a text field for your shortcuts and writing help.', () => setLocal({ slash: S.local.slash === false })),
      toggle(S.local.draftReply !== false, 'Draft reply in Gmail and Outlook', 'Omnex writes a draft. You send it.', () => setLocal({ draftReply: S.local.draftReply === false }))));

    out.push(h('div', { class: 'empty', style: 'text-align:center;padding-top:6px', text: `Omnex for Chrome ${VERSION}` }));
    return out;
  });
}

// ------------------------------------------------------------ events from the service worker

function onMessage(m) {
  if (m.kind === 'reply') {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
    return;
  }
  switch (m.kind) {
    case 'status': {
      const was = connected();
      S.status = m.status;
      S.local.mode = m.status.mode || S.local.mode;
      renderStatus();
      renderSettings();
      if (!was && connected()) loadOmnex();
      break;
    }
    case 'chat': upsertChat(m.entry); break;
    case 'task': S.tasks.set(String(m.task.id), m.task); renderTasks(); break;
    case 'tasks': for (const t of m.tasks || []) S.tasks.set(String(t.id), t); renderTasks(); break;
    case 'rec':
      S.rec = m.rec;
      if (!m.rec && m.stopped && !S.editor) openEditor({ steps: m.stopped.steps, url: m.stopped.url }, true);
      if (m.rec && S.view !== 'shortcuts') show('shortcuts');
      renderShortcuts();
      break;
    case 'settings': S.settings = { ...S.settings, ...m.settings }; renderSettings(); renderMic(); break;
    case 'sync': S.sync = m.sync; renderSettings(); break;
    default:
  }
}

// ------------------------------------------------------------ start

async function refreshActive() {
  try { S.activeTab = await call('ext.activeTab'); } catch { S.activeTab = null; }
  renderScope();
}

let activeTimer;
const refreshActiveSoon = () => { clearTimeout(activeTimer); activeTimer = setTimeout(refreshActive, 150); };
chrome.tabs.onActivated.addListener(refreshActiveSoon);
chrome.tabs.onUpdated.addListener((id, info) => { if (info.title || info.status === 'complete') refreshActiveSoon(); });
chrome.windows.onFocusChanged.addListener(refreshActiveSoon);

async function loadOmnex() {
  try { const s = await call('settings.get'); if (s && typeof s === 'object') S.settings = { ...S.settings, ...s }; } catch { /* cached copy stays */ }
  renderSettings();
  if (S.view === 'settings') loadLearned();
  renderMic();
  try { for (const t of await call('ext.tasks')) S.tasks.set(String(t.id), t); } catch { /* none */ }
  renderTasks();
  if (S.view === 'shortcuts') loadShortcuts();
  if (S.view === 'schedule') loadSchedule();
}

async function loadAll() {
  try {
    S.status = await call('ext.status');
    const local = await call('ext.local');
    S.local = { ...S.local, ...local };
    S.settings = { ...S.settings, ...(local.omnexSettings || {}) };
    S.hasToken = (await call('ext.hasToken')).token;
    S.chat = await call('ext.chatLog');
    for (const t of await call('ext.tasks')) S.tasks.set(String(t.id), t);
    const r = await call('ext.rec.state');
    S.rec = r.rec;
    if (!S.rec && r.last && !S.editor) { openEditor({ steps: r.last.steps, url: r.last.url }, true); S.view = 'shortcuts'; }
    S.sync = await call('ext.sync.state');
  } catch (e) {
    toast(e.message);
  }
  renderStatus();
  renderMessages();
  renderMic();
  await refreshActive();
  show(S.view);
  if (connected()) loadOmnex();
}

main.append(chatView, tasksView, scView, schView, setView);
Object.assign(views, { chat: chatView, tasks: tasksView, shortcuts: scView, schedule: schView, settings: setView });
buildNav();
renderScope();
renderMessages();
connectPort();
loadAll();
setInterval(() => { if (S.view === 'settings') renderSettings(); }, 30_000);
