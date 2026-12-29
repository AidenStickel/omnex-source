// The link to the Omnex desktop app. Two modes with the same JSON protocol:
//  - native (default): chrome.runtime.connectNative("com.omnex.bridge") starts `omnex.exe --chrome-host`.
//  - ws: ws://127.0.0.1:47319/ext, paired once with a 6-digit code, then `auth {token}`.
// Envelopes: req {id,type:"req",method,params}, res {id,type:"res",ok,result|error},
// event {type:"event",method,params}, and part {type:"part",id,seq,last,data} chunks that join into one message.

import { EXT_VERSION, uuid, errText, browserName, browserVersion } from './util.js';
import { getOne, setLocal, cacheOmnexSettings } from './store.js';
import { retryDelay, waitLeft, loadRetry, saveRetry, clearRetry } from './retry.js';

export const NATIVE_HOST = 'com.omnex.bridge';
export const WS_URL = 'ws://127.0.0.1:47319/ext';
const CALL_TIMEOUT = 60_000;
const HANDSHAKE_TIMEOUT = 10_000;
const PING_EVERY = 20_000;
const PART_MAX_BYTES = 64 * 1024 * 1024;

class Connection {
  constructor() {
    this.mode = 'native';
    this.state = 'off'; // off | connecting | pair | connected
    this.omnex = '';
    this.lastError = '';
    this.offline = ''; // the relay's own reason, from its omnex.offline event
    this.since = 0;
    this.port = null;
    this.ws = null;
    this.pending = new Map();
    this.parts = new Map();
    this.backoff = 1000;
    this.offlineSince = 0; // when Omnex was first unreachable (0 = reachable)
    this.retryTimer = null;
    this.gen = 0; // bumps on every (re)connect so stale callbacks are ignored
    this.started = false;
    this.onRequest = async () => { throw new Error('No handler.'); };
    this.onEvent = () => {};
    this.onStatus = () => {};
    this.onWelcome = () => {};
    setInterval(() => this.ping(), PING_EVERY);
  }

  get status() {
    return { state: this.state, mode: this.mode, omnex: this.omnex, lastError: this.lastError, since: this.since, connected: this.state === 'connected' };
  }

  setState(state, err) {
    this.state = state;
    if (err !== undefined) this.lastError = err;
    if (state === 'connected') { this.lastError = ''; this.offline = ''; this.since = Date.now(); }
    this.onStatus(this.status);
  }

  async start() {
    if (this.started) return;
    this.started = true;
    this.mode = (await getOne('mode')) === 'ws' ? 'ws' : 'native';
    this.connectWhenDue();
  }

