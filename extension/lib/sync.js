// Sync the owner's own Claude and ChatGPT conversations into Omnex (read only).
// The reading happens inside the site's page (sync/claude.js, sync/chatgpt.js) with the owner's session;
// this module picks the tab, asks for the conversation list, fetches only conversations whose updated
// time changed, and sends them to Omnex with `sync.conversations` in batches of 20.
// Runs every 5 minutes, 10 s after the owner opens a conversation or a reply finishes, and when Omnex asks.

import { conn } from './connection.js';
import { addToGroup, waitForLoad } from './tabs.js';
import { errText, sleep } from './util.js';

export const SITES = {
  claude: { label: 'Claude', patterns: ['https://claude.ai/*'], home: 'https://claude.ai/recents', files: ['sync/common.js', 'sync/claude.js'] },
  chatgpt: { label: 'ChatGPT', patterns: ['https://chatgpt.com/*', 'https://chat.openai.com/*'], home: 'https://chatgpt.com/', files: ['sync/common.js', 'sync/chatgpt.js'] },
};
export const SYNC_ALARM = 'omnex-sync';
const BATCH = 20;
const BATCH_BYTES = 8 * 1024 * 1024; // 5.12 (BRW-36): a batch also goes when it reaches this size
const PER_RUN = 250; // conversations fetched per run at most; the rest follow on the next run
const GAP_MS = 200; // pause between conversation fetches
const OPEN_EVERY_MS = 30 * 60_000; // the timer opens a background tab at most this often per site
const POKE_DELAY_MS = 10_000;

export const syncTabs = new Set(); // background tabs this module opened (never the owner's)
const running = {};
const pokeTimers = {};
let onChange = () => {};

export function setOnChange(fn) { onChange = fn; }

async function loadState() {
  const { syncState } = await chrome.storage.local.get({ syncState: {} });
  for (const s of Object.keys(SITES)) syncState[s] = { convs: {}, lastSync: 0, cursor: 0, count: 0, signedIn: null, error: '', lastOpen: 0, ...(syncState[s] || {}) };
  return syncState;
}

async function saveSite(source, site) {
  const all = await loadState();
  all[source] = site;
  await chrome.storage.local.set({ syncState: all });
}

export async function isOn() {
  const { syncChats } = await chrome.storage.local.get({ syncChats: true });
  return syncChats !== false;
}

export async function setOn(on) {
  await chrome.storage.local.set({ syncChats: !!on });
  onChange(await status());
  return status();
}

export async function status() {
  const all = await loadState();
  const out = { on: await isOn() };
  for (const [s, st] of Object.entries(all)) {
    if (!SITES[s]) continue;
    out[s] = {
      signedIn: st.signedIn,
      lastSync: st.lastSync ? new Date(st.lastSync).toISOString() : null,
      count: Object.keys(st.convs || {}).length,
      running: !!running[s],
      error: st.error || undefined,
    };
  }
  return out;
}

async function findTab(source) {
  const tabs = await chrome.tabs.query({ url: SITES[source].patterns });
  const ok = tabs.filter((t) => !t.discarded && t.status === 'complete');
  ok.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return ok[0] || tabs.find((t) => !t.discarded) || null;
}

/** Messages the site's sync script, injecting it first when the tab predates the extension. */
async function syncCs(tabId, source, msg) {
  const send = () => chrome.tabs.sendMessage(tabId, { ...msg, source }, { frameId: 0 });
  let res;
  try {
    res = await send();
  } catch (e) {
    if (!/Receiving end does not exist|Could not establish connection|message port closed/i.test(errText(e))) throw e;
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: SITES[source].files });
    res = await send();
  }
  if (res === undefined) throw new Error('The page did not answer.');
  if (res && res.error) { const err = new Error(res.error); err.status = res.status; throw err; }
  return res;
}

async function ready(tabId, source) {
  let last = '';
  for (let i = 0; i < 30; i++) {
    try { await syncCs(tabId, source, { omnex: 'sync.probe' }); return; } catch (e) { last = errText(e); await sleep(500); }
  }
  const t = await chrome.tabs.get(tabId).catch(() => null);
  throw new Error(`${SITES[source].label} did not load (${t ? `${t.status} ${t.url || t.pendingUrl}` : 'tab closed'}: ${last}).`);
}

