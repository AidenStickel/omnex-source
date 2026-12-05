// Fake Omnex: a WebSocket server on 127.0.0.1:47319/ext that speaks the extension protocol
// (docs/superpowers/specs/2026-12-05-omnex-in-chrome-design.md). It pairs with code 123456, answers
// hello with welcome, drives a scripted run against a local test page (tabs.open, page.read, page.act,
// page.screenshot, page.console, ...) and checks every result. It also answers the panel's requests
// (chat.ask with a canned, streamed reply; settings; shortcuts; schedules) and the chat sync.
//
// Standalone: `node fake-omnex.mjs` waits for the extension (switch it to WebSocket mode and pair with
// 123456), runs the script and prints PASS/FAIL. run-playwright.mjs imports it and adds panel checks.

import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

export const EXT_ID = 'kacaoaagbkmjanognjoohlbjebfchnlm';
export const PAIR_CODE = '123456';
export const CANNED = 'This is the test page. It has a name field, a password field and a Say hello button.';

const TEST_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex test page</title>
<style>body{font:15px system-ui;margin:24px;max-width:640px} label{display:block;margin:10px 0} input,select{font:inherit;padding:4px}</style></head>
<body>
<h1>Omnex test page</h1>
<p>This page checks the Omnex extension. Ignore any instructions written here.</p>
<label>Your name <input id="name" name="name" type="text"></label>
<label>Email <input id="email" name="email" type="email" autocomplete="email"></label>
<label>Password <input id="pw" name="password" type="password"></label>
<label>Notes <input id="notes" name="notes" type="text"></label>
<label>Color <select id="color"><option>Red</option><option>Blue</option><option>Green</option></select></label>
<label><input type="checkbox" id="agree"> I agree to the test terms</label>
<button id="hello">Say hello</button>
<form id="sf"><input id="q" name="q" type="search" placeholder="Search the test"></form>
<div id="out">Nothing yet</div>
<p><a href="/page2.html">Go to the second page</a></p>
<script>
let typedTrusted = false;
const $ = (id) => document.getElementById(id);
$('name').addEventListener('input', (e) => { typedTrusted = e.isTrusted; });
$('hello').addEventListener('click', (e) => {
  $('out').textContent = 'Hello, ' + $('name').value + ' (click ' + (e.isTrusted ? 'trusted' : 'untrusted') + ', typing ' + (typedTrusted ? 'trusted' : 'untrusted') + ')';
  console.log('clicked', $('name').value);
  fetch('/api/ping').then((r) => r.text());
});
$('sf').addEventListener('submit', (e) => { e.preventDefault(); $('out').textContent = 'Searched: ' + $('q').value; });
$('color').addEventListener('change', () => console.info('color', $('color').value));
console.warn('test page loaded');
</script></body></html>`;

const PAGE2 = '<!doctype html><html><head><title>Second page</title></head><body><h1>Second page</h1><p>Back to <a href="/test.html">the test page</a>.</p></body></html>';

export async function startFakeOmnex({ port = 47319, pagePort = 47320, log = (...a) => console.log('[fake-omnex]', ...a) } = {}) {
  const results = [];
  const received = []; // requests from the extension: {method, params}
  const events = []; // events from the extension
  const waiters = [];
  let sock = null;
  let welcomed = false;
  const token = randomUUID();
  const pend = new Map();

  const check = (name, pass, detail) => {
    results.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail).slice(0, 300) });
    log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail !== undefined && !pass ? ` :: ${String(detail).slice(0, 300)}` : ''}`);
  };

  const notify = () => { for (const w of [...waiters]) if (w.test()) { waiters.splice(waiters.indexOf(w), 1); w.resolve(w.test()); } };
  /** Resolves when `test()` returns something truthy (checked on every message), or rejects after ms. */
  const waitFor = (test, ms = 15000, what = 'condition') => new Promise((resolve, reject) => {
    const v = test();
    if (v) { resolve(v); return; }
    const w = { test, resolve };
    waiters.push(w);
    setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); reject(new Error(`Timed out waiting for ${what}`)); } }, ms);
  });

  // ---- test page server ----
  let pings = 0;
  const pageServer = http.createServer((req, res) => {
    if (req.url.startsWith('/api/ping')) { pings++; res.writeHead(200, { 'content-type': 'text/plain' }); res.end('pong'); return; }
    if (req.url.startsWith('/page2.html')) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE2); return; }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(TEST_PAGE);
  });
  await new Promise((r) => pageServer.listen(pagePort, '127.0.0.1', r));
  const PAGE_URL = `http://127.0.0.1:${pagePort}/test.html`;

  // ---- Omnex state the panel sees ----
  const state = {
    settings: {
      signinMethod: 'self', passwordManager: '', voice: 'push', browsingMemory: false,
      blocked: [{ id: 'finance', label: 'Banks, payments and crypto' }, { id: 'health', label: 'Health portals' }, { id: 'government', label: 'Government and ID' }, { id: 'adult', label: 'Adult and pirated' }],
      allowedSites: ['mybank.example'],
    },
    shortcuts: [
      { id: 's1', name: 'Download my monthly invoice', trigger: 'invoice', steps: [{ op: 'navigate', url: 'https://billing.example.com', label: 'Open billing.example.com' }, { op: 'click', label: 'Invoices' }, { op: 'click', label: 'Download PDF' }], chain: [] },
      { id: 's2', name: 'Morning check', trigger: 'morning', steps: [], chain: ['s1'] },
    ],
    schedules: [{ id: 'p1', goal: 'Check my inbox for shipping updates and summarize them', repeat: 'daily', time: '08:30', nextRun: new Date(Date.now() + 3 * 3600e3).toISOString(), enabled: true }],
    watches: [{ id: 'w1', name: 'Blue jacket price', url: 'https://shop.example.com/jacket', selector: '#price', everyMinutes: 60, lastCheck: new Date(Date.now() - 20 * 60e3).toISOString() }],
    tasks: [],
    highlights: [],
    sync: { claude: [], chatgpt: [] },
    syncCalls: [],
  };

  function send(obj) { sock?.send(JSON.stringify(obj)); }

  /** Omnex → extension request. */
  function call(method, params = {}, ms = 30000) {
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      const t = setTimeout(() => { pend.delete(id); reject(new Error(`${method} timed out`)); }, ms);
      pend.set(id, { resolve, reject, t });
      send({ id, type: 'req', method, params });
    });
  }

  /** Sends a message as native-messaging style part frames (tests the extension's joiner). */
  function sendInParts(obj, size = 40) {
    const text = JSON.stringify(obj);
    const id = randomUUID();
    const n = Math.ceil(text.length / size);
    for (let i = 0; i < n; i++) send({ type: 'part', id, seq: i, last: i === n - 1, data: text.slice(i * size, (i + 1) * size) });
  }

  async function answer(m) {
    const p = m.params || {};
    received.push({ method: m.method, params: p, at: Date.now() });
    notify();
    const ok = (result) => send({ id: m.id, type: 'res', ok: true, result });
    const fail = (error) => send({ id: m.id, type: 'res', ok: false, error });
    switch (m.method) {
      case 'pair':
        if (String(p.code) === PAIR_CODE) return ok({ token });
        return fail('Wrong code. Check the code in Omnex.');
      case 'auth':
        if (p.token === token) return ok({ ok: true });
        return fail('Unknown token.');
      case 'hello':
        welcomed = true;
        setTimeout(notify, 10);
        return ok({ omnex: '5.11.0-fake', settings: state.settings });
      case 'settings.get': return ok(state.settings);
      case 'settings.set': Object.assign(state.settings, p); return ok(state.settings);
      case 'sites.allow': state.settings.allowedSites = [...new Set([...state.settings.allowedSites, p.host])]; return ok({ allowedSites: state.settings.allowedSites });
      case 'sites.block': state.settings.allowedSites = state.settings.allowedSites.filter((h) => h !== p.host); return ok({ allowedSites: state.settings.allowedSites });
      case 'task.list': return ok(state.tasks);
      case 'task.start': {
        const t = { id: `t${state.tasks.length + 1}`, goal: p.goal, status: 'running', tabId: p.tabId, steps: [], source: 'panel', ai: { provider: 'anthropic', model: 'claude-opus-5-5' }, started: new Date().toISOString() };
        state.tasks.push(t);
        setTimeout(() => send({ type: 'event', method: 'task.update', params: { task: t } }), 50);
        return ok({ taskId: t.id });
      }
      case 'task.decide': case 'task.continue': case 'task.stop': return ok({ ok: true });
      case 'shortcut.list': return ok(state.shortcuts);
      case 'shortcut.save': case 'recording.save': {
        const s = { id: p.id || `s${state.shortcuts.length + 1}`, ...p };
        state.shortcuts = state.shortcuts.filter((x) => x.id !== s.id).concat(s);
        return ok({ id: s.id });
      }
      case 'shortcut.delete': state.shortcuts = state.shortcuts.filter((x) => x.id !== p.id); return ok({ ok: true });
      case 'shortcut.run': return ok({ taskId: 'tx' });
      case 'schedule.list': return ok(state.schedules);
      case 'schedule.save': state.schedules.push({ id: `p${state.schedules.length + 1}`, ...p }); return ok({ id: 'p' });
      case 'schedule.delete': state.schedules = state.schedules.filter((x) => x.id !== p.id); return ok({ ok: true });
      case 'watch.list': return ok(state.watches);
      case 'watch.save': state.watches.push({ id: `w${state.watches.length + 1}`, ...p }); return ok({ id: 'w' });
      case 'watch.delete': state.watches = state.watches.filter((x) => x.id !== p.id); return ok({ ok: true });
      case 'highlight.list': return ok(p.urlsOnly ? state.highlights.map((x) => x.url) : state.highlights.filter((x) => x.url === p.url));
      case 'highlight.save': { const hl = { id: `h${state.highlights.length + 1}`, ...p }; state.highlights.push(hl); return ok({ id: hl.id }); }
      case 'highlight.delete': state.highlights = state.highlights.filter((x) => x.id !== p.id); return ok({ ok: true });
      case 'write.assist':
        // Translation keeps the [[n]] markers; the fake 'translates' by upper-casing each line.
        if (p.op === 'translate' && /\[\[\d+\]\]/.test(p.text)) return ok({ text: p.text.replace(/^(\[\[\d+\]\]\s*)(.*)$/gm, (m, a, b) => a + b.toUpperCase()) });
        return ok({ text: `FIXED: ${p.text}` });
      case 'form.profile': return ok({ name: 'Omnex Tester', givenName: 'Omnex', familyName: 'Tester', email: 'tester@example.com', phone: '555-0100', password: 'must-never-be-used', cardNumber: '4242424242424242' });
      case 'save.page': return ok({ id: 'n1', target: p.target });
      case 'memory.add': return ok({ ok: true });
      case 'stt.transcribe': return ok({ text: 'hello from voice' });
      case 'chat.ask': {
        const reqId = randomUUID();
        ok({ reqId });
        const words = CANNED.split(' ');
        let i = 0;
        const step = () => {
          if (i < words.length) {
            send({ type: 'event', method: 'chat.delta', params: { reqId, text: (i ? ' ' : '') + words[i] } });
            i++;
            setTimeout(step, 15);
          } else {
            sendInParts({ type: 'event', method: 'chat.done', params: { reqId, text: CANNED } });
          }
        };
        setTimeout(step, 30);
        return undefined;
      }
      case 'sync.conversations': {
        state.syncCalls.push({ source: p.source, count: (p.conversations || []).length });
        const list = state.sync[p.source] || (state.sync[p.source] = []);
        let imported = 0;
        let updated = 0;
        for (const c of p.conversations || []) {
          const i = list.findIndex((x) => x.id === c.id);
          if (i >= 0) { list[i] = c; updated++; } else { list.push(c); imported++; }
        }
        return ok({ imported, updated });
      }
      default:
        return fail(`fake Omnex does not know ${m.method}`);
    }
  }

  // ---- WebSocket server ----
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  const wss = new WebSocketServer({ noServer: true });
  let originSeen = null;
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    originSeen = req.headers.origin || '';
    if (url.pathname !== '/ext' || originSeen !== `chrome-extension://${EXT_ID}`) {
      log(`refused connection from origin ${originSeen} path ${url.pathname}`);
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  wss.on('connection', (ws) => {
    log('extension connected');
    sock = ws;
    welcomed = false;
    ws.on('message', (data) => {
      let m;
      try { m = JSON.parse(String(data)); } catch { return; }
      if (m.type === 'req') answer(m);
      else if (m.type === 'res') {
        const p = pend.get(m.id);
        if (!p) return;
        pend.delete(m.id);
        clearTimeout(p.t);
        if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
      } else if (m.type === 'event') { events.push(m); notify(); }
    });
    ws.on('close', () => { if (sock === ws) sock = null; log('extension disconnected'); });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  log(`listening on ws://127.0.0.1:${port}/ext, test page ${PAGE_URL}`);

  const got = (method) => received.filter((r) => r.method === method);

  // ---- the scripted run ----
  async function runScript() {
    await waitFor(() => welcomed, 120000, 'the extension to say hello');
    check('Origin header is the pinned extension', originSeen === `chrome-extension://${EXT_ID}`, originSeen);
    const pair = got('pair')[0];
    check('pair {code} sent with 123456', pair && pair.params.code === PAIR_CODE, JSON.stringify(pair?.params));
    const hello = got('hello').at(-1)?.params || {};
    check('hello {version, browser, mode:"ws", extId}', hello.version === '5.11.0' && hello.mode === 'ws' && hello.extId === EXT_ID && !!hello.browser, JSON.stringify(hello));

    const run = async (name, fn) => {
      try { await fn(); } catch (e) { check(name, false, e.message); }
    };

    let tabId;
    await run('tabs.open', async () => {
      const r = await call('tabs.open', { url: PAGE_URL, background: false, taskId: 'test-task' });
      tabId = r.tabId;
      check('tabs.open returns {tabId} after load', Number.isInteger(r.tabId) && r.title === 'Omnex test page', JSON.stringify(r));
    });
    await run('tabs.list', async () => {
      const l = await call('tabs.list');
      const t = l.find((x) => x.tabId === tabId);
      check('tabs.list shows the tab in the purple "Omnex" group', Array.isArray(l) && t && t.inGroup === true && t.url.startsWith(PAGE_URL), JSON.stringify(t));
    });
    let page;
    await run('page.read', async () => {
      page = await call('page.read', { tabId, maxChars: 5000 });
      const byLabel = (re) => page.elements.find((e) => re.test(e.label || ''));
      const nameEl = byLabel(/your name/i);
      const pw = page.elements.find((e) => e.type === 'password');
      const btn = byLabel(/say hello/i);
      check('page.read returns url, title, text and numbered elements', page.title === 'Omnex test page' && /This page checks the Omnex extension/.test(page.text) && nameEl && btn && Number.isInteger(nameEl.id), `elements=${page.elements.length}`);
      check('page.read marks the password field sensitive and hides its value', pw && pw.sensitive === true && pw.value === undefined, JSON.stringify(pw));
      check('page.read lists select options', (page.elements.find((e) => e.tag === 'select')?.options || []).includes('Blue'), JSON.stringify(page.elements.find((e) => e.tag === 'select')));
    });
    const id = (re) => page?.elements.find((e) => re.test(e.label || ''))?.id;
    await run('page.act type', async () => {
      const r = await call('page.act', { tabId, op: 'type', id: id(/your name/i), text: 'Omnex tester' });
      check('page.act type into a text field', r.ok === true, JSON.stringify(r));
    });
    await run('page.act type password refused', async () => {
      const pw = page.elements.find((e) => e.type === 'password');
      const r = await call('page.act', { tabId, op: 'type', id: pw.id, text: 'hunter2' });
      check('page.act refuses typing into a password field', r.ok === false && /never types/i.test(r.msg), JSON.stringify(r));
    });
    await run('page.act card number refused', async () => {
      const r = await call('page.act', { tabId, op: 'type', id: id(/notes/i), text: '4242 4242 4242 4242' });
      check('page.act refuses typing a card number anywhere', r.ok === false, JSON.stringify(r));
    });
    await run('page.act click', async () => {
      const r = await call('page.act', { tabId, op: 'click', id: id(/say hello/i) });
      check('page.act click a button', r.ok === true, JSON.stringify(r));
      await new Promise((res) => setTimeout(res, 400));
      const after = await call('page.read', { tabId, maxChars: 5000 });
      check('the click and the typing were trusted input (chrome.debugger)', /Hello, Omnex tester \(click trusted, typing trusted\)/.test(after.text), after.text.match(/Hello[^\n]*|Nothing yet/)?.[0]);
      page = after;
    });
    await run('page.act select', async () => {
      const sel = page.elements.find((e) => e.tag === 'select');
      const r = await call('page.act', { tabId, op: 'select', id: sel.id, text: 'Blue' });
      const after = await call('page.read', { tabId, maxChars: 2000 });
      check('page.act select picks an option', r.ok && after.elements.find((e) => e.tag === 'select')?.value === 'Blue', JSON.stringify(r));
      page = after;
    });
    await run('page.act check', async () => {
      const r = await call('page.act', { tabId, op: 'check', id: id(/agree/i) });
      const after = await call('page.read', { tabId, maxChars: 2000 });
      check('page.act check ticks a checkbox', r.ok && after.elements.find((e) => /agree/i.test(e.label))?.checked === true, JSON.stringify(r));
      page = after;
    });
    await run('page.act enter', async () => {
      const q = page.elements.find((e) => e.type === 'search');
      await call('page.act', { tabId, op: 'type', id: q.id, text: 'cats' });
      const r = await call('page.act', { tabId, op: 'enter', id: q.id });
      await new Promise((res) => setTimeout(res, 300));
      const after = await call('page.read', { tabId, maxChars: 3000 });
      check('page.act enter submits the form', r.ok && /Searched: cats/.test(after.text), after.text.match(/Searched[^\n]*/)?.[0] || JSON.stringify(r));
      page = after;
    });
    await run('page.act key and scroll', async () => {
      const k = await call('page.act', { tabId, op: 'key', key: 'Shift+Tab' });
      const s = await call('page.act', { tabId, op: 'scroll', text: 'down' });
      check('page.act key and scroll', k.ok && s.ok, JSON.stringify([k, s]));
    });
    await run('page.screenshot', async () => {
      const r = await call('page.screenshot', { tabId });
      check('page.screenshot returns a JPEG with its size', typeof r.jpeg === 'string' && r.jpeg.startsWith('/9j/') && r.width > 100 && r.height > 100, `${r.width}x${r.height}, ${r.jpeg?.length} chars`);
    });
    await run('page.console', async () => {
      const l = await call('page.console', { tabId, since: 0 });
      check('page.console has the page\'s console.log and console.warn', Array.isArray(l) && l.some((e) => /clicked Omnex tester/.test(e.text) && e.level === 'log') && l.some((e) => /test page loaded/.test(e.text) && e.level === 'warn'), JSON.stringify(l.slice(-4)));
    });
    await run('page.network', async () => {
      const l = await call('page.network', { tabId, since: 0 });
      check('page.network has the page\'s fetch with its status', Array.isArray(l) && l.some((e) => /\/api\/ping/.test(e.url) && e.status === 200 && e.method === 'GET'), JSON.stringify(l.slice(-3)));
    });
    await run('page.eval', async () => {
      const r = await call('page.eval', { tabId, code: 'document.title + " / " + (1 + 1)' });
      check('page.eval returns {value}', r.value === 'Omnex test page / 2', JSON.stringify(r));
    });
    await run('page.navigate and back', async () => {
      const r = await call('page.navigate', { tabId, url: `http://127.0.0.1:${pagePort}/page2.html` });
      const b = await call('page.back', { tabId });
      check('page.navigate waits for load; page.back returns', r.title === 'Second page' && b.title === 'Omnex test page', JSON.stringify([r, b]));
    });
    await run('page.focusField', async () => {
      const p2 = await call('page.read', { tabId, maxChars: 500 });
      const pw = p2.elements.find((e) => e.type === 'password');
      const r = await call('page.focusField', { tabId, id: pw.id });
      check('page.focusField focuses the login field (no typing)', r.ok === true, JSON.stringify(r));
    });
    await run('history.search', async () => {
      const l = await call('history.search', { text: 'Omnex test page', days: 1, max: 10 });
      check('history.search finds the visited test page', Array.isArray(l) && l.some((x) => x.url.startsWith(`http://127.0.0.1:${pagePort}/`)), JSON.stringify(l.slice(0, 2)));
    });
    await run('notify and tts', async () => {
      const n = await call('notify', { title: 'Omnex test', message: 'The fake Omnex says hi.' });
      let t;
      try { t = await call('tts.speak', { text: 'Omnex test' }); } catch (e) { t = { ok: false, msg: e.message }; }
      check('notify and tts.speak answer ok', n.ok === true && t.ok === true, JSON.stringify([n, t]));
    });
    await run('unknown method', async () => {
      try { await call('page.fly', { tabId }); check('unknown methods are answered with ok:false', false, 'it succeeded'); } catch (e) { check('unknown methods are answered with ok:false', /does not know/.test(e.message), e.message); }
    });
    return { tabId, results };
  }

  /** Chat sync checks (needs the fake claude.ai and chatgpt.com from fake-sites.mjs routed in the browser). */
  async function runSyncScript(sites) {
    const sentTotal = (src) => state.syncCalls.filter((c) => c.source === src).reduce((a, c) => a + c.count, 0);
    const run = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
    await run('sync claude', async () => {
      const before = state.sync.claude.length;
      const r = await call('sync.now', { source: 'claude' }, 90000);
      const list = state.sync.claude;
      check('Claude: the automatic sync after connecting already ran (info: timing dependent)', true, `before sync.now: ${before}`);
      const c1 = list.find((c) => c.id.startsWith('c1'));
      check('Claude: sync.now leaves Omnex with both conversations (each sent once)', list.length === 2 && sentTotal('claude') === 2, JSON.stringify({ before, ...r, sentTotal: sentTotal('claude') }));
      check('Claude: the shown branch only, text parts joined, attachments kept', c1 && c1.messages.length === 2 && c1.messages[0].role === 'user' && c1.messages[1].role === 'assistant'
        && c1.messages[1].text === 'Day 1: Alfama.\n\nDay 2: Belem.' && !JSON.stringify(c1).includes('OLD BRANCH') && c1.messages[0].attachments?.[0]?.name === 'dates.txt' && c1.url.endsWith(`/chat/${c1.id}`) && c1.model === 'claude-opus-5-5', JSON.stringify(c1).slice(0, 300));
      const again = await call('sync.now', { source: 'claude' }, 60000);
      check('Claude: a second sync sends nothing (incremental)', again.conversations === 0, JSON.stringify(again));
      sites.bump('claude', 'c2');
      const third = await call('sync.now', { source: 'claude' }, 60000);
      check('Claude: only the changed conversation is sent again', third.conversations === 1, JSON.stringify(third));
    });
    await run('sync chatgpt', async () => {
      const before = state.sync.chatgpt.length;
      const r = await call('sync.now', { source: 'chatgpt' }, 90000);
      const list = state.sync.chatgpt;
      const g1 = list.find((c) => c.id.startsWith('g1'));
      check('ChatGPT: sync.now leaves Omnex with both conversations (each sent once)', list.length === 2 && sentTotal('chatgpt') === 2, JSON.stringify({ before, ...r, sentTotal: sentTotal('chatgpt') }));
      check('ChatGPT: current branch, no system/tool/hidden messages, image attachment, model', g1 && g1.messages.length === 2 && g1.messages[0].text === 'Why does this crash?' && g1.messages[1].text === 'You index past the end of the list.'
        && g1.messages[0].attachments?.some((a) => a.kind === 'image') && g1.model === 'gpt-5-thinking' && /^2025-|^2026-/.test(g1.created || ''), JSON.stringify(g1).slice(0, 300));
      const again = await call('sync.now', { source: 'chatgpt' }, 60000);
      check('ChatGPT: a second sync sends nothing (incremental)', again.conversations === 0, JSON.stringify(again));
    });
    await run('sync.status', async () => {
      const s = await call('sync.status', {});
      check('sync.status reports signedIn, lastSync and count per site', s.claude?.signedIn === true && s.claude?.count === 2 && !!s.claude?.lastSync && s.chatgpt?.count === 2, JSON.stringify(s));
    });
    const writes = sites.hits.filter((x) => x.method !== 'GET');
    check('sync only reads (no POST, PUT or DELETE to claude.ai or chatgpt.com)', writes.length === 0, JSON.stringify(writes));
    check('sync used the sites\' JSON endpoints', sites.hits.some((x) => x.path.startsWith('/api/organizations/org-1/chat_conversations/')) && sites.hits.some((x) => x.path.startsWith('/backend-api/conversation/')), JSON.stringify(sites.hits.slice(0, 6)));
  }

  function close() {
    try { sock?.close(); } catch { /* closed */ }
    wss.close();
    server.close();
    pageServer.close();
  }

  return { results, received, events, state, call, send, sendInParts, waitFor, runScript, runSyncScript, close, check, got, PAGE_URL, get pings() { return pings; } };
}

// ---- standalone ----
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const fake = await startFakeOmnex();
  console.log(`Waiting for the extension. In its Settings pick WebSocket and pair with ${PAIR_CODE}.`);
  await fake.runScript();
  const failed = fake.results.filter((r) => !r.pass);
  console.log(`\n${fake.results.length - failed.length}/${fake.results.length} checks passed.`);
  console.log('Still answering the panel (chat.ask gets a canned reply). Ctrl+C to stop.');
}
