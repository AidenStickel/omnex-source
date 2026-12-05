// Loads the unpacked extension into Edge (or Chrome) with Playwright, pairs it with the fake Omnex
// over WebSocket through the side panel's own Settings, runs the fake Omnex's scripted checks, then
// checks the panel (chat reply, purchase approval, fill form, recorder) and the Claude/ChatGPT sync
// against fake sites. Screenshots of every panel view go to test/out/.
//
//   node test/run-playwright.mjs            (Edge, headless)
//   BROWSER_CHANNEL=chrome HEADED=1 node test/run-playwright.mjs
//   PLAYWRIGHT_CORE=<path to playwright-core>  if it is not at the default path below

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startFakeOmnex, EXT_ID, PAIR_CODE, CANNED } from './fake-omnex.mjs';
import { makeSites } from './fake-sites.mjs';

const PW = process.env.PLAYWRIGHT_CORE || 'C:/Users/Aiden/AppData/Local/Temp/claude/e6d89baa0e906ed4/fd153f1d-e438-4e98-98fa-86ac8668d216/scratchpad/node_modules/playwright-core';
const require = createRequire(import.meta.url);
const { chromium } = require(PW);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(HERE, '..');
const OUT = path.join(HERE, 'out');
const TMP = path.join(process.env.TEMP || process.env.TMPDIR || '/tmp', 'claude');
const USER_DATA = path.join(TMP, `omnex-ext-test-${Date.now()}`);
const CHANNEL = process.env.BROWSER_CHANNEL || 'msedge';
const HEADED = !!process.env.HEADED;

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fake = await startFakeOmnex();
const sites = makeSites();
const { check } = fake;