async function runSite(source, { force = false, tabId = null } = {}) {
  const site = SITES[source];
  const st = (await loadState())[source];
  if (!conn.status.connected) return { conversations: 0, skipped: 'Omnex is not connected.' };
  let tab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
  if (!tab) tab = await findTab(source);
  let opened = false;
  if (!tab) {
    // The timer opens a background tab at most every 30 minutes, and never for a site you are signed out of.
    if (!force && (st.signedIn === false || Date.now() - (st.lastOpen || 0) < OPEN_EVERY_MS)) return { conversations: 0, skipped: `No ${site.label} tab open.` };
    tab = await chrome.tabs.create({ url: 'about:blank', active: false });
    opened = true;
    syncTabs.add(tab.id);
    st.lastOpen = Date.now();
    await addToGroup(tab.id).catch(() => {});
    await waitForLoad(tab.id, 25_000, () => chrome.tabs.update(tab.id, { url: site.home }));
  }
  let sent = 0;
  let imported = 0;
  let updated = 0;
  try {
    await ready(tab.id, source);
    // 5.12 (BRW-05): the list starts from `cursor`, which only moves once every changed conversation went to
    // Omnex. lastSync is just what the panel shows. (ChatGPT's list stops paging at `since`, so moving it
    // early lost every conversation past the first 250 and any that failed.)
    const listedAt = Date.now();
    const list = await syncCs(tab.id, source, { omnex: 'sync.list', since: st.cursor || 0 });
    if (!list.signedIn) {
      st.signedIn = false;
      st.error = `Not signed in to ${site.label} in this browser.`;
      return { conversations: 0, signedIn: false };
    }
    st.signedIn = true;
    const allChanged = (list.conversations || [])
      .filter((c) => c && c.id && st.convs[c.id] !== c.updated)
      .sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
    const changed = allChanged.slice(0, PER_RUN);
    let batch = [];
    let batchBytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const r = await conn.call('sync.conversations', { source, conversations: batch }, 120_000);
      imported += Number(r?.imported) || 0;
      updated += Number(r?.updated) || 0;
      for (const c of batch) st.convs[c.id] = c.updated;
      sent += batch.length;
      batch = [];
      batchBytes = 0;
      await saveSite(source, st);
      onChange(await status());
    };
    let errors = 0;
    let stoppedEarly = false;
    for (const c of changed) {
      let full;
      try {
        full = (await syncCs(tab.id, source, { omnex: 'sync.get', id: c.id })).conversation;
      } catch (e) {
        if (e.status === 429 || e.status === 401 || e.status === 403) { stoppedEarly = true; break; }
        // One that fails three runs in a row is skipped, so it can't hold the cursor back forever.
        st.fails = st.fails || {};
        st.fails[c.id] = (st.fails[c.id] || 0) + 1;
        if (st.fails[c.id] >= 3) { st.convs[c.id] = c.updated; delete st.fails[c.id]; }
        errors++;
        continue;
      }
      if (full) {
        const { via, ...conv } = full;
        if (!conv.updated) conv.updated = c.updated;
        if (st.fails) delete st.fails[c.id];
        const size = JSON.stringify(conv).length;
        if (batch.length && batchBytes + size > BATCH_BYTES) await flush();
        batch.push(conv);
        batchBytes += size;
      }
      if (batch.length >= BATCH) await flush();
      await sleep(GAP_MS);
    }
    await flush();
    if (!stoppedEarly && !errors && allChanged.length <= PER_RUN) st.cursor = listedAt;
    st.lastSync = Date.now();
    st.error = errors ? `${errors} conversation${errors === 1 ? '' : 's'} could not be read.` : '';
    return { conversations: sent, imported, updated, via: list.via };
  } catch (e) {
    st.error = errText(e);
    throw e;
  } finally {
    await saveSite(source, st);
    if (opened) { syncTabs.delete(tab.id); chrome.tabs.remove(tab.id).catch(() => {}); }
  }
}

/** One run per site at a time; later callers share the running one. */
export function run(source, opts = {}) {
  if (!SITES[source]) return Promise.reject(new Error(`Unknown source "${source}".`));
  if (running[source]) return running[source];
  running[source] = (async () => {
    onChange(await status());
    return runSite(source, opts);
  })().finally(async () => {
    running[source] = null;
    onChange(await status());
  });
  return running[source];
}

/** Omnex's `sync.now {source?}` and the panel's Sync now button. */
export async function syncNow({ source } = {}) {
  if (!(await isOn())) return { conversations: 0, off: true };
  const sources = source ? [source] : Object.keys(SITES);
  let n = 0;
  const errors = [];
  for (const s of sources) {
    try { n += (await run(s, { force: true })).conversations || 0; } catch (e) { errors.push(`${SITES[s]?.label || s}: ${errText(e)}`); }
  }
  if (errors.length && !n) throw new Error(errors.join(' '));
  return { conversations: n, errors: errors.length ? errors : undefined };
}

export async function onTimer() {
  if (!(await isOn()) || !conn.status.connected) return;
  for (const s of Object.keys(SITES)) await run(s).catch(() => {});
}

/** The owner opened a conversation or a reply finished: sync that site 10 s later. */
export async function poke(source, tabId) {
  if (!SITES[source] || !(await isOn())) return;
  clearTimeout(pokeTimers[source]);
  pokeTimers[source] = setTimeout(() => run(source, { tabId }).catch(() => {}), POKE_DELAY_MS);
}
