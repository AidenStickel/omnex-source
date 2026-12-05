// Tabs and the purple "Omnex" tab group that holds every tab the AI works in.

import * as cdp from './cdp.js';
import { sleep } from './util.js';

export const GROUP_TITLE = 'Omnex';
export const tracked = new Set(); // tabs Omnex opened, was handed, or acted on
const opening = new Set(); // tabs we are grouping right now (not a hand-over)
let groupLock = Promise.resolve();

async function omnexGroupIds() {
  try {
    const groups = await chrome.tabGroups.query({ title: GROUP_TITLE });
    return new Set(groups.map((g) => g.id));
  } catch {
    return new Set();
  }
}

export function isOmnexGroup(groupId) {
  if (groupId == null || groupId < 0) return Promise.resolve(false);
  return chrome.tabGroups.get(groupId).then((g) => g.title === GROUP_TITLE).catch(() => false);
}

/** Adds the tab to the window's "Omnex" group, making the group if needed. Serialized to avoid twin groups. */
export function addToGroup(tabId) {
  const run = async () => {
    opening.add(tabId);
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.groupId >= 0 && (await isOmnexGroup(tab.groupId))) return tab.groupId;
      const [g] = await chrome.tabGroups.query({ windowId: tab.windowId, title: GROUP_TITLE });
      if (g) {
        await chrome.tabs.group({ tabIds: [tabId], groupId: g.id });
        return g.id;
      }
      const gid = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: tab.windowId } });
      await chrome.tabGroups.update(gid, { title: GROUP_TITLE, color: 'purple', collapsed: false });
      return gid;
    } finally {
      setTimeout(() => opening.delete(tabId), 500);
    }
  };
  const p = groupLock.then(run, run);
  groupLock = p.catch(() => {});
  return p;
}

/** Resolves when the top frame finished loading (or failed), at most `ms` later. */
export function waitForLoad(tabId, ms = 15_000, startNav) {
  return new Promise((resolve) => {
    let done = false;
    let timer;
    const finish = (extra) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.webNavigation.onCompleted.removeListener(onDone);
      chrome.webNavigation.onErrorOccurred.removeListener(onErr);
      chrome.webNavigation.onReferenceFragmentUpdated.removeListener(onDone);
      chrome.webNavigation.onHistoryStateUpdated.removeListener(onDone);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      resolve(extra || {});
    };
    const onDone = (d) => { if (d.tabId === tabId && d.frameId === 0) finish(); };
    const onErr = (d) => { if (d.tabId === tabId && d.frameId === 0 && !/ERR_ABORTED/.test(d.error)) finish({ error: d.error }); };
    const onRemoved = (id) => { if (id === tabId) finish({ error: 'The tab was closed.' }); };
    chrome.webNavigation.onCompleted.addListener(onDone);
    chrome.webNavigation.onErrorOccurred.addListener(onErr);
    chrome.webNavigation.onReferenceFragmentUpdated.addListener(onDone);
    chrome.webNavigation.onHistoryStateUpdated.addListener(onDone);
    chrome.tabs.onRemoved.addListener(onRemoved);
    timer = setTimeout(() => finish({ timedOut: true }), ms);
    Promise.resolve(startNav ? startNav() : null).catch((e) => finish({ error: String(e.message || e) }));
  });
}

/** If the tab is still loading, wait for it (up to `ms`). */
export async function settle(tabId, ms = 8000) {
  const tab = await chrome.tabs.get(tabId);
  if (tab.status !== 'loading') return;
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await sleep(150);
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t || t.status !== 'loading') return;
  }
}

async function urlTitle(tabId, extra) {
  const t = await chrome.tabs.get(tabId);
  return { url: t.url || t.pendingUrl || '', title: t.title || '', ...extra };
}

function normUrl(url) {
  const u = String(url || '').trim();
  if (!u) return 'about:blank';
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
  return `https://${u}`;
}

// ---- Omnex → extension: tabs.* ----

export async function list() {
  const ids = await omnexGroupIds();
  const tabs = await chrome.tabs.query({ windowType: 'normal' });
  return tabs.map((t) => ({
    tabId: t.id,
    url: t.url || t.pendingUrl || '',
    title: t.title || '',
    active: !!t.active,
    windowId: t.windowId,
    inGroup: t.groupId >= 0 && ids.has(t.groupId),
  }));
}

export async function open({ url, background, taskId } = {}) {
  const target = normUrl(url);
  let tab;
  try {
    tab = await chrome.tabs.create({ url: 'about:blank', active: !background });
  } catch {
    const w = await chrome.windows.create({ url: 'about:blank', focused: !background });
    tab = w.tabs[0];
  }
  tracked.add(tab.id);
  try { await addToGroup(tab.id); } catch { /* grouping is best effort */ }
  // Code sessions: attach before the page loads, so its console and network activity are captured from the
  // start. 5.12 (BRW-32): task and watch tabs attach only when they first need trusted input or a screenshot,
  // so Chrome's "started debugging" bar doesn't show for every task and watch check.
  if (taskId === 'code' && /^https?:|^file:/i.test(target)) { try { await cdp.ensure(tab.id); } catch { /* still usable without */ } }
  const res = target === 'about:blank' ? {} : await waitForLoad(tab.id, 15_000, () => chrome.tabs.update(tab.id, { url: target }));
  return { tabId: tab.id, taskId: taskId || undefined, ...(await urlTitle(tab.id, res)) };
}

export async function close({ tabId }) {
  await chrome.tabs.remove(Number(tabId));
  tracked.delete(Number(tabId));
  return { ok: true };
}

export async function focus({ tabId }) {
  const t = await chrome.tabs.update(Number(tabId), { active: true });
  await chrome.windows.update(t.windowId, { focused: true });
  return { ok: true };
}

export async function navigate({ tabId, url }) {
  tabId = Number(tabId);
  tracked.add(tabId);
  const res = await waitForLoad(tabId, 15_000, () => chrome.tabs.update(tabId, { url: normUrl(url) }));
  return urlTitle(tabId, res);
}

export async function back({ tabId }) {
  tabId = Number(tabId);
  const res = await waitForLoad(tabId, 15_000, () => chrome.tabs.goBack(tabId));
  return urlTitle(tabId, res);
}

/** The owner dragged a tab into the Omnex group: tell Omnex (event tabs.grouped). Code sessions may then use
 *  that tab; Omnex doesn't start a task on it by itself. */
export function watchHandOver(onGrouped) {
  chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
    if (info.groupId === undefined || info.groupId < 0 || opening.has(tabId)) return;
    if (!(await isOmnexGroup(info.groupId))) return;
    tracked.add(tabId);
    onGrouped({ tabId, url: tab.url || '', title: tab.title || '' });
  });
}
