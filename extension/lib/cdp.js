// chrome.debugger (protocol 1.3): trusted clicks and typing, screenshots, page.eval, and per-tab
// console and network buffers (500 entries each). Detaches when a tab closes or after 10 idle minutes.

import { jpegSize, withTimeout, errText } from './util.js';

const VERSION = '1.3';
const CAP = 500;
const IDLE_MS = 10 * 60 * 1000;

const sessions = new Map(); // tabId -> { lastUse }
const buffers = new Map(); // tabId -> { console: [], network: [], byReq: Map }
const attaching = new Map(); // tabId -> Promise

function buf(tabId) {
  let b = buffers.get(tabId);
  if (!b) { b = { console: [], network: [], byReq: new Map() }; buffers.set(tabId, b); }
  return b;
}

function push(list, entry) {
  list.push(entry);
  if (list.length > CAP) return list.shift();
  return null;
}

export function isAttached(tabId) {
  return sessions.has(tabId);
}

/** Attach to the tab (once) and turn on the console and network feeds. */
export async function ensure(tabId) {
  if (sessions.has(tabId)) { sessions.get(tabId).lastUse = Date.now(); return; }
  if (attaching.has(tabId)) return attaching.get(tabId);
  const p = (async () => {
    try {
      await chrome.debugger.attach({ tabId }, VERSION);
    } catch (e) {
      const msg = errText(e);
      if (!/already attached/i.test(msg)) throw new Error(`Omnex can't control this tab: ${msg}`);
    }
    sessions.set(tabId, { lastUse: Date.now() });
    buf(tabId);
    const t = { tabId };
    await Promise.allSettled([
      chrome.debugger.sendCommand(t, 'Runtime.enable'),
      chrome.debugger.sendCommand(t, 'Log.enable'),
      chrome.debugger.sendCommand(t, 'Network.enable', {}),
      chrome.debugger.sendCommand(t, 'Page.enable'),
    ]);
  })();
  attaching.set(tabId, p);
  try { await p; } finally { attaching.delete(tabId); }
}

export async function send(tabId, method, params) {
  await ensure(tabId);
  sessions.get(tabId).lastUse = Date.now();
  return chrome.debugger.sendCommand({ tabId }, method, params || {});
}

export async function detach(tabId) {
  if (!sessions.has(tabId)) return;
  sessions.delete(tabId);
  try { await chrome.debugger.detach({ tabId }); } catch { /* gone already */ }
}

chrome.debugger.onDetach.addListener((src) => { if (src.tabId != null) sessions.delete(src.tabId); });

chrome.tabs.onRemoved.addListener((tabId) => {
  sessions.delete(tabId);
  buffers.delete(tabId);
});

setInterval(() => {
  const now = Date.now();
  for (const [tabId, s] of sessions) if (now - s.lastUse > IDLE_MS) detach(tabId);
}, 60_000);

const levelOf = (t) => ({ warning: 'warn', verbose: 'debug', assert: 'error', trace: 'debug', dir: 'log', table: 'log' }[t] || t || 'log');

function argText(a) {
  if (!a) return '';
  if ('value' in a) return typeof a.value === 'string' ? a.value : JSON.stringify(a.value);
  return a.unserializableValue || a.description || a.type || '';
}

chrome.debugger.onEvent.addListener((src, method, p) => {
  const tabId = src.tabId;
  if (tabId == null || !buffers.has(tabId)) return;
  const b = buffers.get(tabId);
  switch (method) {
    case 'Runtime.consoleAPICalled':
      push(b.console, {
        level: levelOf(p.type),
        text: (p.args || []).map(argText).join(' ').slice(0, 4000),
        ts: Math.round(p.timestamp) || Date.now(),
        url: p.stackTrace?.callFrames?.[0]?.url || '',
      });
      break;
    case 'Runtime.exceptionThrown': {
      const d = p.exceptionDetails || {};
      push(b.console, {
        level: 'error',
        text: String(d.exception?.description || d.text || 'Uncaught error').slice(0, 4000),
        ts: Math.round(p.timestamp) || Date.now(),
        url: d.url || '',
      });
      break;
    }
    case 'Log.entryAdded': {
      const e = p.entry || {};
      push(b.console, { level: levelOf(e.level), text: String(e.text || '').slice(0, 4000), ts: Math.round(e.timestamp) || Date.now(), url: e.url || '', source: e.source });
      break;
    }
    case 'Network.requestWillBeSent': {
      const entry = {
        method: p.request?.method || 'GET',
        url: String(p.request?.url || '').slice(0, 1000),
        status: 0,
        type: p.type || '',
        ts: p.wallTime ? Math.round(p.wallTime * 1000) : Date.now(),
      };
      const old = b.byReq.get(p.requestId);
      if (old && p.redirectResponse) old.status = p.redirectResponse.status;
      b.byReq.set(p.requestId, entry);
      const dropped = push(b.network, entry);
      if (dropped) for (const [k, v] of b.byReq) if (v === dropped) { b.byReq.delete(k); break; }
      break;
    }
    case 'Network.responseReceived': {
      const e = b.byReq.get(p.requestId);
      if (e) { e.status = p.response?.status || 0; if (p.type) e.type = p.type; }
      break;
    }
    case 'Network.loadingFailed': {
      const e = b.byReq.get(p.requestId);
      if (e) { e.error = p.canceled ? 'canceled' : (p.errorText || 'failed'); }
      break;
    }
    default:
  }
});

