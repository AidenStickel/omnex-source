// Omnex in Chrome: service worker.
// Keeps the link to Omnex, answers Omnex's requests (tabs, pages, history, speech, notices), forwards
// the panel's and content script's requests to Omnex, and routes chat and task events to the panel.
// Page content only ever goes to Omnex over this link.

import { conn } from './lib/connection.js';
import './lib/cdp.js'; // debugger listeners (console and network buffers)
import * as tabs from './lib/tabs.js';
import * as page from './lib/page.js';
import * as state from './lib/state.js';
import * as sync from './lib/sync.js';
import { getLocal, getOne, setLocal, omnexSettings, cacheOmnexSettings, LOCAL_DEFAULTS } from './lib/store.js';
import { EXT_VERSION, errText, pageKey } from './lib/util.js';

const KEEPALIVE = 'omnex-keepalive';
const EXT_ORIGIN = chrome.runtime.getURL('');

// ---------------------------------------------------------------- panel hub

const ports = new Set();

function broadcast(msg) {
  for (const p of ports) {
    try { p.postMessage(msg); } catch { ports.delete(p); }
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel') return;
  if (port.sender?.id !== chrome.runtime.id || !String(port.sender?.url || '').startsWith(EXT_ORIGIN)) {
    port.disconnect();
    return;
  }
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.onMessage.addListener(async (m) => {
    if (!m || m.kind !== 'call') return;
    let reply;
    try {
      await state.load();
      reply = { kind: 'reply', id: m.id, ok: true, result: await panelCall(m.method, m.params || {}) };
    } catch (e) {
      reply = { kind: 'reply', id: m.id, ok: false, error: errText(e) };
    }
    try { port.postMessage(reply); } catch { /* panel closed */ }
  });
  port.postMessage({ kind: 'status', status: conn.status });
});

// ---------------------------------------------------------------- connection

conn.onStatus = (status) => broadcast({ kind: 'status', status });

conn.onRequest = async (method, params) => {
  const fn = FROM_OMNEX[method];
  if (!fn) throw new Error(`The extension does not know "${method}".`);
  return fn(params || {});
};

conn.onEvent = async (method, params) => {
  await state.load();
  switch (method) {
    case 'chat.delta': return onChatDelta(params);
    case 'chat.done': return onChatDone(params);
    case 'task.update': return onTaskUpdate(params.task || params);
    case 'settings.changed':
    case 'settings':
      await cacheOmnexSettings(params.settings || params);
      return broadcast({ kind: 'settings', settings: await omnexSettings() });
    default:
      return broadcast({ kind: 'event', method, params });
  }
};

// 5.12 (BRW-38): the build Omnex stamped into this folder when it copied it, read once when the worker starts.
const MY_BUILD = fetch(chrome.runtime.getURL('omnex-build.txt')).then((r) => (r.ok ? r.text() : '')).then((t) => t.trim()).catch(() => '');

conn.onWelcome = async (w) => {
  broadcast({ kind: 'settings', settings: await omnexSettings() });
  // Omnex refreshed the extension folder with a newer build: reload once to pick it up. The build stamp
  // catches changed files even when the manifest version stayed the same.
  const mine = await MY_BUILD;
  const want = w.extVersion && w.extVersion !== EXT_VERSION ? `v:${w.extVersion}` : (w.extBuild && mine && w.extBuild !== mine ? `b:${w.extBuild}` : '');
  if (want) {
    const { reloadedFor } = await chrome.storage.session.get('reloadedFor');
    if (reloadedFor !== want) {
      await chrome.storage.session.set({ reloadedFor: want });
      chrome.runtime.reload();
      return;
    }
  }
  refreshTasks().catch(() => {});
  refreshHighlightIndex().catch(() => {});
  setTimeout(() => sync.onTimer().catch(() => {}), 15_000);
};

sync.setOnChange((s) => broadcast({ kind: 'sync', sync: s }));