let context;
let exitCode = 1;
try {
  context = await chromium.launchPersistentContext(USER_DATA, {
    channel: CHANNEL,
    headless: !HEADED,
    viewport: { width: 1200, height: 860 },
    ignoreDefaultArgs: ['--disable-extensions', '--disable-component-extensions-with-background-pages'],
    args: [
      `--disable-extensions-except=${EXT_DIR}`,
      `--load-extension=${EXT_DIR}`,
      '--enable-unsafe-extension-debugging',
      '--no-first-run',
      '--no-default-browser-check',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
    ],
  });

  // Is the extension running? Branded browsers may ignore --load-extension; then try the CDP way.
  const isOurs = (w) => w.url().startsWith(`chrome-extension://${EXT_ID}/`);
  const findSw = () => context.serviceWorkers().find(isOurs);
  let sw = findSw() || await context.waitForEvent('serviceworker', { predicate: isOurs, timeout: 8000 }).catch(() => null);
  let loadedBy = '--load-extension';
  let cdpId = null;
  if (!sw || !sw.url().includes(EXT_ID)) {
    const browser = context.browser();
    if (browser) {
      try {
        const s = await browser.newBrowserCDPSession();
        const r = await s.send('Extensions.loadUnpacked', { path: EXT_DIR });
        cdpId = r.id;
        loadedBy = `CDP Extensions.loadUnpacked (${r.id})`;
      } catch (e) { console.log('CDP load failed:', e.message); }
    }
    sw = findSw() || await context.waitForEvent('serviceworker', { predicate: isOurs, timeout: 8000 }).catch(() => null);
  }
  const loaded = (sw && sw.url() === `chrome-extension://${EXT_ID}/sw.js`) || cdpId === EXT_ID;
  check(`extension loads with the pinned ID ${EXT_ID} (${CHANNEL}, ${loadedBy})`, loaded, sw?.url() || cdpId || 'no service worker');
  if (!loaded) throw new Error(`${CHANNEL} did not load the unpacked extension.`);

  await context.route(/^https:\/\/(claude\.ai|chatgpt\.com|chat\.openai\.com|mail\.google\.com)\//, (route) => sites.handle(route));

  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 860 });
  const panelErrors = [];
  panel.on('pageerror', (e) => panelErrors.push(e.message));
  panel.on('console', (m) => { if (m.type() === 'error') panelErrors.push(m.text()); });
  await panel.goto(`chrome-extension://${EXT_ID}/sidepanel.html`);
  await panel.waitForSelector('.nav button');
  // Test only: open (not closed) shadow root for the on-page UI so Playwright can click it.
  await panel.evaluate(() => chrome.storage.local.set({ testOpenShadow: true }));
  const shot = async (name, page = panel) => { await sleep(250); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); };
  await shot('01-chat-not-connected');

  // Pair through the panel: Settings, WebSocket, code, Pair.
  await panel.click('nav button[title="Settings"]');
  await panel.click('.seg button:has-text("WebSocket")');
  await panel.waitForSelector('input[data-keep="pair"]', { timeout: 15000 });
  await shot('02-settings-pairing');
  await panel.fill('input[data-keep="pair"]', PAIR_CODE);
  await panel.click('.card button.btn.pri:has-text("Pair")');

  await fake.runScript();
  const testTab = (await fake.call('tabs.list')).find((t) => t.url.startsWith(fake.PAGE_URL));
  const testPage = context.pages().find((p) => p.url().startsWith(fake.PAGE_URL));

  // ---- panel: chat with a streamed reply (chat.done arrives as part frames) ----
  await panel.bringToFront();
  await panel.click('nav button[title="Chat"]');
  await panel.waitForFunction(() => document.querySelector('.scope span')?.textContent.includes('Omnex test page'), null, { timeout: 5000 }).catch(() => {});
  await panel.fill('.composer textarea', 'What is on this page?');
  await panel.keyboard.press('Enter');
  try {
    await panel.waitForFunction((t) => [...document.querySelectorAll('.msg.a .md')].some((e) => e.textContent.includes(t)) && document.querySelector('.msg.a .mtools'), CANNED, { timeout: 15000 });
    const ask = fake.got('chat.ask').at(-1)?.params;
    check('panel chat.ask {text, tabIds, tool} uses the page being viewed', ask && ask.text === 'What is on this page?' && ask.tool === 'ask' && ask.tabIds?.includes(testTab?.tabId), JSON.stringify(ask));
    check('panel shows the streamed reply; chat.done in part frames is joined', true);
  } catch (e) { check('panel shows the streamed reply; chat.done in part frames is joined', false, e.message); }
  await shot('03-chat-reply');

  // ---- panel: push-to-talk (fake microphone) -> 16 kHz mono WAV -> stt.transcribe -> chat ----
  try {
    await panel.waitForSelector('.mic:not(.hidden)', { timeout: 3000 });
    const box = await panel.locator('.mic').boundingBox();
    await panel.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await panel.mouse.down();
    await sleep(1500);
    await panel.mouse.up();
    const st = await fake.waitFor(() => fake.got('stt.transcribe').at(-1), 10000, 'stt.transcribe');
    const buf = Buffer.from(st.params.audio, 'base64');
    const header = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE' && buf.readUInt16LE(20) === 1
      && buf.readUInt16LE(22) === 1 && buf.readUInt32LE(24) === 16000 && buf.readUInt16LE(34) === 16;
    const secs = (buf.length - 44) / 32000;
    check('Push-to-talk sends stt.transcribe {audio: 16 kHz mono 16-bit WAV, mime: "audio/wav"}', st.params.mime === 'audio/wav' && header && secs > 0.8 && secs < 3, `${buf.length} bytes, ${secs.toFixed(2)} s`);
    const askV = await fake.waitFor(() => fake.got('chat.ask').find((r) => r.params.text === 'hello from voice'), 5000, 'chat.ask from voice').catch(() => null);
    check('The transcript goes to chat as the question', !!askV);
  } catch (e) { check('Push-to-talk sends stt.transcribe {audio: 16 kHz mono 16-bit WAV, mime: "audio/wav"}', false, e.message.split('\n')[0]); }

  // ---- panel: a purchase waiting for the owner's OK ----
  const shotB64 = (await fake.call('page.screenshot', { tabId: testTab.tabId })).jpeg;
  fake.send({ type: 'event', method: 'task.update', params: { task: {
    id: 'tb', goal: 'Buy the blue jacket in size M', status: 'waiting', tabId: testTab.tabId, source: 'chat',
    ai: { provider: 'anthropic', model: 'claude-opus-5-5' }, started: new Date().toISOString(),
    pending: { kind: 'buy', item: 'Blue jacket, size M', total: '$89.00', cardLast4: '4242', site: 'https://shop.example.com' },
    steps: [
      { n: 1, action: 'go', text: 'https://shop.example.com/jacket', ok: true, msg: 'Opened the product page.' },
      { n: 2, action: 'click', text: 'Size M', thought: 'Pick the size the person asked for.', ok: true, msg: 'Clicked Size M.', shot: shotB64 },
      { n: 3, action: 'buy', text: 'Place order', thought: 'Ready to buy; waiting for the OK.', ok: true },
    ],
  } } });
  fake.send({ type: 'event', method: 'task.update', params: { task: {
    id: 'tr', goal: 'Find three reviews of the jacket and summarize them', status: 'running', tabId: testTab.tabId, source: 'phone',
    ai: { provider: 'openai', model: 'gpt-5' }, started: new Date().toISOString(), steps: [{ n: 1, action: 'newtab', text: 'reviews', ok: true, msg: 'Opened a search.' }],
  } } });
  await panel.click('nav button[title="Tasks"]');
  try {
    await panel.waitForSelector('text=ending in 4242', { timeout: 5000 });
    check('Tasks shows the purchase card with item, total and card last four', await panel.isVisible('text=Blue jacket, size M') && await panel.isVisible('text=$89.00'));
  } catch (e) { check('Tasks shows the purchase card with item, total and card last four', false, e.message); }
  await shot('04-tasks-approval');
  await panel.click('.approve button:has-text("Buy")');
  try {
    const d = await fake.waitFor(() => fake.got('task.decide').find((r) => r.params.taskId === 'tb'), 5000, 'task.decide');
    check('Buy sends task.decide {taskId, allow:true}', d.params.allow === true, JSON.stringify(d.params));
  } catch (e) { check('Buy sends task.decide {taskId, allow:true}', false, e.message); }

  // ---- panel: fill a form from the Omnex profile ----
  await panel.click('nav button[title="Chat"]');
  await panel.click('.tools .chip:has-text("Fill form")');
  await sleep(800);
  const vals = await testPage.evaluate(() => ({ email: document.getElementById('email').value, pw: document.getElementById('pw').value, name: document.getElementById('name').value }));
  check('Fill form fills empty fields from form.profile, never the password', vals.email === 'tester@example.com' && vals.pw === '' && vals.name === 'Omnex tester', JSON.stringify(vals));

  // ---- panel: record a shortcut ----
  await panel.click('nav button[title="Shortcuts"]');
  await panel.waitForSelector('text=Download my monthly invoice', { timeout: 5000 }).catch(() => {});
  await shot('05-shortcuts');
  await panel.click('.card button:has-text("Record")');
  await panel.waitForSelector('.recbox', { timeout: 5000 });
  await testPage.click('#hello');
  await testPage.fill('#notes', 'remember the milk');
  await testPage.fill('#pw', 'secret-pass');
  await testPage.click('h1');
  await testPage.selectOption('#color', 'Green');
  await panel.waitForFunction(() => document.querySelectorAll('.recbox .stl li').length >= 5, null, { timeout: 8000 }).catch(() => {});
  await shot('06-recording');
  await panel.click('.recbox button:has-text("Stop")');
  await panel.waitForSelector('text=New shortcut', { timeout: 5000 });
  await panel.fill('.card input.in >> nth=0', 'Say hello on the test page');
  await shot('07-shortcut-editor');
  await panel.click('.card button:has-text("Save")');
  try {
    const rs = await fake.waitFor(() => fake.got('recording.save').at(-1), 5000, 'recording.save');
    const steps = rs.params.steps || [];
    const json = JSON.stringify(steps);
    check('recording.save {name, steps}: labelled click, typing, masked password, select', rs.params.name === 'Say hello on the test page'
      && steps.some((s) => s.op === 'click' && /say hello/i.test(s.label))
      && steps.some((s) => s.op === 'type' && s.text === 'remember the milk')
      && steps.some((s) => s.op === 'type' && s.masked === true && !s.text)
      && steps.some((s) => s.op === 'select' && s.text === 'Green')
      && !json.includes('secret-pass') && !/"x":|"y":/.test(json), json.slice(0, 400));
  } catch (e) { check('recording.save {name, steps}: labelled click, typing, masked password, select', false, e.message); }

  // ---- on-page helpers: writing toolbar, highlights, "/" commands, translate in place, picker, save ----
  const onPage = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message.split('\n')[0]); } };
  await testPage.bringToFront();
  await onPage('Writing toolbar: Fix on page text shows the result', async () => {
    await testPage.click('p >> nth=0', { clickCount: 3 });
    await testPage.waitForSelector('omnex-ui .bar', { timeout: 4000 });
    await shot('13-page-toolbar', testPage);
    await testPage.click('omnex-ui .bar button:has-text("Fix")');
    await testPage.waitForSelector('omnex-ui .pop.result .out', { timeout: 5000 });
    const out = await testPage.textContent('omnex-ui .pop.result .out');
    const wa = fake.got('write.assist').at(-1)?.params;
    check('Writing toolbar: Fix on page text shows the result', out.startsWith('FIXED: This page checks') && wa?.op === 'fix', out);
    await testPage.mouse.click(5, 400);
  });
  await onPage('Writing toolbar: Rewrite replaces the selection in a text field', async () => {
    await testPage.fill('#notes', 'teh cat sat');
    await testPage.click('#notes', { clickCount: 3 });
    await testPage.waitForSelector('omnex-ui .bar', { timeout: 4000 });
    await testPage.click('omnex-ui .bar button:has-text("Rewrite")');
    await testPage.waitForFunction(() => document.getElementById('notes').value.startsWith('FIXED:'), null, { timeout: 5000 });
    check('Writing toolbar: Rewrite replaces the selection in a text field', (await testPage.inputValue('#notes')) === 'FIXED: teh cat sat', await testPage.inputValue('#notes'));
  });
  await onPage('Highlight saves with a note and comes back after a reload', async () => {
    await testPage.click('h1', { clickCount: 3 });
    await testPage.waitForSelector('omnex-ui .bar', { timeout: 4000 });
    await testPage.click('omnex-ui .bar button:has-text("Highlight")');
    await testPage.fill('omnex-ui .bar input', 'Title of the test');
    await testPage.press('omnex-ui .bar input', 'Enter');
    await testPage.waitForSelector('mark.omnex-hl', { timeout: 5000 });
    await shot('14-page-highlight', testPage);
    const hs = fake.got('highlight.save').at(-1)?.params;
    await testPage.reload();
    const back = await testPage.waitForSelector('mark.omnex-hl', { timeout: 8000 }).then(() => true).catch(() => false);
    check('Highlight saves {url, text, note, color, anchor} and comes back after a reload', hs && hs.text.trim() === 'Omnex test page' && hs.note === 'Title of the test' && hs.url === fake.PAGE_URL && typeof hs.anchor?.suffix === 'string' && back, JSON.stringify(hs));
  });
  await onPage('"/" commands list shortcuts and writing actions, and run Fix', async () => {
    await testPage.fill('#notes', '');
    await testPage.click('#notes');
    await testPage.keyboard.type('hello wrold /');
    await testPage.waitForSelector('omnex-ui .menu', { timeout: 4000 });
    await shot('15-page-slash', testPage);
    const menu = await testPage.textContent('omnex-ui .menu');
    await testPage.keyboard.type('fix');
    await testPage.keyboard.press('Enter');
    await testPage.waitForFunction(() => document.getElementById('notes').value.startsWith('FIXED:'), null, { timeout: 5000 });
    const v = await testPage.inputValue('#notes');
    check('"/" commands list shortcuts and writing actions, and run Fix', /Download my monthly invoice/.test(menu) && /Fix writing/.test(menu) && v.trim() === 'FIXED: hello wrold', `${menu} | ${v}`);
  });
  await onPage('Translate on the page and show the original', async () => {
    await panel.bringToFront();
    await panel.click('nav button[title="Chat"]');
    await panel.click('.tools .chip:has-text("Translate")');
    await panel.fill('.mini input.in', 'German');
    await panel.click('.mini button:has-text("On the page")');
    await testPage.waitForFunction(() => document.querySelector('h1').textContent === 'OMNEX TEST PAGE', null, { timeout: 8000 });
    await shot('16-page-translated', testPage);
    const lang = fake.got('write.assist').at(-1)?.params?.lang;
    const labelTr = (await testPage.textContent('label >> nth=0')).trim();
    await testPage.click('omnex-ui .pill button:has-text("Show original")');
    const h1 = await testPage.textContent('h1');
    const labelBack = (await testPage.textContent('label >> nth=0')).trim();
    check('Translate on the page (write.assist translate, [[n]] markers, label words too) and Show original', lang === 'German' && h1 === 'Omnex test page' && labelTr === 'YOUR NAME' && labelBack === 'Your name', `${lang} | ${h1} | ${labelTr} | ${labelBack}`);
  });
  await onPage('Save page sends save.page', async () => {
    await panel.bringToFront();
    await panel.click('.tools .chip:has-text("Save page")');
    const sp = await fake.waitFor(() => fake.got('save.page').at(-1), 5000, 'save.page');
    check('Save page sends save.page {url, title, text, target}', sp.params.url === fake.PAGE_URL && sp.params.title === 'Omnex test page' && /This page checks/.test(sp.params.text) && sp.params.target === 'notes', JSON.stringify({ ...sp.params, text: sp.params.text.slice(0, 40), screenshot: !!sp.params.screenshot }));
  });
  await onPage('Watch: Pick a part of the page', async () => {
    await panel.click('nav button[title="Schedule"]');
    await panel.click('.cap:has-text("Page watches") button:has-text("New")');
    await panel.click('.card button:has-text("Pick")');
    await sleep(600);
    await testPage.click('#out');
    await panel.waitForFunction(() => document.querySelector('input[data-keep="w-sel"]')?.value, null, { timeout: 5000 });
    const sel = await panel.inputValue('input[data-keep="w-sel"]');
    check('Watch: Pick returns a CSS selector for the clicked part', sel === '#out', sel);
    await shot('17-watch-form');
    await panel.click('.card button:has-text("Watch")');
    const ws = await fake.waitFor(() => fake.got('watch.save').at(-1), 5000, 'watch.save');
    check('watch.save {url, selector, everyMinutes}', ws.params.url === fake.PAGE_URL && ws.params.selector === '#out' && ws.params.everyMinutes === 60, JSON.stringify(ws.params));
  });
  await onPage('Draft reply on Gmail fills the draft and never sends', async () => {
    const mail = await context.newPage();
    await mail.goto('https://mail.google.com/mail/u/0/');
    await mail.waitForSelector('omnex-ui .draft', { timeout: 6000 });
    await shot('18-gmail-draft', mail);
    await mail.click('omnex-ui .draft');
    await mail.waitForFunction(() => document.querySelector('[g_editable]').innerText.includes('FIXED: say yes'), null, { timeout: 6000 });
    const wa = fake.got('write.assist').at(-1)?.params;
    const sent = await mail.evaluate(() => !!window.sent);
    check('Draft reply on Gmail: write.assist reply with the thread, fills the draft, never sends', wa.op === 'reply' && /free for lunch/.test(wa.context) && wa.text === 'say yes' && !sent, JSON.stringify({ op: wa.op, text: wa.text, sent }));
    await mail.close();
  });

  // ---- chat sync against the fake claude.ai and chatgpt.com ----
  await fake.runSyncScript(sites);

  // ---- remaining panel views ----
  await panel.click('nav button[title="Schedule"]');
  await panel.waitForSelector('text=Blue jacket price', { timeout: 5000 }).catch(() => {});
  await shot('08-schedule');
  await panel.click('nav button[title="Settings"]');
  await panel.waitForSelector('text=Connected to Omnex', { timeout: 5000 }).catch(() => {});
  await shot('09-settings-top');
  await panel.evaluate(() => { const s = document.querySelector('.view:not(.hidden) .scroll'); s.scrollTop = 620; });
  await shot('10-settings-middle');
  await panel.evaluate(() => { const s = document.querySelector('.view:not(.hidden) .scroll'); s.scrollTop = s.scrollHeight; });
  await shot('11-settings-bottom');
  check('Settings shows the sync status after a sync', await panel.isVisible('text=/Last sync .* 2 chats/'));
  await panel.click('nav button[title="Tasks"]');
  await panel.click('.steps > button >> nth=0').catch(() => {});
  await shot('12-tasks-steps');

  check('the panel had no script errors', panelErrors.length === 0, panelErrors.join(' | '));

  const tabsClose = await fake.call('tabs.close', { tabId: testTab.tabId }).catch((e) => ({ error: e.message }));
  check('tabs.close', tabsClose.ok === true, JSON.stringify(tabsClose));
  const closedEvt = await fake.waitFor(() => fake.events.find((e) => e.method === 'tabs.closed' && e.params.tabId === testTab.tabId), 3000, 'tabs.closed').catch(() => null);
  check('event tabs.closed for a tab Omnex used', !!closedEvt);

  exitCode = fake.results.every((r) => r.pass) ? 0 : 1;
} catch (e) {
  check('test run finished', false, e.stack || e.message);
} finally {
  const failed = fake.results.filter((r) => !r.pass);
  console.log('\n==== Omnex extension test ====');
  for (const r of fake.results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.pass ? '' : `\n      ${r.detail}`}`);
  console.log(`\n${fake.results.length - failed.length}/${fake.results.length} passed. Screenshots: ${OUT}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(fake.results, null, 2));
  await context?.close().catch(() => {});
  fake.close();
  try { fs.rmSync(USER_DATA, { recursive: true, force: true }); } catch { /* the browser may still hold files */ }
  process.exit(exitCode);
}