export function consoleSince(tabId, since) {
  const b = buffers.get(tabId);
  if (!b) return [];
  const s = Number(since) || 0;
  return b.console.filter((e) => e.ts > s);
}

export function networkSince(tabId, since) {
  const b = buffers.get(tabId);
  if (!b) return [];
  const s = Number(since) || 0;
  return b.network.filter((e) => e.ts > s).map((e) => ({ ...e }));
}

// ---- input ----

export async function mouseMove(tabId, x, y) {
  await send(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
}

export async function click(tabId, x, y) {
  await mouseMove(tabId, x, y);
  await send(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}

export async function insertText(tabId, text) {
  await send(tabId, 'Input.insertText', { text: String(text) });
}

const NAMED = {
  enter: ['Enter', 'Enter', 13, '\r'], return: ['Enter', 'Enter', 13, '\r'],
  tab: ['Tab', 'Tab', 9], escape: ['Escape', 'Escape', 27], esc: ['Escape', 'Escape', 27],
  backspace: ['Backspace', 'Backspace', 8], delete: ['Delete', 'Delete', 46], del: ['Delete', 'Delete', 46],
  space: [' ', 'Space', 32, ' '], arrowup: ['ArrowUp', 'ArrowUp', 38], up: ['ArrowUp', 'ArrowUp', 38],
  arrowdown: ['ArrowDown', 'ArrowDown', 40], down: ['ArrowDown', 'ArrowDown', 40],
  arrowleft: ['ArrowLeft', 'ArrowLeft', 37], left: ['ArrowLeft', 'ArrowLeft', 37],
  arrowright: ['ArrowRight', 'ArrowRight', 39], right: ['ArrowRight', 'ArrowRight', 39],
  home: ['Home', 'Home', 36], end: ['End', 'End', 35], pageup: ['PageUp', 'PageUp', 33], pagedown: ['PageDown', 'PageDown', 34],
  insert: ['Insert', 'Insert', 45],
};
for (let i = 1; i <= 12; i++) NAMED[`f${i}`] = [`F${i}`, `F${i}`, 111 + i];
const MODS = { alt: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, shift: 8 };
const MOD_KEYS = { 1: ['Alt', 'AltLeft', 18], 2: ['Control', 'ControlLeft', 17], 4: ['Meta', 'MetaLeft', 91], 8: ['Shift', 'ShiftLeft', 16] };

/** Presses a key or a combination such as "Enter", "Shift+Tab" or "Control+A". */
export async function pressKey(tabId, combo) {
  const parts = String(combo || '').split('+').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Which key?');
  let mods = 0;
  for (const m of parts.slice(0, -1)) {
    const bit = MODS[m.toLowerCase()];
    if (!bit) throw new Error(`Unknown modifier "${m}".`);
    mods |= bit;
  }
  const last = parts[parts.length - 1];
  let key; let code; let vk; let text;
  const named = NAMED[last.toLowerCase()];
  if (named) {
    [key, code, vk, text] = named;
  } else if (last.length === 1) {
    const ch = last;
    const up = ch.toUpperCase();
    key = (mods & 8) ? up : ch.toLowerCase();
    if (/[a-z]/i.test(ch)) { code = `Key${up}`; vk = up.charCodeAt(0); } else if (/\d/.test(ch)) { code = `Digit${ch}`; vk = ch.charCodeAt(0); } else { code = ''; vk = 0; }
    text = key;
  } else {
    throw new Error(`Unknown key "${last}".`);
  }
  if (mods & (1 | 2 | 4)) text = undefined; // shortcuts do not type text
  const down = [];
  for (const bit of [2, 1, 4, 8]) {
    if (mods & bit) {
      const [k, c, v] = MOD_KEYS[bit];
      down.push(bit);
      await send(tabId, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: c, windowsVirtualKeyCode: v, modifiers: mods });
    }
  }
  await send(tabId, 'Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods, text, unmodifiedText: text });
  await send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods });
  for (const bit of down.reverse()) {
    const [k, c, v] = MOD_KEYS[bit];
    await send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: c, windowsVirtualKeyCode: v, modifiers: 0 });
  }
}

// ---- screenshot and eval ----

export async function screenshot(tabId, quality = 70) {
  const r = await withTimeout(
    send(tabId, 'Page.captureScreenshot', { format: 'jpeg', quality, fromSurface: true }),
    12_000,
    'The screenshot timed out (the tab may be hidden or still loading).',
  );
  const { width, height } = jpegSize(r.data);
  return { jpeg: r.data, width, height };
}

export async function evaluate(tabId, code) {
  const r = await send(tabId, 'Runtime.evaluate', {
    expression: String(code || ''),
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
    replMode: true,
  });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error(String(d.exception?.description || d.text || 'The code threw an error.').slice(0, 2000));
  }
  const res = r.result || {};
  if ('value' in res) return { value: res.value };
  if (res.unserializableValue) return { value: res.unserializableValue };
  return { value: res.description ?? null, type: res.type };
}