// ---------------------------------------------------------------- Omnex → extension

async function historySearch({ text = '', days = 30, max = 50 }) {
  const items = await chrome.history.search({
    text: String(text || ''),
    startTime: Date.now() - (Number(days) || 30) * 86_400_000,
    maxResults: Math.min(Number(max) || 50, 1000),
  });
  return items.map((i) => ({ url: i.url, title: i.title || '', lastVisit: Math.round(i.lastVisitTime || 0), visits: i.visitCount || 0 }));
}

async function ttsSpeak({ text, lang, rate }) {
  const t = String(text || '').slice(0, 30000);
  if (!t) return { ok: true };
  chrome.tts.speak(t, { enqueue: false, lang: lang || undefined, rate: Number(rate) || 1 });
  return { ok: true };
}

async function notify({ title, message, id }) {
  const nid = await chrome.notifications.create(id ? String(id) : '', {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: String(title || 'Omnex').slice(0, 120),
    message: String(message || '').slice(0, 1000),
    priority: 1,
  });
  return { ok: true, id: nid };
}

const FROM_OMNEX = {
  'tabs.list': () => tabs.list(),
  'tabs.open': (p) => tabs.open(p),
  'tabs.close': (p) => tabs.close(p),
  'tabs.focus': (p) => tabs.focus(p),
  'page.navigate': (p) => tabs.navigate(p),
  'page.back': (p) => tabs.back(p),
  'page.read': (p) => page.read(p),
  'page.act': (p) => page.act(p),
  'page.screenshot': (p) => page.screenshot(p),
  'page.eval': (p) => page.evaluate(p),
  'page.console': (p) => page.consoleLog(p),
  'page.network': (p) => page.network(p),
  'page.focusField': (p) => page.focusField(p),
  'page.detach': (p) => page.detach(p),
  'history.search': historySearch,
  'tts.speak': ttsSpeak,
  'tts.stop': async () => { chrome.tts.stop(); return { ok: true }; },
  notify,
  ping: async () => ({ ts: Date.now(), version: EXT_VERSION }),
  'ext.status': async () => ({ version: EXT_VERSION, extId: chrome.runtime.id, ...conn.status }),
  'ext.reload': async () => { setTimeout(() => chrome.runtime.reload(), 200); return { ok: true }; },
  'sync.now': (p) => sync.syncNow(p),
  'sync.status': () => sync.status(),
};

// ---------------------------------------------------------------- events from Omnex

function onChatDelta({ reqId, text }) {
  const e = state.chatByReq(reqId);
  if (!e) {
    const list = state.chat.early.get(reqId) || [];
    list.push({ delta: String(text || '') });
    state.chat.early.set(reqId, list);
    return;
  }
  e.text = (e.text || '') + String(text || '');
  state.save();
  broadcast({ kind: 'chat', entry: e });
}

function onChatDone({ reqId, text, file, error }) {
  const e = state.chatByReq(reqId);
  if (!e) {
    const list = state.chat.early.get(reqId) || [];
    list.push({ done: true, text, file, error });
    state.chat.early.set(reqId, list);
    return;
  }
  // 5.12 (BRW-34): an error from Omnex shows as an error, not as the AI's answer.
  if (error) { e.error = String(text || 'Omnex could not answer.'); e.text = ''; } else if (typeof text === 'string' && text) e.text = text;
  if (file) e.file = file;
  e.done = true;
  state.save();
  broadcast({ kind: 'chat', entry: e });
}

function applyEarly(e) {
  const list = state.chat.early.get(e.reqId);
  if (!list) return;
  state.chat.early.delete(e.reqId);
  for (const x of list) {
    if (x.delta) e.text = (e.text || '') + x.delta;
    if (x.done) {
      if (x.error) { e.error = String(x.text || 'Omnex could not answer.'); e.text = ''; } else if (x.text) e.text = x.text;
      if (x.file) e.file = x.file;
      e.done = true;
    }
  }
}

