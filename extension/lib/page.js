// page.* requests from Omnex. Reading and locating elements run in the content script (content.js);
// clicks, typing and keys are trusted input through chrome.debugger at the element's center.

import * as cdp from './cdp.js';
import { settle, tracked } from './tabs.js';
import { containsCardNumber, sleep, errText } from './util.js';

const RESTRICTED = 'Omnex can\'t work in this kind of page (browser pages, the web store and PDF viewers are off limits).';

/** Sends a message to the tab's content script, injecting it first if it is not there yet. */
export async function cs(tabId, msg) {
  tabId = Number(tabId);
  let res;
  try {
    res = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
  } catch (e) {
    if (!/Receiving end does not exist|Could not establish connection/i.test(errText(e))) throw e;
    try {
      await chrome.scripting.insertCSS({ target: { tabId, frameIds: [0] }, files: ['content.css'] }).catch(() => {});
      await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['content.js'] });
    } catch (e2) {
      throw new Error(/Cannot access|cannot be scripted|chrome:\/\/|edge:\/\//i.test(errText(e2)) ? RESTRICTED : errText(e2));
    }
    res = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
  }
  if (res === undefined) throw new Error('The page did not answer.');
  if (res && res.error) throw new Error(res.error);
  return res;
}

export async function read({ tabId, maxChars }) {
  tabId = Number(tabId);
  tracked.add(tabId);
  await settle(tabId);
  return cs(tabId, { omnex: 'read', maxChars: Number(maxChars) || 12000 });
}

const REFUSE_SECRET = 'Omnex never types into password, card or one-time-code fields. Ask the person to do it.';

export async function act(p) {
  const tabId = Number(p.tabId);
  const op = String(p.op || '');
  const id = p.id == null ? undefined : Number(p.id);
  tracked.add(tabId);
  switch (op) {
    case 'click':
    case 'hover': {
      const loc = await cs(tabId, { omnex: 'locate', id });
      if (!loc.ok) return loc;
      // 5.12 (BRW-09): a trusted click at a covered element lands on whatever covers it, which the risk check
      // never saw. Refuse; the AI can close the cover (a banner, a dialog) and try again.
      if (loc.covered && op === 'click') return { ok: false, msg: `${loc.label || loc.tag} is covered by "${loc.covered}", so Omnex didn't click. Close or scroll past what covers it first.` };
      if (op === 'hover') {
        await cdp.mouseMove(tabId, loc.x, loc.y);
        return { ok: true, msg: `Hovered ${loc.label || loc.tag}.` };
      }
      try {
        await cdp.click(tabId, loc.x, loc.y);
      } catch (e) {
        await cs(tabId, { omnex: 'domClick', id });
        return { ok: true, msg: `Clicked ${loc.label || loc.tag} (without trusted input: ${errText(e)}).` };
      }
      await sleep(250);
      return { ok: true, msg: `Clicked ${loc.label || loc.tag}${loc.covered ? ` (it was partly covered by ${loc.covered})` : ''}.` };
    }
    case 'type': {
      const text = String(p.text ?? '');
      if (containsCardNumber(text)) return { ok: false, msg: REFUSE_SECRET };
      const prep = await cs(tabId, { omnex: 'prepType', id });
      if (!prep.ok) return prep;
      if (prep.sensitive) return { ok: false, msg: REFUSE_SECRET };
      try {
        if (text) await cdp.insertText(tabId, text);
        else await cdp.pressKey(tabId, 'Delete');
      } catch (e) {
        const r = await cs(tabId, { omnex: 'domType', id, text });
        if (!r.ok) return r;
        return { ok: true, msg: `Typed into ${prep.label || prep.tag} (without trusted input: ${errText(e)}).` };
      }
      return { ok: true, msg: `Typed into ${prep.label || prep.tag}.` };
    }
    case 'select':
      return cs(tabId, { omnex: 'select', id, text: String(p.text ?? '') });
    case 'check': {
      const st = await cs(tabId, { omnex: 'checkState', id, want: p.text });
      if (!st.ok || st.done) return st;
      if (st.covered) return { ok: false, msg: `${st.label || 'The box'} is covered by "${st.covered}", so Omnex didn't click.` };
      try { await cdp.click(tabId, st.x, st.y); } catch { await cs(tabId, { omnex: 'domClick', id }); }
      await sleep(150);
      const after = await cs(tabId, { omnex: 'checkState', id, want: p.text });
      return { ok: true, msg: after.done ? `${after.checked ? 'Checked' : 'Unchecked'} ${st.label || 'it'}.` : `Clicked ${st.label || 'it'}; the box did not change.` };
    }
    case 'enter': {
      if (id != null) {
        const prep = await cs(tabId, { omnex: 'focus', id });
        if (!prep.ok) return prep;
      }
      try { await cdp.pressKey(tabId, 'Enter'); } catch { return cs(tabId, { omnex: 'domEnter', id }); }
      await sleep(250);
      return { ok: true, msg: 'Pressed Enter.' };
    }
    case 'key': {
      const key = String(p.key || p.text || '');
      if (id != null) {
        const prep = await cs(tabId, { omnex: 'focus', id });
        if (!prep.ok) return prep;
        if (prep.sensitive && !/^(tab|shift\+tab|escape|esc|enter)$/i.test(key)) return { ok: false, msg: REFUSE_SECRET };
      }
      await cdp.pressKey(tabId, key);
      return { ok: true, msg: `Pressed ${key}.` };
    }
    case 'scroll':
      return cs(tabId, { omnex: 'scroll', id, dir: String(p.text || p.key || 'down') });
    default:
      throw new Error(`Unknown action "${op}". Use click, type, select, enter, scroll, key, hover or check.`);
  }
}

export async function screenshot({ tabId }) {
  tabId = Number(tabId);
  tracked.add(tabId);
  return cdp.screenshot(tabId);
}

export async function evaluate({ tabId, code }) {
  return cdp.evaluate(Number(tabId), code);
}

export async function consoleLog({ tabId, since }) {
  tabId = Number(tabId);
  if (!cdp.isAttached(tabId)) await cdp.ensure(tabId);
  return cdp.consoleSince(tabId, since);
}

export async function network({ tabId, since }) {
  tabId = Number(tabId);
  if (!cdp.isAttached(tabId)) await cdp.ensure(tabId);
  return cdp.networkSince(tabId, since);
}

/** 5.12 (BRW-32): a task or watch is done with the tab; let go of the debugger (its bar goes away). */
export async function detach({ tabId }) {
  await cdp.detach(Number(tabId));
  return { ok: true };
}

/** Focuses a login field and clicks it, so the owner's password manager or Chrome autofill can fill it. */
export async function focusField({ tabId, id }) {
  tabId = Number(tabId);
  const t = await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
  const loc = await cs(tabId, { omnex: 'locate', id: Number(id) });
  if (!loc.ok) return loc;
  try { await cdp.click(tabId, loc.x, loc.y); } catch { await cs(tabId, { omnex: 'focus', id: Number(id) }); }
  return { ok: true, msg: 'The field is focused. Pick your saved login.' };
}