  /** After a wake-up, keep the saved wait instead of trying Omnex again at once. */
  async connectWhenDue() {
    const saved = await loadRetry();
    if (saved) { this.offlineSince = saved.since || 0; this.backoff = saved.backoff || this.backoff; }
    const left = waitLeft(saved, Date.now());
    if (!left) return this.connect();
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.connect(); }, left);
  }

  /** Called by the keepalive alarm: reconnect if the link is down and no retry is queued. */
  wake() {
    if (!this.started) return this.start();
    if (this.state === 'off' && !this.retryTimer) this.connectWhenDue();
  }

  async setMode(mode) {
    this.mode = mode === 'ws' ? 'ws' : 'native';
    await setLocal({ mode: this.mode });
    this.reconnect();
  }

  reconnect() {
    this.backoff = 1000;
    this.offlineSince = 0;
    clearRetry();
    this.close('Reconnecting.');
    this.connect();
  }

  close(reason) {
    this.gen++;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const port = this.port;
    const ws = this.ws;
    this.port = null;
    this.ws = null;
    try { port?.disconnect(); } catch { /* already gone */ }
    try { ws?.close(1000, 'bye'); } catch { /* already gone */ }
    this.rejectAll(reason || 'Disconnected.');
  }

  connect() {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.port || this.ws) return;
    const gen = ++this.gen;
    this.setState('connecting');
    if (this.mode === 'ws') this.connectWs(gen);
    else this.connectNative(gen);
  }

  connectNative(gen) {
    let port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST);
    } catch (e) {
      return this.lost(gen, errText(e));
    }
    this.port = port;
    port.onMessage.addListener((m) => { if (gen === this.gen) this.receive(m); });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError?.message || 'Omnex closed the link.';
      if (gen !== this.gen) return;
      this.port = null;
      // 5.12 (BRW-25): the relay said why (Omnex closed); that beats the browser's "Native host has exited."
      const why = this.offline;
      this.offline = '';
      this.lost(gen, /not found/i.test(err) ? 'Omnex is not registered with this browser yet (open Omnex → Browser → Setup).' : (why || err));
    });
    this.handshake(gen);
  }

  connectWs(gen) {
    let ws;
    try {
      ws = new WebSocket(WS_URL);
    } catch (e) {
      return this.lost(gen, errText(e));
    }
    this.ws = ws;
    let opened = false;
    ws.onopen = () => { opened = true; if (gen === this.gen) this.handshake(gen); };
    ws.onmessage = (ev) => {
      if (gen !== this.gen) return;
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      this.receive(m);
    };
    ws.onerror = () => { /* onclose follows */ };
    ws.onclose = (ev) => {
      if (gen !== this.gen) return;
      this.ws = null;
      this.lost(gen, ev.reason || (opened ? 'Omnex closed the link.' : 'Omnex is not reachable on 127.0.0.1:47319. Is Omnex open?'));
    };
  }

  lost(gen, err) {
    if (gen !== this.gen) return;
    this.rejectAll(err);
    this.setState('off', err);
    clearTimeout(this.retryTimer);
    const now = Date.now();
    if (!this.offlineSince) this.offlineSince = now;
    const wait = retryDelay(now - this.offlineSince, this.backoff);
    this.backoff = Math.min(this.backoff * 2, 30_000);
    saveRetry({ since: this.offlineSince, backoff: this.backoff, next: now + wait });
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.connect(); }, wait);
  }

  rejectAll(reason) {
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error(reason)); }
    this.pending.clear();
    this.parts.clear();
  }

  async handshake(gen) {
    try {
      if (this.mode === 'ws') {
        const token = await getOne('wsToken');
        if (!token) {
          this.setState('pair', '');
          return;
        }
        try {
          await this.raw('auth', { token }, HANDSHAKE_TIMEOUT);
        } catch (e) {
          if (gen !== this.gen) return;
          await setLocal({ wsToken: '' });
          this.setState('pair', `Pair again: ${errText(e)}`);
          return;
        }
      }
      await this.hello(gen);
    } catch (e) {
      if (gen !== this.gen || this.state === 'off') return; // the link already dropped and a retry is queued
      this.lastError = errText(e);
      this.close(this.lastError);
      this.lost(this.gen, this.lastError);
    }
  }

  async hello(gen) {
    const res = await this.raw('hello', {
      version: EXT_VERSION,
      browser: browserName(),
      browserVersion: browserVersion(),
      mode: this.mode,
      extId: chrome.runtime.id,
    }, HANDSHAKE_TIMEOUT);
    if (gen !== this.gen) return;
    this.welcome(res || {});
  }

  welcome(w) {
    if (w.omnex) this.omnex = String(w.omnex);
    if (w.settings) cacheOmnexSettings(w.settings);
    this.backoff = 1000;
    this.offlineSince = 0;
    clearRetry();
    if (this.state !== 'connected') this.setState('connected');
    else this.onStatus(this.status);
    try { this.onWelcome(w); } catch { /* ignore */ }
  }

  /** WebSocket mode: send the 6-digit code from Omnex, keep the token, then say hello. */
  async pair(code) {
    if (this.mode !== 'ws') throw new Error('Pairing is only for WebSocket mode.');
    const clean = String(code || '').replace(/\D/g, '');
    if (clean.length !== 6) throw new Error('The code has 6 digits.');
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.reconnect();
      for (let i = 0; i < 50 && this.state !== 'pair'; i++) await new Promise((r) => setTimeout(r, 100));
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('Omnex is not reachable on 127.0.0.1:47319. Is Omnex open?');
    }
    const gen = this.gen;
    let res;
    try {
      res = await this.raw('pair', { code: clean }, 15_000);
    } catch (e) {
      this.setState('pair', errText(e));
      throw e;
    }
    if (!res || !res.token) { this.setState('pair', 'Omnex did not send a token.'); throw new Error('Omnex did not send a token.'); }
    await setLocal({ wsToken: String(res.token) });
    this.setState('connecting');
    await this.hello(gen);
    return { ok: true };
  }

  async unpair() {
    await setLocal({ wsToken: '' });
    this.reconnect();
  }

  send(obj) {
    if (this.port) { this.port.postMessage(obj); return; }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(obj)); return; }
    throw new Error('Omnex is not connected.');
  }

  /** A request that may go out before the handshake finished (hello, pair, auth). */
  raw(method, params, timeout = CALL_TIMEOUT) {
    return new Promise((resolve, reject) => {
      const id = uuid();
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Omnex did not answer ${method}.`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.send({ id, type: 'req', method, params: params || {} });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }

  /** A request to Omnex once connected. */
  call(method, params, timeout = CALL_TIMEOUT) {
    if (this.state !== 'connected') return Promise.reject(new Error(this.notConnectedText()));
    return this.raw(method, params, timeout);
  }

  notConnectedText() {
    if (this.state === 'pair') return 'Pair with Omnex first (Settings here, WebSocket, enter the code from Omnex → Browser → Setup).';
    return 'Omnex is not connected. Open Omnex on this PC.';
  }

  event(method, params) {
    try { this.send({ type: 'event', method, params: params || {} }); } catch { /* not connected */ }
  }

  ping() {
    if (this.state === 'connected') this.event('ping', { ts: Date.now() });
  }

  receive(m) {
    if (!m || typeof m !== 'object') return;
    switch (m.type) {
      case 'part': return this.joinPart(m);
      case 'res': {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        clearTimeout(p.timer);
        if (m.ok === false) p.reject(new Error(m.error || `${p.method} failed.`));
        else p.resolve(m.result);
        return;
      }
      case 'req': return this.serve(m);
      case 'event': {
        if (m.method === 'welcome') return this.welcome(m.params || {});
        if (m.method === 'ping') return this.event('pong', { ts: Date.now() });
        if (m.method === 'omnex.offline') {
          this.offline = String(m.params?.message || 'Open Omnex on this computer.');
          this.lastError = this.offline;
          this.onStatus(this.status);
          return undefined;
        }
        return this.onEvent(m.method, m.params || {});
      }
      default:
    }
  }

  /** Native messaging limits host messages to 1 MB, so Omnex splits big ones; join them back. */
  joinPart(m) {
    const key = String(m.id);
    let buf = this.parts.get(key);
    if (!buf) {
      buf = { chunks: [], bytes: 0, last: -1, at: Date.now() };
      this.parts.set(key, buf);
    }
    const seq = Number(m.seq) || 0;
    const data = typeof m.data === 'string' ? m.data : JSON.stringify(m.data ?? '');
    buf.chunks[seq] = data;
    buf.bytes += data.length;
    if (m.last) buf.last = seq;
    if (buf.bytes > PART_MAX_BYTES) { this.parts.delete(key); return; }
    for (const [k, b] of this.parts) if (Date.now() - b.at > 120_000) this.parts.delete(k);
    if (buf.last < 0) return;
    for (let i = 0; i <= buf.last; i++) if (typeof buf.chunks[i] !== 'string') return;
    this.parts.delete(key);
    let whole;
    try { whole = JSON.parse(buf.chunks.slice(0, buf.last + 1).join('')); } catch { return; }
    this.receive(whole);
  }

  async serve(m) {
    let reply;
    try {
      const result = await this.onRequest(m.method, m.params || {});
      reply = { id: m.id, type: 'res', ok: true, result: result === undefined ? {} : result };
    } catch (e) {
      reply = { id: m.id, type: 'res', ok: false, error: errText(e) };
    }
    try { this.send(reply); } catch { /* link dropped meanwhile */ }
  }
}

export const conn = new Connection();