function updateBadge() {
  const n = state.waitingCount();
  chrome.action.setBadgeText({ text: n ? String(n) : '' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color: '#d6a957' }).catch(() => {});
}

// ---- 5.14 (N189): a small dot on the icon while the tab shows a page Omnex learned ----

async function learnedTabs() {
  const { learnedTabs: m } = await chrome.storage.session.get('learnedTabs');
  return m && typeof m === 'object' ? m : {};
}

async function markLearned(tabId, url) {
  const m = await learnedTabs();
  m[tabId] = pageKey(url);
  await chrome.storage.session.set({ learnedTabs: m });
  chrome.action.setBadgeText({ tabId, text: ' ' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#8b5cf6' }).catch(() => {});
  chrome.action.setTitle({ tabId, title: 'Omnex learned this page. Right-click the icon to forget it.' }).catch(() => {});
}

async function clearLearned(tabId) {
  const m = await learnedTabs();
  if (!(tabId in m)) return;
  delete m[tabId];
  await chrome.storage.session.set({ learnedTabs: m });
  const n = state.waitingCount();
  chrome.action.setBadgeText({ tabId, text: n ? String(n) : '' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#d6a957' }).catch(() => {});
  chrome.action.setTitle({ tabId, title: 'Open Omnex' }).catch(() => {});
}

async function forgetPage(tab) {
  const r = await conn.call('learn.forget', { what: 'page', url: tab.url || '' });
  await clearLearned(tab.id);
  await notify({ title: 'Omnex', message: r?.removed ? 'Forgot this page.' : 'Omnex had not learned this page.' });
}

function onTaskUpdate(task) {
  const before = state.tasks.get(String(task?.id ?? task?.taskId ?? ''));
  const t = state.upsertTask(task);
  if (!t) return;
  if (t.status === 'waiting' && before?.status !== 'waiting') {
    const p = t.pending || {};
    const what = p.kind === 'buy' ? `Buy ${p.item || 'this'}${p.total ? ` for ${p.total}` : ''}?`
      : p.kind === 'signin' ? 'Sign in on the page, then press Continue.'
        : p.kind === 'ask' ? (p.question || p.text || 'Omnex has a question.')
          : (p.reason || p.text || p.action || 'A step needs your OK.');
    notify({ id: `task:${t.id}`, title: `Omnex needs you: ${String(t.goal || 'task').slice(0, 60)}`, message: what }).catch(() => {});
  }
  updateBadge();
  broadcast({ kind: 'task', task: t });
}

async function refreshTasks() {
  const list = await conn.call('task.list', {});
  const arr = Array.isArray(list) ? list : (list?.tasks || []);
  // 5.12 (BRW-37): Omnex's list replaces the cache, so cleared tasks and stale "waiting" ones go away.
  state.tasks.clear();
  for (const t of arr) state.upsertTask(t);
  updateBadge();
  broadcast({ kind: 'tasks', tasks: [...state.tasks.values()] });
  return [...state.tasks.values()];
}

/** Pages with saved highlights, so only those pages ask Omnex for them. Optional on Omnex's side. */
async function refreshHighlightIndex() {
  const r = await conn.call('highlight.list', { urlsOnly: true }, 10_000);
  const arr = Array.isArray(r) ? r : (r?.urls || r?.highlights || []);
  if (!arr.length) return;
  const idx = {};
  for (const x of arr) {
    const u = typeof x === 'string' ? x : x?.url;
    if (u) idx[pageKey(u)] = (idx[pageKey(u)] || 0) + 1;
  }
  await setLocal({ hlIndex: idx });
}

async function bumpHighlightIndex(url, delta) {
  const idx = { ...(await getOne('hlIndex')) };
  const k = pageKey(url);
  idx[k] = Math.max(0, (idx[k] || 0) + delta);
  if (!idx[k]) delete idx[k];
  await setLocal({ hlIndex: idx });
}

// ---------------------------------------------------------------- panel and content → Omnex

const PANEL_FORWARD = new Set([
  'chat.ask', 'task.start', 'task.list', 'task.decide', 'task.continue', 'task.stop', 'task.forget', 'task.shot',
  'save.page', 'highlight.save', 'highlight.list', 'highlight.delete', 'memory.add', 'write.assist', 'form.profile',
  'shortcut.list', 'shortcut.save', 'shortcut.delete', 'shortcut.run', 'recording.save',
  'schedule.list', 'schedule.save', 'schedule.delete', 'watch.list', 'watch.save', 'watch.delete',
  'stt.transcribe', 'settings.get', 'settings.set', 'sites.allow', 'sites.block', 'sites.unallow', 'sites.unblock',
  'learn.list', 'learn.forget',
]);

// 5.12 (BRW-43): no form.profile here; the worker fetches it itself for Fill form.
const CONTENT_FORWARD = new Set([
  'write.assist', 'highlight.save', 'highlight.list', 'highlight.delete',
  'shortcut.list', 'shortcut.run', 'memory.add', 'save.page', 'learn.page',
]);

const LONG = new Set(['chat.ask', 'write.assist', 'stt.transcribe', 'save.page']);

async function forward(method, params) {
  const timeout = LONG.has(method) ? 180_000 : 60_000;
  const res = await conn.call(method, params, timeout);
  if (method === 'settings.get' || method === 'settings.set') {
    await cacheOmnexSettings(method === 'settings.set' ? { ...params, ...(res && typeof res === 'object' && !Array.isArray(res) ? res : {}) } : res);
    broadcast({ kind: 'settings', settings: await omnexSettings() });
  }
  if (method.startsWith('sites.')) {
    const s = await omnexSettings();
    const host = String(params.host || '').toLowerCase();
    if (Array.isArray(res?.allowedSites)) {
      await cacheOmnexSettings({ allowedSites: res.allowedSites, blockedSites: Array.isArray(res.blockedSites) ? res.blockedSites : (s.blockedSites || []) });
    } else {
      const allowed = new Set(s.allowedSites || []);
      if (method === 'sites.allow') allowed.add(host); else allowed.delete(host);
      await cacheOmnexSettings({ allowedSites: [...allowed] });
    }
    broadcast({ kind: 'settings', settings: await omnexSettings() });
  }
  // 5.14 (N189): forgotten pages lose their dot.
  if (method === 'learn.forget') {
    const m = await learnedTabs();
    const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
    const site = String(params.host || '').toLowerCase().replace(/^www\./, '');
    for (const [tabId, key] of Object.entries(m)) {
      const h = hostOf(key);
      const hit = params.what === 'page' ? key === pageKey(params.url) : params.what === 'site' ? (h === site || h.endsWith(`.${site}`)) : true;
      if (hit) await clearLearned(Number(tabId));
    }
  }
  if (method === 'task.start' || method === 'shortcut.run') {
    if (res?.task) onTaskUpdate(res.task);
    else if (res?.taskId) onTaskUpdate({ id: res.taskId, goal: params.goal || params.name || 'Shortcut', status: 'running', tabId: params.tabId, steps: [], source: 'panel' });
  }
  return res;
}

/** The tab the owner is looking at (never the extension's own pages). */
async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (t && !String(t.url || '').startsWith(EXT_ORIGIN)) return t;
  const all = await chrome.tabs.query({ lastFocusedWindow: true });
  const others = all.filter((x) => !String(x.url || '').startsWith(EXT_ORIGIN) && !sync.syncTabs.has(x.id)).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  if (others[0]) return others[0];
  throw new Error('No page is open.');
}

async function tabInfo(tabId) {
  try { const t = await chrome.tabs.get(Number(tabId)); return { tabId: t.id, title: t.title || '', url: t.url || '' }; } catch { return null; }
}

async function ask(p) {
  const tabIds = (p.tabIds || []).map(Number).filter((n) => Number.isFinite(n));
  const tabsInfo = (await Promise.all(tabIds.map(tabInfo))).filter(Boolean);
  const user = state.addChat({ role: 'user', text: String(p.text || ''), tool: p.tool || 'ask', tabs: tabsInfo });
  broadcast({ kind: 'chat', entry: user });
  const ai = state.addChat({ role: 'ai', text: '', tool: p.tool || 'ask', done: false });
  broadcast({ kind: 'chat', entry: ai });
  try {
    const params = { text: String(p.text || ''), tabIds, tool: p.tool || 'ask' };
    if (p.format) params.format = p.format;
    if (p.lang) params.lang = p.lang;
    const r = await conn.call('chat.ask', params, 180_000);
    ai.reqId = r?.reqId ?? null;
    if (r && typeof r.text === 'string' && r.text && !ai.reqId) { ai.text = r.text; ai.done = true; }
    if (r?.file) ai.file = r.file;
    if (ai.reqId) applyEarly(ai);
  } catch (e) {
    ai.error = errText(e);
    ai.done = true;
  }
  state.save();
  broadcast({ kind: 'chat', entry: ai });
  return { entryId: ai.id, reqId: ai.reqId };
}

async function savePage({ tabId, target, projectId, selection }) {
  const tab = tabId ? await chrome.tabs.get(Number(tabId)) : await activeTab();
  const pg = await page.cs(tab.id, { omnex: 'pageText', maxChars: 100_000 });
  let screenshot;
  if (tab.active) {
    try { screenshot = (await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 60 })).split(',')[1]; } catch { /* optional */ }
  }
  const params = { url: pg.url || tab.url, title: pg.title || tab.title, text: pg.text || '', target: target || 'notes' };
  const sel = selection ?? pg.selection;
  if (sel) params.selection = sel;
  if (screenshot) params.screenshot = screenshot;
  if (projectId) params.projectId = projectId;
  return conn.call('save.page', params, 120_000);
}

const SECRET_KEY = /pass|card|cc|cvc|cvv|ssn|social|pin|iban|routing|account.?num|secret|token|otp/i;

async function fillForm({ tabId }) {
  const tab = tabId ? await chrome.tabs.get(Number(tabId)) : await activeTab();
  const prof = await conn.call('form.profile', {});
  const profile = {};
  for (const [k, v] of Object.entries(prof?.profile || prof || {})) {
    if (SECRET_KEY.test(k) || v == null || typeof v === 'object') continue;
    profile[k] = String(v);
  }
  return page.cs(tab.id, { omnex: 'fillForm', profile });
}

// ---- recorder ----

async function recStart({ tabId }) {
  const tab = tabId ? await chrome.tabs.get(Number(tabId)) : await activeTab();
  if (state.rec.tabId && state.rec.tabId !== tab.id) await recStop().catch(() => {});
  Object.assign(state.rec, { tabId: tab.id, steps: [], startedAt: Date.now(), url: tab.url || '' });
  let host = '';
  try { host = new URL(tab.url).host; } catch { /* about:blank */ }
  state.rec.steps.push({ op: 'navigate', url: tab.url || '', label: `Open ${host || tab.url}`, ts: Date.now() });
  state.save();
  await page.cs(tab.id, { omnex: 'recStart' });
  broadcast({ kind: 'rec', rec: state.rec });
  return { ok: true, tabId: tab.id };
}

async function recStop() {
  const r = { ...state.rec, steps: [...state.rec.steps] };
  if (r.tabId) page.cs(r.tabId, { omnex: 'recStop' }).catch(() => {});
  Object.assign(state.rec, { tabId: null, steps: [], startedAt: 0, url: '' });
  state.save();
  await chrome.storage.session.set({ lastRecording: r });
  broadcast({ kind: 'rec', rec: null, stopped: r });
  return r;
}

chrome.webNavigation.onCommitted.addListener((d) => {
  if (d.frameId !== 0 || d.tabId !== state.rec.tabId) return;
  const typed = ['typed', 'generated', 'auto_bookmark', 'keyword', 'reload'].includes(d.transitionType) || (d.transitionQualifiers || []).some((q) => q === 'from_address_bar' || q === 'forward_back');
  if (!typed) return;
  let host = '';
  try { host = new URL(d.url).host; } catch { /* ignore */ }
  const back = (d.transitionQualifiers || []).includes('forward_back');
  state.rec.steps.push({ op: back ? 'back' : 'navigate', url: d.url, label: back ? 'Go back' : `Open ${host || d.url}`, ts: Date.now() });
  state.save();
  broadcast({ kind: 'rec', rec: state.rec });
});

// ---- the panel's calls ----

async function panelCall(method, p) {
  switch (method) {
    case 'ext.status': return { ...conn.status, version: EXT_VERSION, extId: chrome.runtime.id };
    case 'ext.setMode': await conn.setMode(p.mode); return conn.status;
    case 'ext.pair': return conn.pair(p.code);
    case 'ext.unpair': await conn.unpair(); return conn.status;
    case 'ext.reconnect': conn.reconnect(); return conn.status;
    case 'ext.hasToken': return { token: !!(await getOne('wsToken')) };
    case 'ext.local': return getLocal(['mode', 'toolbar', 'slash', 'draftReply', 'translateTo', 'omnexSettings']);
    case 'ext.setLocal': {
      const allowed = {};
      for (const k of ['toolbar', 'slash', 'draftReply', 'translateTo']) if (k in p) allowed[k] = p[k];
      await setLocal(allowed);
      return getLocal(Object.keys(LOCAL_DEFAULTS).filter((k) => k !== 'wsToken'));
    }
    case 'ext.chatLog': return state.chat.log;
    case 'ext.chatClear': state.chat.log = []; state.save(); return { ok: true };
    case 'ext.ask': return ask(p);
    case 'ext.tasks':
      if (conn.status.connected) { try { return await refreshTasks(); } catch { /* fall back to cache */ } }
      return [...state.tasks.values()];
    case 'ext.forgetTask':
      state.tasks.delete(String(p.id));
      state.save();
      updateBadge();
      // 5.12 (BRW-37): forget it in Omnex too, so the next refresh doesn't bring it back.
      if (conn.status.connected) await conn.call('task.forget', { taskId: String(p.id) }).catch(() => {});
      return { ok: true };
    case 'ext.activeTab': { const t = await activeTab(); return { tabId: t.id, url: t.url || '', title: t.title || '', windowId: t.windowId }; }
    case 'ext.tabs': {
      const cur = await activeTab().catch(() => null);
      const list = await chrome.tabs.query(cur ? { windowId: cur.windowId } : { lastFocusedWindow: true });
      return list.filter((t) => !String(t.url || '').startsWith(EXT_ORIGIN)).map((t) => ({ tabId: t.id, url: t.url || '', title: t.title || '', active: t.id === cur?.id }));
    }
    case 'ext.focusTab': return tabs.focus(p);
    case 'ext.savePage': return savePage(p);
    case 'ext.fillForm': return fillForm(p);
    case 'ext.translatePage': {
      const tab = p.tabId ? await chrome.tabs.get(Number(p.tabId)) : await activeTab();
      return page.cs(tab.id, { omnex: 'translatePage', lang: p.lang || (await getOne('translateTo')) });
    }
    case 'ext.pick': {
      const tab = p.tabId ? await chrome.tabs.get(Number(p.tabId)) : await activeTab();
      await tabs.focus({ tabId: tab.id }).catch(() => {});
      return page.cs(tab.id, { omnex: 'pick' });
    }
    case 'ext.rec.start': return recStart(p);
    case 'ext.rec.stop': return recStop();
    case 'ext.rec.state': {
      const { lastRecording } = await chrome.storage.session.get('lastRecording');
      return { rec: state.rec.tabId ? state.rec : null, last: lastRecording || null };
    }
    case 'ext.rec.clearLast': await chrome.storage.session.remove('lastRecording'); return { ok: true };
    case 'ext.tts.speak': return ttsSpeak(p);
    case 'ext.tts.stop': chrome.tts.stop(); return { ok: true };
    case 'ext.sync.state': return sync.status();
    case 'ext.sync.set': return sync.setOn(!!p.on);
    case 'ext.sync.now': return sync.syncNow(p);
    case 'ext.openMicSetup': await chrome.tabs.create({ url: chrome.runtime.getURL('mic.html') }); return { ok: true };
    default:
      if (PANEL_FORWARD.has(method)) return forward(method, p);
      throw new Error(`Unknown call "${method}".`);
  }
}

// ---- content script messages ----

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !msg || typeof msg !== 'object') return false;
  const fromPage = !!sender.tab && !String(sender.url || '').startsWith(EXT_ORIGIN);
  (async () => {
    await state.load();
    switch (msg.omnex) {
      case 'rec.state': return { recording: !!sender.tab && sender.tab.id === state.rec.tabId };
      case 'rec.step': {
        if (!sender.tab || sender.tab.id !== state.rec.tabId) return { ok: false };
        const step = { ...msg.step, ts: Date.now() };
        state.rec.steps.push(step);
        state.save();
        broadcast({ kind: 'rec', rec: state.rec });
        return { ok: true };
      }
      case 'rec.stop': return recStop();
      case 'status': return { connected: conn.status.connected };
      case 'sync.poke':
        if (sender.tab) sync.poke(String(msg.source || ''), sender.tab.id);
        return { ok: true };
      case 'call': {
        const method = String(msg.method || '');
        if (fromPage && !CONTENT_FORWARD.has(method)) throw new Error(`Not allowed from a page: ${method}`);
        const params = { ...(msg.params || {}) };
        if (method === 'shortcut.run' && sender.tab) params.tabId = sender.tab.id;
        if (method === 'memory.add' && !(await omnexSettings()).browsingMemory) return { ok: false, skipped: 'Browsing memory is off.' };
        // 5.14 (N189): the switch is checked again here, and private windows never send a page.
        if (method === 'learn.page') {
          if (!(await omnexSettings()).learnPages) return { saved: 'skipped', skipped: 'Learn from pages I read is off.' };
          if (!sender.tab || sender.tab.incognito) return { saved: 'skipped', skipped: 'a private window' };
          params.incognito = !!sender.tab.incognito;
        }
        if (method === 'highlight.list') {
          const idx = await getOne('hlIndex');
          if (!idx[pageKey(params.url)]) return [];
        }
        const res = await forward(method, params);
        if (method === 'learn.page' && ['new', 'updated', 'same'].includes(res?.saved)) await markLearned(sender.tab.id, params.url);
        if (method === 'highlight.save') await bumpHighlightIndex(params.url, 1);
        if (method === 'highlight.delete' && params.url) await bumpHighlightIndex(params.url, -1);
        if (method === 'highlight.list' && Array.isArray(res) && !res.length) await bumpHighlightIndex(params.url, -1000);
        return res;
      }
      default:
        return { error: 'Unknown message.' };
    }
  })().then(
    (r) => sendResponse(r === undefined ? {} : (Array.isArray(r) ? { list: r } : r)),
    (e) => sendResponse({ error: errText(e) }),
  );
  return true;
});

// ---------------------------------------------------------------- context menus

const MENU = {
  'omnex-save-page': { title: 'Save page to Omnex', contexts: ['page', 'frame', 'link', 'image'] },
  'omnex-save-selection': { title: 'Save selection to Omnex', contexts: ['selection'] },
  'omnex-summarize': { title: 'Summarize this page', contexts: ['page', 'frame', 'selection'] },
  'omnex-translate': { title: 'Translate this page', contexts: ['page', 'frame'] },
  // 5.14 (N189): right-click the Omnex icon.
  'omnex-forget-page': { title: 'Forget this page', contexts: ['action'] },
};

function setupMenus() {
  chrome.contextMenus.removeAll(() => {
    for (const [id, m] of Object.entries(MENU)) chrome.contextMenus.create({ id, title: m.title, contexts: m.contexts }, () => void chrome.runtime.lastError);
  });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || tab.id == null || tab.id < 0) return;
  // The side panel can only open inside the click's user gesture, before any await.
  if (info.menuItemId === 'omnex-summarize') chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  (async () => {
    await state.load();
    try {
      switch (info.menuItemId) {
        case 'omnex-save-page':
          await savePage({ tabId: tab.id, target: 'notes' });
          await notify({ title: 'Saved to Omnex', message: tab.title || tab.url || '' });
          break;
        case 'omnex-save-selection':
          await savePage({ tabId: tab.id, target: 'notes', selection: info.selectionText || '' });
          await notify({ title: 'Selection saved to Omnex', message: String(info.selectionText || '').slice(0, 140) });
          break;
        case 'omnex-summarize':
          await ask({ text: '', tabIds: [tab.id], tool: 'summarize' });
          break;
        case 'omnex-translate':
          await page.cs(tab.id, { omnex: 'translatePage', lang: await getOne('translateTo') });
          break;
        case 'omnex-forget-page':
          await forgetPage(tab);
          break;
        default:
      }
    } catch (e) {
      await notify({ title: 'Omnex', message: errText(e) }).catch(() => {});
    }
  })();
});

chrome.notifications.onClicked.addListener((nid) => {
  if (!nid.startsWith('task:')) return;
  const t = state.tasks.get(nid.slice(5));
  chrome.windows.getLastFocused().then((w) => chrome.sidePanel.open({ windowId: w.id })).catch(() => {});
  if (t?.tabId) tabs.focus({ tabId: t.tabId }).catch(() => {});
  chrome.notifications.clear(nid);
});

// ---------------------------------------------------------------- lifecycle

tabs.watchHandOver((info) => conn.event('tabs.grouped', info));

// 5.14 (N189): the dot belongs to the page, so it goes when the tab moves to another page.
chrome.webNavigation.onCommitted.addListener((d) => { if (d.frameId === 0) clearLearned(d.tabId).catch(() => {}); });
chrome.webNavigation.onHistoryStateUpdated.addListener(async (d) => {
  if (d.frameId !== 0) return;
  const m = await learnedTabs().catch(() => ({}));
  if (d.tabId in m && m[d.tabId] !== pageKey(d.url)) clearLearned(d.tabId).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearLearned(tabId).catch(() => {});
  if (tabs.tracked.has(tabId)) {
    tabs.tracked.delete(tabId);
    conn.event('tabs.closed', { tabId });
  }
  if (state.rec.tabId === tabId) recStop().catch(() => {});
});

function boot() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.alarms.get(KEEPALIVE).then((a) => { if (!a) chrome.alarms.create(KEEPALIVE, { periodInMinutes: 0.5 }); }).catch(() => {});
  chrome.alarms.get(sync.SYNC_ALARM).then((a) => { if (!a) chrome.alarms.create(sync.SYNC_ALARM, { periodInMinutes: 5, delayInMinutes: 1 }); }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => {
  setupMenus();
  chrome.alarms.create(KEEPALIVE, { periodInMinutes: 0.5 });
  boot();
});
chrome.runtime.onStartup.addListener(boot);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === KEEPALIVE) conn.wake();
  if (a.name === sync.SYNC_ALARM) sync.onTimer().catch(() => {});
});

state.load().then(updateBadge);
boot();
conn.start();
