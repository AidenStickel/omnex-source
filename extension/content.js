// Omnex in Chrome: content script (top frame of every page).
// - page.read helper: visible text plus the things you can click or type into, numbered with
//   data-omnex-id (same idea as Omnex 5.9's browser_agent.rs), and the element lookups behind page.act.
// - Highlights, the writing toolbar on selected text, "/" commands in text fields, "Draft reply" on
//   Gmail and Outlook (never sends), fill a form from the Omnex profile, the recorder, translate in place.
// Never types into, reads values of, or records password, card or one-time-code fields.
// Page content only goes to the extension's service worker, which sends it to Omnex.

(() => {
  if (window.__omnexContent) return;
  window.__omnexContent = true;

  const REFUSE = 'Omnex never types into password, card or one-time-code fields. Ask the person to do it.';
  const TEXT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'number']);
  const SENSITIVE_RE = /passw|passcode|pass code|\bpin\b|cvc|cvv|\bcsc\b|security.?code|card.?num|cardnumber|credit.?card|debit.?card|\bccn?\b|cc-?(num|exp|csc)|expir|\biban\b|routing|account.?number|\bssn\b|social.?security|one.?time|\botp\b|\b2fa\b|\bmfa\b|verification.?code|auth\w*.?code|\btotp\b/i;
  const ACTIONABLE = 'a[href], button, input:not([type=hidden]), textarea, select, [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=option], [role=combobox], [role=textbox], [contenteditable=""], [contenteditable=true], summary';

  // testOpenShadow is set only by the Playwright test (through chrome.storage, which pages cannot touch) so it can click the on-page UI.
  const settings = { toolbar: true, slash: true, draftReply: true, translateTo: 'English', hlIndex: {}, omnexSettings: {}, testOpenShadow: false };
  chrome.storage.local.get(settings).then((s) => Object.assign(settings, s)).catch(() => {});
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    for (const k of Object.keys(settings)) if (ch[k]) settings[k] = ch[k].newValue;
  });

  // ------------------------------------------------------------ helpers

  const pageKey = (url) => { try { const u = new URL(url); u.hash = ''; return u.href; } catch { return String(url || ''); } };
  const clip = (s, n) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, n);

  /** Calls the service worker, which forwards to Omnex. */
  async function call(method, params) {
    if (!chrome.runtime?.id) throw new Error('Omnex was updated. Reload this page.');
    const r = await chrome.runtime.sendMessage({ omnex: 'call', method, params: params || {} });
    if (r && r.error) throw new Error(r.error);
    if (r && Array.isArray(r.list)) return r.list;
    return r;
  }

  function labelOf(e) {
    if (!e || e.nodeType !== 1) return '';
    const by = e.getAttribute('aria-labelledby');
    let t = e.getAttribute('aria-label') || '';
    if (!t && by) t = by.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ');
    if (!t && e.labels && e.labels[0]) t = labelText(e.labels[0]);
    if (!t) t = e.getAttribute('placeholder') || e.getAttribute('title') || e.getAttribute('alt') || '';
    const tag = e.tagName;
    if (!t && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') t = e.innerText || e.textContent || '';
    if (!t && tag === 'INPUT' && /^(submit|button|reset)$/i.test(e.type)) t = e.value;
    if (!t) t = e.getAttribute('name') || '';
    return clip(t, 80);
  }

  /** A <label>'s own words, without the text of the controls inside it (a select's options, say). */
  function labelText(lab) {
    let out = '';
    const w = document.createTreeWalker(lab, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest('select, option, textarea, button, input') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = w.nextNode(); n; n = w.nextNode()) out += ` ${n.nodeValue}`;
    return out.trim() || lab.innerText;
  }

  // 5.12 (BRW-13): one-time codes ("Enter the 6-digit code"), short-hand password names and ID numbers.
  const CODE_RE = /\bcode\b|\bpwd\b|\bpw\b|passport|driver.?s?.?licen[cs]e|licen[cs]e.?(no|num)|\btax.?id\b|\btin\b|\bein\b|\bitin\b|national.?id|\bnin\b|id.?number/i;
  // Codes that are fine to type: addresses, coupons, phone prefixes.
  const OK_CODE_RE = /zip|postal|post.?code|promo|coupon|discount|gift|voucher|referral|invite|country|area|dial|region|airport|product|item|sku|color|colour|source|embed/i;

  function isSensitive(e) {
    if (!e || e.nodeType !== 1) return false;
    const tag = e.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !e.isContentEditable) return false;
    const type = (e.getAttribute('type') || '').toLowerCase();
    if (type === 'password') return true;
    const ac = (e.getAttribute('autocomplete') || '').toLowerCase();
    if (/(^|\s)(cc-|one-time-code|current-password|new-password)/.test(ac)) return true;
    const idName = `${e.getAttribute('name') || ''} ${e.id || ''}`;
    if (/card|passw|cvv|cvc/i.test(idName)) return true;
    const hay = [idName, e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('data-testid'), e.labels?.[0] ? labelText(e.labels[0]) : ''].join(' ');
    if (SENSITIVE_RE.test(hay)) return true;
    if (CODE_RE.test(hay) && !OK_CODE_RE.test(hay)) return true;
    // Split code boxes: four or more one-character boxes side by side.
    const max = Number(e.getAttribute('maxlength') || 0);
    if (max === 1 && tag === 'INPUT') {
      const sibs = e.parentElement ? [...e.parentElement.querySelectorAll('input')].filter((x) => Number(x.getAttribute('maxlength') || 0) === 1) : [];
      if (sibs.length >= 4) return true;
    }
    // A short numeric box under text that asks for a code ("Enter the 6-digit code we sent").
    const numeric = /numeric|decimal/i.test(e.getAttribute('inputmode') || '') || type === 'number' || /\[0-9\]|\\d/.test(e.getAttribute('pattern') || '');
    if (!numeric || max < 1 || max > 8 || OK_CODE_RE.test(hay)) return false;
    const near = clip(e.closest('form, fieldset, [role=dialog], section')?.innerText || e.parentElement?.innerText, 400);
    return /\bcode\b|one.?time|verif|\botp\b|sent you|we sent/i.test(near);
  }

  function isTextField(e) {
    if (!e || e.nodeType !== 1) return false;
    if (e.tagName === 'TEXTAREA') return true;
    if (e.tagName === 'INPUT') return TEXT_TYPES.has((e.getAttribute('type') || '').toLowerCase()) || e.type === 'password';
    return !!e.isContentEditable;
  }

  function editableRoot(node) {
    let e = node && (node.nodeType === 1 ? node : node.parentElement);
    while (e && e.parentElement && e.parentElement.isContentEditable) e = e.parentElement;
    return e && e.isContentEditable ? e : null;
  }

  function deepActive() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  function deepFromPoint(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el && el.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  const vis = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return false;
    const s = getComputedStyle(e);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };

  // ------------------------------------------------------------ page.read

  let idMap = [null];

  function collect(root, out) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n === uiHost) continue;
      if (n.matches(ACTIONABLE)) out.push(n);
      if (n.shadowRoot) collect(n.shadowRoot, out);
      if (out.length > 3000) break;
    }
    return out;
  }

  function read(maxChars) {
    for (const e of idMap) if (e) e.removeAttribute('data-omnex-id');
    document.querySelectorAll('[data-omnex-id]').forEach((e) => e.removeAttribute('data-omnex-id'));
    idMap = [null];
    const els = collect(document, []).filter(vis).slice(0, 250);
    const elements = els.map((e, i) => {
      const id = i + 1;
      idMap[id] = e;
      e.setAttribute('data-omnex-id', String(id));
      const tag = e.tagName.toLowerCase();
      const sensitive = isSensitive(e);
      const type = String(e.type || e.getAttribute('role') || (e.isContentEditable ? 'contenteditable' : '')).toLowerCase();
      const o = { id, tag, type, label: labelOf(e) };
      if (e.href) o.href = String(e.href).slice(0, 200);
      if (!sensitive) {
        if (tag === 'input' && !/^(checkbox|radio|submit|button|reset|file|image|password)$/.test(type)) o.value = String(e.value || '').slice(0, 80);
        else if (tag === 'textarea') o.value = String(e.value || '').slice(0, 80);
        else if (tag === 'select') {
          o.value = clip(e.selectedOptions?.[0]?.text, 60);
          o.options = [...e.options].slice(0, 25).map((x) => clip(x.text, 40));
        } else if (e.isContentEditable) o.value = clip(e.innerText, 80);
      }
      if (e.checked || e.getAttribute('aria-checked') === 'true') o.checked = true;
      if (e.disabled || e.getAttribute('aria-disabled') === 'true') o.disabled = true;
      if (sensitive) o.sensitive = true;
      // 5.12 (BRW-04): Omnex treats unlabeled and Continue-style buttons inside a form as submitting it.
      if (e.form || e.closest('form')) o.form = true;
      return o;
    });
    const full = (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n');
    return {
      url: location.href,
      title: document.title,
      text: full.slice(0, maxChars || 12000),
      truncated: full.length > (maxChars || 12000) || undefined,
      elements,
      scrollY: Math.round(scrollY),
      height: Math.round(document.documentElement.scrollHeight),
      viewport: innerHeight,
    };
  }

  function getEl(id) {
    const e = idMap[Number(id)];
    if (e && e.isConnected) return e;
    return document.querySelector(`[data-omnex-id="${Number(id)}"]`);
  }

  const gone = (id) => ({ ok: false, msg: id == null ? 'Which element? (id missing)' : `Element ${id} is gone; read the page again.` });

  function locate({ id }) {
    const e = getEl(id);
    if (!e) return gone(id);
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = e.getBoundingClientRect();
    const pts = [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.2], [0.85, 0.8]];
    let x = r.left + r.width / 2;
    let y = r.top + r.height / 2;
    let covered = '';
    for (const [fx, fy] of pts) {
      const px = r.left + r.width * fx;
      const py = r.top + r.height * fy;
      const hit = deepFromPoint(px, py);
      if (hit && (hit === e || e.contains(hit) || hit.contains(e) || hit.closest?.('label')?.control === e)) {
        x = px; y = py; covered = '';
        break;
      }
      if (!covered && hit) covered = labelOf(hit) || hit.tagName.toLowerCase();
    }
    x = Math.max(1, Math.min(innerWidth - 2, x));
    y = Math.max(1, Math.min(innerHeight - 2, y));
    return { ok: true, x: Math.round(x), y: Math.round(y), tag: e.tagName.toLowerCase(), label: labelOf(e), sensitive: isSensitive(e), covered: covered || undefined };
  }

  function selectAllIn(e) {
    if (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') {
      try { e.select(); } catch { /* some input types refuse */ }
    } else {
      const r = document.createRange();
      r.selectNodeContents(e);
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    }
  }

  function prepType({ id }) {
    let e = getEl(id);
    if (!e) return gone(id);
    if (isSensitive(e)) return { ok: false, sensitive: true, msg: REFUSE };
    if (!isTextField(e)) {
      const inner = e.querySelector?.('input, textarea, [contenteditable=""], [contenteditable=true]');
      if (!inner || !isTextField(inner)) return { ok: false, msg: `Element ${id} is not a text field.` };
      if (isSensitive(inner)) return { ok: false, sensitive: true, msg: REFUSE };
      e = inner;
    }
    e.scrollIntoView({ block: 'center', behavior: 'instant' });
    e.focus({ preventScroll: true });
    selectAllIn(e);
    const a = deepActive();
    if (isSensitive(a)) return { ok: false, sensitive: true, msg: REFUSE };
    if (a !== e && !e.contains(a)) return { ok: false, msg: `Could not put the cursor in element ${id}.` };
    return { ok: true, tag: e.tagName.toLowerCase(), label: labelOf(e) };
  }

  function setNativeValue(e, v) {
    const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (set) set.call(e, v); else e.value = v;
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function domType({ id, text }) {
    const e = getEl(id);
    if (!e) return gone(id);
    if (isSensitive(e)) return { ok: false, sensitive: true, msg: REFUSE };
    e.focus();
    if (e.isContentEditable) { e.textContent = text; e.dispatchEvent(new Event('input', { bubbles: true })); } else setNativeValue(e, text);
    return { ok: true };
  }

  function domClick({ id }) {
    const e = getEl(id);
    if (!e) return gone(id);
    e.focus?.();
    setTimeout(() => e.click(), 30);
    return { ok: true };
  }

  function selectOption({ id, text }) {
    const e = getEl(id);
    if (!e) return gone(id);
    if (isSensitive(e)) return { ok: false, msg: REFUSE };
    if (e.tagName !== 'SELECT') return { ok: false, msg: 'This is not a dropdown. Click it and pick from the list instead.' };
    const want = String(text || '').trim().toLowerCase();
    const opts = [...e.options];
    const o = opts.find((x) => x.text.trim().toLowerCase() === want || x.value.toLowerCase() === want) || opts.find((x) => want && x.text.trim().toLowerCase().includes(want));
    if (!o) return { ok: false, msg: `No option "${text}". Options: ${opts.slice(0, 15).map((x) => x.text.trim()).join(', ')}` };
    e.focus();
    setNativeValue(e, o.value);
    return { ok: true, msg: `Picked ${o.text.trim()}.` };
  }

  function checkState({ id, want }) {
    const e = getEl(id);
    if (!e) return gone(id);
    const box = e.type === 'checkbox' || e.type === 'radio';
    const checked = box ? !!e.checked : e.getAttribute('aria-checked') === 'true';
    const desired = !/^(off|false|no|uncheck|unchecked|0)$/i.test(String(want ?? '').trim());
    if (checked === desired) return { ok: true, done: true, checked, label: labelOf(e), msg: `${labelOf(e) || 'It'} is already ${checked ? 'checked' : 'unchecked'}.` };
    const loc = locate({ id });
    return { ...loc, done: false, checked };
  }

  function focusEl({ id }) {
    const e = getEl(id);
    if (!e) return gone(id);
    e.scrollIntoView({ block: 'center', behavior: 'instant' });
    e.focus?.({ preventScroll: true });
    return { ok: true, label: labelOf(e), sensitive: isSensitive(e) };
  }

  function domEnter({ id }) {
    const e = id != null ? getEl(id) : deepActive();
    if (!e) return gone(id);
    const f = e.form;
    setTimeout(() => {
      if (f && f.requestSubmit) f.requestSubmit();
      else e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    }, 30);
    return { ok: true, msg: 'Pressed Enter.' };
  }

  function scrollPage({ id, dir }) {
    if (id != null) {
      const e = getEl(id);
      if (!e) return gone(id);
      e.scrollIntoView({ block: 'center', behavior: 'instant' });
    } else {
      const d = String(dir || 'down').toLowerCase();
      if (d === 'top') scrollTo(0, 0);
      else if (d === 'bottom') scrollTo(0, document.documentElement.scrollHeight);
      else scrollBy(0, (d === 'up' ? -1 : 1) * Math.round(innerHeight * 0.8));
    }
    return { ok: true, msg: 'Scrolled.', scrollY: Math.round(scrollY), height: Math.round(document.documentElement.scrollHeight) };
  }

  function pageText({ maxChars }) {
    const a = deepActive();
    let selection = '';
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && !isSensitive(a)) {
      try { selection = a.value.slice(a.selectionStart, a.selectionEnd); } catch { /* no selection API */ }
    }
    if (!selection) selection = String(getSelection() || '');
    return {
      url: location.href,
      title: document.title,
      text: (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, maxChars || 100000),
      selection: selection.slice(0, 20000),
    };
  }

  // ------------------------------------------------------------ on-page UI (closed shadow root)

  let uiHost = null;
  let ui = null;

  const UI_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; }
    .bar, .menu, .pop, .toast, .rec, .pickhint, .pill { position: fixed; z-index: 2147483647; color: #ededed; background: #1a1a1a; border: 1px solid #2f2f2f; box-shadow: 0 12px 34px rgba(0,0,0,.45); font-size: 12.5px; line-height: 1.4; }
    .bar { display: flex; align-items: center; gap: 2px; padding: 3px; border-radius: 10px; }
    .bar button, .menu button, .pop button, .rec button, .pill button { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; padding: 5px 9px; border-radius: 7px; font-size: 12.5px; color: #ededed; white-space: nowrap; }
    .bar button:hover, .pop button:hover, .rec button:hover, .pill button:hover { background: #262626; }
    .bar .sep { width: 1px; height: 16px; background: #2f2f2f; margin: 0 2px; }
    .bar .logo, .menu .logo, .draft .logo { width: 14px; height: 14px; border-radius: 3px; background: #8b5cf6; display: inline-block; clip-path: polygon(50% 0, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%); flex: none; }
    .bar input { all: unset; width: 170px; padding: 5px 8px; border-radius: 7px; background: #111; border: 1px solid #2f2f2f; font-size: 12.5px; color: #ededed; }
    .bar .busy { padding: 5px 10px; color: #8f8f8f; }
    .pop { border-radius: 10px; padding: 10px; width: 360px; max-height: 320px; display: flex; flex-direction: column; gap: 8px; }
    .pop .out { overflow: auto; white-space: pre-wrap; color: #ededed; max-height: 230px; }
    .pop .row { display: flex; gap: 6px; justify-content: flex-end; }
    .pop .pri { background: #8b5cf6; color: #fff; }
    .pop .pri:hover { background: #7c4ff0; }
    .pop .note { color: #8f8f8f; font-size: 12px; }
    .menu { border-radius: 10px; padding: 4px; width: 260px; max-height: 300px; overflow: auto; }
    .menu .cap { font-size: 10.5px; font-weight: 600; color: #6d6d6d; text-transform: uppercase; letter-spacing: .06em; padding: 6px 8px 3px; }
    .menu button { display: flex; width: 100%; box-sizing: border-box; padding: 6px 8px; }
    .menu button small { margin-left: auto; color: #6d6d6d; font-size: 11px; }
    .menu button.on { background: #232323; }
    .menu .empty { color: #6d6d6d; padding: 6px 8px; font-size: 12px; }
    .toast { right: 18px; bottom: 18px; border-radius: 10px; padding: 9px 14px; max-width: 380px; }
    .rec, .pill { top: 12px; left: 50%; transform: translateX(-50%); border-radius: 99px; padding: 3px 4px 3px 12px; display: flex; align-items: center; gap: 8px; }
    .rec .dot { width: 8px; height: 8px; border-radius: 50%; background: #e06666; box-shadow: 0 0 0 3px rgba(224,102,102,.18); }
    .rec .n { color: #8f8f8f; }
    .pickbox { position: fixed; z-index: 2147483646; pointer-events: none; border: 2px solid #8b5cf6; background: rgba(139,92,246,.12); border-radius: 4px; }
    .pickhint { top: 12px; left: 50%; transform: translateX(-50%); border-radius: 10px; padding: 8px 12px; }
    .draft { all: unset; position: fixed; z-index: 2147483647; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; border-radius: 8px; padding: 4px 10px; font: 600 12px/1.5 "Segoe UI", system-ui, sans-serif; background: #241d38; border: 1px solid #3a2f5c; color: #d9ccff; box-shadow: 0 6px 18px rgba(0,0,0,.35); white-space: nowrap; }
    .draft:hover { background: #2d2447; }
    .draft[disabled] { opacity: .6; cursor: default; }
  `;

  function getUI() {
    if (ui && uiHost.isConnected) return ui;
    uiHost = document.createElement('omnex-ui');
    uiHost.style.cssText = 'all: initial; position: absolute; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;';
    ui = uiHost.attachShadow({ mode: settings.testOpenShadow ? 'open' : 'closed' });
    const st = document.createElement('style');
    st.textContent = UI_CSS;
    ui.appendChild(st);
    document.documentElement.appendChild(uiHost);
    return ui;
  }

  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'text') e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }

  const fromUI = (ev) => !!uiHost && ev.composedPath().includes(uiHost);

  let toastTimer;
  function toast(msg, ms = 2600) {
    const root = getUI();
    root.querySelector('.toast')?.remove();
    const t = el('div', { class: 'toast', text: msg });
    root.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), ms);
  }

  function place(node, rect, preferAbove = true) {
    const w = node.offsetWidth || 300;
    const h = node.offsetHeight || 36;
    let left = rect.left + rect.width / 2 - w / 2;
    let top = preferAbove ? rect.top - h - 8 : rect.bottom + 8;
    if (top < 6) top = rect.bottom + 8;
    if (top + h > innerHeight - 6) top = Math.max(6, rect.top - h - 8);
    left = Math.max(6, Math.min(innerWidth - w - 6, left));
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }

  // ------------------------------------------------------------ writing: replace text

  function replaceSelection(ctx, text) {
    if (ctx.mode === 'field') {
      const e = ctx.el;
      e.focus();
      try { e.setSelectionRange(ctx.start, ctx.end); } catch { /* type without selection API */ }
      if (!document.execCommand('insertText', false, text)) {
        e.setRangeText(text, ctx.start, ctx.end, 'end');
        e.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }
    const root = editableRoot(ctx.range.commonAncestorContainer);
    root?.focus();
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(ctx.range);
    if (!document.execCommand('insertText', false, text)) {
      ctx.range.deleteContents();
      ctx.range.insertNode(document.createTextNode(text));
      root?.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
  }

  function fieldText(e) {
    return e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' ? e.value : e.innerText;
  }

  function setFieldText(e, text) {
    e.focus();
    selectAllIn(e);
    if (!document.execCommand('insertText', false, text)) {
      if (e.isContentEditable) { e.innerText = text; e.dispatchEvent(new InputEvent('input', { bubbles: true })); } else setNativeValue(e, text);
    }
  }

  const pageSnippet = (n) => clip(document.body?.innerText, n);

  // ------------------------------------------------------------ selection toolbar

  let selCtx = null;
  let barBusy = false;

  function hideBar() {
    if (barBusy) return;
    ui?.querySelectorAll('.bar, .pop.result').forEach((n) => n.remove());
    selCtx = null;
  }

  function currentSelection() {
    const a = deepActive();
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) {
      if (isSensitive(a) || !isTextField(a)) return null;
      let s; let e;
      try { s = a.selectionStart; e = a.selectionEnd; } catch { return null; }
      if (s == null || s === e) return null;
      const text = a.value.slice(s, e);
      if (text.trim().length < 2) return null;
      return { mode: 'field', el: a, start: s, end: e, text, editable: !a.readOnly && !a.disabled, rect: a.getBoundingClientRect() };
    }
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = String(sel);
    if (text.trim().length < 2) return null;
    const range = sel.getRangeAt(0).cloneRange();
    const root = editableRoot(range.commonAncestorContainer);
    if (root && isSensitive(root)) return null;
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) return null;
    return { mode: 'range', range, text, editable: !!root, rect };
  }

  function showBar() {
    if (!settings.toolbar || barBusy) return;
    const ctx = currentSelection();
    if (!ctx) { hideBar(); return; }
    selCtx = ctx;
    const root = getUI();
    root.querySelectorAll('.bar, .pop.result').forEach((n) => n.remove());
    const keep = (ev) => ev.preventDefault();
    const btn = (label, fn, title) => el('button', { onmousedown: keep, onclick: fn, title }, label);
    const bar = el('div', { class: 'bar' },
      el('span', { class: 'logo' }),
      btn('Fix', () => writeOp('fix'), 'Fix spelling and grammar'),
      btn('Rewrite', () => writeOp('rewrite'), 'Rewrite it'),
      btn('Shorten', () => writeOp('shorten'), 'Make it shorter'),
      btn('Translate', () => writeOp('translate'), `Translate to ${settings.translateTo || 'English'}`),
      el('span', { class: 'sep' }),
      ctx.mode === 'range' ? btn('Highlight', () => highlightPrompt(bar), 'Highlight and add a note') : null,
      btn('Save', () => saveSelection(), 'Save the selection to Omnex'));
    root.appendChild(bar);
    place(bar, ctx.rect, true);
  }

  async function writeOp(op) {
    const ctx = selCtx;
    if (!ctx) return;
    const bar = ui.querySelector('.bar');
    barBusy = true;
    if (bar) bar.replaceChildren(el('span', { class: 'logo' }), el('span', { class: 'busy', text: 'Working...' }));
    try {
      const params = { op, text: ctx.text, context: op === 'translate' ? `Translate to ${settings.translateTo || 'English'}.` : pageSnippet(1500) };
      if (op === 'translate') params.lang = settings.translateTo || 'English';
      const r = await call('write.assist', params);
      const out = String(r?.text ?? '');
      barBusy = false;
      if (ctx.editable) {
        replaceSelection(ctx, out);
        hideBar();
        toast('Replaced.');
      } else {
        showResult(out, ctx.rect);
      }
    } catch (e) {
      barBusy = false;
      hideBar();
      toast(String(e.message || e));
    }
  }

  function showResult(text, rect) {
    const root = getUI();
    root.querySelectorAll('.bar, .pop.result').forEach((n) => n.remove());
    const pop = el('div', { class: 'pop result' },
      el('div', { class: 'out', text }),
      el('div', { class: 'row' },
        el('button', { onclick: () => { navigator.clipboard.writeText(text).then(() => toast('Copied.')).catch(() => toast('Copy failed.')); } }, 'Copy'),
        el('button', { class: 'pri', onclick: () => pop.remove() }, 'Done')));
    root.appendChild(pop);
    place(pop, rect, false);
  }

  async function saveSelection() {
    const ctx = selCtx;
    if (!ctx) return;
    hideBar();
    try {
      await call('save.page', { url: location.href, title: document.title, text: pageSnippet(20000), selection: ctx.text, target: 'notes' });
      toast('Saved to Omnex Notes.');
    } catch (e) { toast(String(e.message || e)); }
  }

  // 5.12 (BRW-02): only the owner's own mouse and keys bring up the toolbar.
  document.addEventListener('mouseup', (ev) => { if (ev.isTrusted && !fromUI(ev)) setTimeout(showBar, 10); }, true);
  document.addEventListener('keyup', (ev) => { if (ev.isTrusted && ev.shiftKey && !fromUI(ev)) setTimeout(showBar, 10); }, true);
  document.addEventListener('mousedown', (ev) => { if (!fromUI(ev)) { hideBar(); hidePops(); } }, true);
  addEventListener('scroll', () => { if (!barBusy) hideBar(); }, { passive: true, capture: true });

  // ------------------------------------------------------------ highlights

  function textIndex() {
    const nodes = [];
    const chars = [];
    const mapN = [];
    const mapO = [];
    const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION|TEMPLATE)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let n = w.nextNode(); n && chars.length < 2_000_000; n = w.nextNode()) {
      const t = n.nodeValue;
      const ni = nodes.length;
      nodes.push(n);
      for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === ' ' || c === '\f') continue;
        chars.push(c); mapN.push(ni); mapO.push(i);
      }
    }
    return { flat: chars.join(''), nodes, mapN, mapO };
  }

  const squash = (s) => String(s || '').replace(/[\s ]+/g, '');

  function findRange(text, anchor, idx) {
    const needle = squash(text);
    if (!needle) return null;
    const { flat, nodes, mapN, mapO } = idx || textIndex();
    const hits = [];
    for (let i = flat.indexOf(needle); i >= 0 && hits.length < 50; i = flat.indexOf(needle, i + 1)) hits.push(i);
    if (!hits.length) return null;
    let best = hits[0];
    if (hits.length > 1 && anchor) {
      const pre = squash(anchor.prefix);
      const suf = squash(anchor.suffix);
      let bestScore = -1;
      for (const h of hits) {
        let score = 0;
        const before = flat.slice(Math.max(0, h - pre.length), h);
        const after = flat.slice(h + needle.length, h + needle.length + suf.length);
        for (let k = 1; k <= before.length && before[before.length - k] === pre[pre.length - k]; k++) score++;
        for (let k = 0; k < after.length && after[k] === suf[k]; k++) score++;
        if (score > bestScore) { bestScore = score; best = h; }
      }
    }
    const end = best + needle.length - 1;
    const r = document.createRange();
    r.setStart(nodes[mapN[best]], mapO[best]);
    r.setEnd(nodes[mapN[end]], mapO[end] + 1);
    return r;
  }

  function anchorFor(range) {
    const idx = textIndex();
    const needle = squash(String(range));
    // Where the selection starts in the squashed text: count squashed chars before the range start.
    const pre = document.createRange();
    pre.setStart(document.body || document.documentElement, 0);
    pre.setEnd(range.startContainer, range.startOffset);
    const at = squash(pre.toString()).length;
    let pos = idx.flat.indexOf(needle, Math.max(0, at - 40));
    if (pos < 0) pos = idx.flat.indexOf(needle);
    if (pos < 0) return { prefix: '', suffix: '' };
    return { prefix: idx.flat.slice(Math.max(0, pos - 40), pos), suffix: idx.flat.slice(pos + needle.length, pos + needle.length + 40) };
  }

  function wrapRange(range, hl) {
    const segs = [];
    const rootNode = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
    const w = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
    const list = rootNode.nodeType === 3 ? [rootNode] : [];
    for (let n = w.nextNode(); n; n = w.nextNode()) list.push(n);
    for (const n of list) {
      if (!range.intersectsNode(n)) continue;
      const s = n === range.startContainer ? range.startOffset : 0;
      const e = n === range.endContainer ? range.endOffset : n.nodeValue.length;
      if (e > s && n.nodeValue.slice(s, e).trim()) segs.push([n, s, e]);
    }
    const marks = [];
    for (const [n, s, e] of segs) {
      let t = n;
      if (s > 0) t = t.splitText(s);
      if (e - s < t.nodeValue.length) t.splitText(e - s);
      const m = document.createElement('mark');
      m.className = `omnex-hl omnex-hl-${/^[a-z]+$/.test(hl.color || '') ? hl.color : 'violet'}`;
      m.setAttribute('data-omnex-hl', String(hl.id ?? ''));
      if (hl.note) m.title = hl.note;
      t.parentNode.insertBefore(m, t);
      m.appendChild(t);
      marks.push(m);
    }
    return marks;
  }

  function unwrapHighlight(id) {
    document.querySelectorAll(`mark.omnex-hl[data-omnex-hl="${CSS.escape(String(id))}"]`).forEach((m) => {
      const p = m.parentNode;
      while (m.firstChild) p.insertBefore(m.firstChild, m);
      m.remove();
      p.normalize();
    });
  }

  function highlightPrompt(bar) {
    const ctx = selCtx;
    if (!ctx || ctx.mode !== 'range') return;
    barBusy = true;
    const input = el('input', { placeholder: 'Add a note (optional)', maxlength: '500' });
    const save = async () => {
      const note = input.value.trim();
      barBusy = false;
      hideBar();
      try {
        const anchor = anchorFor(ctx.range);
        const r = await call('highlight.save', { url: pageKey(location.href), text: ctx.text, note, color: 'violet', anchor });
        wrapRange(ctx.range, { id: r?.id ?? '', note, color: 'violet' });
        getSelection()?.removeAllRanges();
        toast('Highlight saved to Omnex.');
      } catch (e) { toast(String(e.message || e)); }
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') save();
      if (ev.key === 'Escape') { barBusy = false; hideBar(); }
    });
    bar.replaceChildren(el('span', { class: 'logo' }), input,
      el('button', { onclick: save }, 'Save'),
      el('button', { onclick: () => { barBusy = false; hideBar(); } }, 'Cancel'));
    setTimeout(() => input.focus(), 0);
  }

  function hidePops() {
    ui?.querySelectorAll('.pop.hl').forEach((n) => n.remove());
  }

  document.addEventListener('click', (ev) => {
    const m = ev.target?.closest?.('mark.omnex-hl');
    if (!m || recording) return;
    const id = m.getAttribute('data-omnex-hl');
    const root = getUI();
    hidePops();
    const pop = el('div', { class: 'pop hl' },
      el('div', { class: 'note', text: m.title ? `Note: ${m.title}` : 'Saved in Omnex.' }),
      el('div', { class: 'row' },
        el('button', {
          onclick: async () => {
            pop.remove();
            try { await call('highlight.delete', { id, url: pageKey(location.href) }); unwrapHighlight(id); toast('Highlight removed.'); } catch (e) { toast(String(e.message || e)); }
          },
        }, 'Remove'),
        el('button', { class: 'pri', onclick: () => pop.remove() }, 'Close')));
    pop.style.width = '260px';
    root.appendChild(pop);
    place(pop, m.getBoundingClientRect(), false);
  }, true);

  async function restoreHighlights() {
    if (!/^https?:|^file:/.test(location.protocol)) return;
    const key = pageKey(location.href);
    const idx = (await chrome.storage.local.get({ hlIndex: {} })).hlIndex;
    if (!idx || !idx[key]) return;
    let list;
    try { list = await call('highlight.list', { url: key }); } catch { return; }
    if (!Array.isArray(list) || !list.length) return;
    let left = list.filter((h) => h && h.text);
    for (const delay of [0, 2500, 7000]) {
      if (!left.length) break;
      if (delay) await new Promise((r) => setTimeout(r, delay));
      const tIdx = textIndex();
      const still = [];
      for (const h of left) {
        if (document.querySelector(`mark.omnex-hl[data-omnex-hl="${CSS.escape(String(h.id ?? ''))}"]`)) continue;
        const r = findRange(h.text, h.anchor, tIdx);
        if (r) { wrapRange(r, h); } else still.push(h);
      }
      left = still;
    }
  }

  // ------------------------------------------------------------ "/" commands

  const WRITE_ACTIONS = [
    { op: 'fix', label: 'Fix writing', hint: 'spelling, grammar' },
    { op: 'rewrite', label: 'Rewrite', hint: 'clearer' },
    { op: 'shorten', label: 'Shorten', hint: 'shorter' },
    { op: 'translate', label: 'Translate', hint: '' },
    { op: 'reply', label: 'Draft a reply', hint: 'uses this page' },
  ];
  let slash = null; // { el, query, items, index, node }
  let shortcutCache = { at: 0, list: [] };

  function textBeforeCaret(e) {
    if (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') {
      try { return e.value.slice(0, e.selectionStart); } catch { return ''; }
    }
    const s = getSelection();
    if (!s || !s.rangeCount || !s.isCollapsed) return '';
    const r = s.getRangeAt(0);
    return r.startContainer.nodeType === 3 ? r.startContainer.nodeValue.slice(0, r.startOffset) : '';
  }

  async function shortcuts() {
    if (Date.now() - shortcutCache.at < 60_000) return shortcutCache.list;
    try {
      const l = await call('shortcut.list', {});
      shortcutCache = { at: Date.now(), list: Array.isArray(l) ? l : (l?.shortcuts || []) };
    } catch { shortcutCache = { at: Date.now() - 45_000, list: [] }; }
    return shortcutCache.list;
  }

  function closeSlash() {
    slash?.node?.remove();
    slash = null;
  }

  async function openSlash(field, query, slashes = 1) {
    const q = query.toLowerCase();
    const list = await shortcuts();
    if (!slash || slash.el !== field) slash = { el: field, index: 0, moved: false };
    slash.query = query;
    slash.slashes = slashes;
    const writes = WRITE_ACTIONS.filter((a) => !q || a.op.startsWith(q) || a.label.toLowerCase().includes(q))
      .map((a) => ({ kind: 'write', ...a, hint: a.op === 'translate' ? `to ${settings.translateTo || 'English'}` : a.hint }));
    const shorts = list.filter((s) => {
      const name = String(s.name || '').toLowerCase();
      const trig = String(s.trigger || '').toLowerCase().replace(/^\//, '');
      return !q || name.includes(q) || trig.startsWith(q);
    }).slice(0, 12).map((s) => ({ kind: 'shortcut', id: s.id, label: s.name || 'Shortcut', trigger: String(s.trigger || '').toLowerCase().replace(/^\//, ''), hint: s.trigger ? `/${String(s.trigger).replace(/^\//, '')}` : '' }));
    slash.items = [...shorts, ...writes];
    if (slash.index >= slash.items.length) slash.index = 0;
    renderSlash();
  }

  function renderSlash() {
    if (!slash) return;
    const root = getUI();
    slash.node?.remove();
    const items = slash.items;
    const node = el('div', { class: 'menu' });
    const shorts = items.filter((i) => i.kind === 'shortcut');
    const writes = items.filter((i) => i.kind === 'write');
    const row = (it) => el('button', {
      class: items.indexOf(it) === slash.index ? 'on' : '',
      onmousedown: (ev) => ev.preventDefault(),
      onclick: (ev) => { if (ev.isTrusted) pickSlash(it); },
    }, it.label, it.hint ? el('small', { text: it.hint }) : null);
    if (shorts.length) node.append(el('div', { class: 'cap', text: 'Your shortcuts' }), ...shorts.map(row));
    if (writes.length) node.append(el('div', { class: 'cap', text: 'Omnex writing' }), ...writes.map(row));
    if (!items.length) node.append(el('div', { class: 'empty', text: 'No match. Esc to close.' }));
    root.appendChild(node);
    slash.node = node;
    let rect = slash.el.getBoundingClientRect();
    if (slash.el.isContentEditable) {
      const s = getSelection();
      if (s && s.rangeCount) { const rr = s.getRangeAt(0).getBoundingClientRect(); if (rr.width || rr.height) rect = rr; }
    }
    node.style.left = `${Math.round(Math.max(6, Math.min(innerWidth - 270, rect.left)))}px`;
    const below = rect.bottom + 6;
    node.style.top = `${Math.round(below + 300 > innerHeight ? Math.max(6, rect.top - 306) : below)}px`;
  }

  function removeSlashToken(e, n) {
    if (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') {
      const end = e.selectionStart;
      e.setSelectionRange(Math.max(0, end - n), end);
      if (!document.execCommand('delete')) { e.setRangeText('', Math.max(0, end - n), end, 'end'); e.dispatchEvent(new Event('input', { bubbles: true })); }
      return;
    }
    const s = getSelection();
    for (let i = 0; i < n; i++) s.modify('extend', 'backward', 'character');
    document.execCommand('delete');
  }

  async function pickSlash(it) {
    if (!slash) return;
    const field = slash.el;
    const n = slash.query.length + (slash.slashes || 1);
    closeSlash();
    removeSlashToken(field, n);
    if (it.kind === 'shortcut') {
      try { await call('shortcut.run', { id: it.id }); toast(`Started "${it.label}" in Omnex.`); } catch (e) { toast(String(e.message || e)); }
      return;
    }
    const text = fieldText(field);
    if (!text.trim() && it.op !== 'reply') { toast('Type some text first.'); return; }
    toast('Omnex is writing...', 60_000);
    try {
      const params = { op: it.op, text, context: it.op === 'reply' ? pageSnippet(6000) : (it.op === 'translate' ? `Translate to ${settings.translateTo || 'English'}.` : undefined) };
      if (it.op === 'translate') params.lang = settings.translateTo || 'English';
      const r = await call('write.assist', params);
      if (isSensitive(field)) return;
      setFieldText(field, String(r?.text ?? ''));
      toast('Done.');
    } catch (e) { toast(String(e.message || e)); }
  }

  // 5.12 (BRW-15): apps with their own "/" commands get Omnex's menu with "//" instead.
  const OWN_SLASH = /(^|\.)(slack\.com|discord\.com|notion\.so|notion\.site|github\.com|gitlab\.com|linear\.app|teams\.microsoft\.com|teams\.live\.com|app\.asana\.com|trello\.com|atlassian\.net|figma\.com|chat\.google\.com|mattermost\.com|zulipchat\.com|claude\.ai|chatgpt\.com)$/.test(location.hostname);
  const SLASH_RE = OWN_SLASH ? /(?:^|\s)\/\/([\w-]{0,24})$/ : /(?:^|\s)\/([\w-]{0,24})$/;

  document.addEventListener('input', (ev) => {
    // 5.12 (BRW-02): only the owner's own typing opens the menu, never a script's fake event.
    if (!ev.isTrusted || !settings.slash || fromUI(ev)) return;
    let t = ev.composedPath()[0];
    if (t && t.nodeType === 1 && t.isContentEditable) t = editableRoot(t);
    if (!t || !isTextField(t) || isSensitive(t) || t.type === 'password') { closeSlash(); return; }
    const m = textBeforeCaret(t).match(SLASH_RE);
    if (!m) { closeSlash(); return; }
    openSlash(t, m[1], OWN_SLASH ? 2 : 1);
  }, true);

  document.addEventListener('keydown', (ev) => {
    if (!slash || !slash.node || !ev.isTrusted) return;
    const k = ev.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      slash.index = (slash.index + (k === 'ArrowDown' ? 1 : -1) + slash.items.length) % Math.max(1, slash.items.length);
      slash.moved = true;
      renderSlash();
    } else if ((k === 'Enter' || k === 'Tab') && slash.items.length) {
      // 5.12 (BRW-15): Enter and Tab belong to the site unless the owner picked in the menu with the arrows
      // or typed an item's exact word (/fix, /invoice).
      const q = String(slash.query || '').toLowerCase();
      const exact = q ? slash.items.find((i) => i.op === q || (i.trigger && i.trigger === q)) : null;
      if (!slash.moved && !exact) { closeSlash(); return; }
      pickSlash(slash.moved ? slash.items[slash.index] : exact);
    } else if (k === 'Escape') {
      closeSlash();
    } else return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);

  document.addEventListener('focusout', () => setTimeout(() => { if (slash && deepActive() !== slash.el && !slash.el.contains(deepActive())) closeSlash(); }, 150), true);

  // ------------------------------------------------------------ Draft reply (Gmail, Outlook)

  const MAIL = /^(mail\.google\.com|outlook\.(office|office365|live)\.com)$/.test(location.host);
  const drafts = new Map(); // editor -> button

  function threadText() {
    const parts = [];
    const subj = document.querySelector('h2.hP, [role="heading"][aria-level="2"]')?.innerText;
    if (subj) parts.push(`Subject: ${subj}`);
    const msgs = [...document.querySelectorAll('div.a3s, div[aria-label="Message body"]:not([contenteditable="true"]), div[role="document"]')]
      .filter((m) => !m.isContentEditable && !m.closest('[contenteditable="true"]'));
    for (const m of msgs.slice(-4)) parts.push(m.innerText);
    let t = parts.join('\n\n---\n\n');
    if (t.length < 40) t = document.querySelector('[role="main"]')?.innerText || pageSnippet(8000);
    return t.slice(-8000);
  }

  function ownTextRange(ed) {
    const r = document.createRange();
    r.setStart(ed, 0);
    const quote = ed.querySelector('.gmail_quote, .gmail_extra, #divRplyFwdMsg, [id^="divRplyFwdMsg"], #appendonsend, .gmail_signature_prefix');
    if (quote) {
      let top = quote;
      while (top.parentNode && top.parentNode !== ed) top = top.parentNode;
      r.setEndBefore(top);
    } else r.setEnd(ed, ed.childNodes.length);
    return r;
  }

  async function draftReply(ed, btn) {
    btn.disabled = true;
    btn.textContent = 'Drafting...';
    try {
      const own = ownTextRange(ed);
      const notes = own.toString().trim();
      const r = await call('write.assist', { op: 'reply', text: notes, context: threadText() });
      const reply = String(r?.text ?? '');
      ed.focus();
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(ownTextRange(ed));
      if (!document.execCommand('insertText', false, `${reply}\n`)) {
        const rr = ownTextRange(ed);
        rr.deleteContents();
        rr.insertNode(document.createTextNode(reply));
      }
      toast('Draft ready. Read it, then send it yourself.');
    } catch (e) {
      toast(String(e.message || e));
    } finally {
      btn.disabled = false;
      btn.replaceChildren(el('span', { class: 'logo' }), 'Draft reply');
    }
  }

  function scanCompose() {
    if (!settings.draftReply) {
      for (const [, b] of drafts) b.remove();
      drafts.clear();
      return;
    }
    const eds = document.querySelectorAll('div[contenteditable="true"][g_editable="true"], div[contenteditable="true"][aria-label*="message body" i]');
    for (const ed of eds) {
      if (drafts.has(ed)) continue;
      const btn = el('button', { class: 'draft', title: 'Omnex drafts a reply here. It never sends.' }, el('span', { class: 'logo' }), 'Draft reply');
      btn.addEventListener('mousedown', (ev) => ev.preventDefault());
      btn.addEventListener('click', () => draftReply(ed, btn));
      getUI().appendChild(btn);
      drafts.set(ed, btn);
    }
    for (const [ed, b] of drafts) {
      if (!ed.isConnected) { b.remove(); drafts.delete(ed); continue; }
      const r = ed.getBoundingClientRect();
      const show = r.width > 80 && r.height > 20 && r.bottom > 0 && r.top < innerHeight;
      b.style.display = show ? '' : 'none';
      if (show) {
        b.style.top = `${Math.round(Math.max(4, r.top + 6))}px`;
        b.style.left = `${Math.round(r.right - (b.offsetWidth || 110) - 10)}px`;
      }
    }
  }

  if (MAIL) {
    setInterval(scanCompose, 1200);
    addEventListener('scroll', () => requestAnimationFrame(scanCompose), { passive: true, capture: true });
    addEventListener('resize', () => requestAnimationFrame(scanCompose));
  }

  // ------------------------------------------------------------ fill form from the Omnex profile

  const FIELD_RULES = [
    ['email', /e-?mail/i, ['email']],
    ['tel', /phone|mobile|\btel\b|cell/i, ['phone', 'tel', 'mobile']],
    ['given-name', /first.?name|given.?name|\bfname\b|forename/i, ['givenName', 'firstName', 'given-name']],
    ['family-name', /last.?name|surname|family.?name|\blname\b/i, ['familyName', 'lastName', 'family-name']],
    ['name', /full.?name|^name$|your.?name|\bname\b/i, ['name', 'fullName']],
    ['organization', /company|organi[sz]ation|employer|business/i, ['organization', 'company']],
    ['address-line2', /address.?(line)?.?2|apt|suite|unit|apartment/i, ['address2', 'addressLine2', 'address-line2']],
    ['street-address', /street|address.?(line)?.?1|^address$|\baddress\b/i, ['address1', 'street', 'streetAddress', 'address', 'address-line1']],
    ['address-level2', /\bcity\b|town|locality/i, ['city', 'address-level2']],
    ['address-level1', /\bstate\b|province|region|county/i, ['state', 'region', 'address-level1']],
    ['postal-code', /zip|postal|post.?code/i, ['postalCode', 'zip', 'postal-code']],
    ['country', /country/i, ['country', 'country-name']],
    ['bday', /birth|\bdob\b/i, ['birthday', 'bday', 'birthDate']],
    ['url', /website|homepage|\burl\b/i, ['website', 'url']],
    ['organization-title', /job.?title|position|role/i, ['jobTitle', 'title', 'organization-title']],
  ];
  const AC_ALIAS = { 'address-line1': 'street-address', 'country-name': 'country', 'tel-national': 'tel', 'additional-name': null };

  function profileValue(profile, keys) {
    for (const k of keys) if (profile[k] != null && String(profile[k]).trim()) return String(profile[k]);
    return '';
  }

  function fillForm({ profile }) {
    const p = profile || {};
    if (!p.name && (p.givenName || p.firstName)) p.name = [p.givenName || p.firstName, p.familyName || p.lastName].filter(Boolean).join(' ');
    const fields = [...document.querySelectorAll('input, textarea, select')].filter((e) => vis(e) && !e.disabled && !e.readOnly);
    const filled = [];
    let skipped = 0;
    for (const e of fields) {
      const type = (e.getAttribute('type') || '').toLowerCase();
      if (/^(hidden|submit|button|reset|file|image|checkbox|radio|password|range|color)$/.test(type)) continue;
      if (isSensitive(e)) { skipped++; continue; }
      if (e.tagName !== 'SELECT' && String(e.value || '').trim()) continue;
      const ac = (e.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).pop();
      let rule = null;
      const acName = AC_ALIAS[ac] !== undefined ? AC_ALIAS[ac] : ac;
      if (acName) rule = FIELD_RULES.find((r) => r[0] === acName);
      if (!rule && ac !== 'off' && ac && AC_ALIAS[ac] === null) continue;
      if (!rule) {
        const hay = [e.getAttribute('name'), e.id, e.getAttribute('placeholder'), e.getAttribute('aria-label'), e.labels?.[0]?.innerText].filter(Boolean).join(' ');
        if (type === 'email') rule = FIELD_RULES[0];
        else if (type === 'tel') rule = FIELD_RULES[1];
        else rule = FIELD_RULES.find((r) => r[1].test(hay));
      }
      if (!rule) continue;
      const v = profileValue(p, rule[2]);
      if (!v) continue;
      if (e.tagName === 'SELECT') {
        const want = v.toLowerCase();
        const o = [...e.options].find((x) => x.text.trim().toLowerCase() === want || x.value.toLowerCase() === want);
        if (!o || e.value === o.value) continue;
        setNativeValue(e, o.value);
      } else {
        e.focus();
        setNativeValue(e, v);
      }
      filled.push(labelOf(e) || rule[0]);
    }
    deepActive()?.blur?.();
    return { ok: true, filled: filled.length, fields: filled, skipped, msg: filled.length ? `Filled ${filled.length} field${filled.length === 1 ? '' : 's'}. Check them before you submit.` : 'No empty fields matched your profile.' };
  }

  // ------------------------------------------------------------ recorder

  let recording = false;
  const recValues = new WeakMap();
  let recCount = 0;
  let editFocus = null;

  function cssPath(e) {
    if (!e || e.nodeType !== 1) return '';
    if (e.id && !/\d{3,}|[:.]/.test(e.id) && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) return `#${CSS.escape(e.id)}`;
    const parts = [];
    let cur = e;
    for (let depth = 0; cur && cur.nodeType === 1 && depth < 4; depth++) {
      let part = cur.tagName.toLowerCase();
      const name = cur.getAttribute('name');
      const aria = cur.getAttribute('aria-label');
      if (name) part += `[name="${CSS.escape(name)}"]`;
      else if (aria && aria.length < 40) part += `[aria-label="${CSS.escape(aria)}"]`;
      else if (cur.parentElement) {
        const same = [...cur.parentElement.children].filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      if (cur.id && !/\d{3,}|[:.]/.test(cur.id)) { parts[0] = `#${CSS.escape(cur.id)}${parts[0].slice(cur.tagName.length)}`; break; }
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  function describe(e) {
    return {
      tag: e.tagName.toLowerCase(),
      type: (e.getAttribute('type') || '').toLowerCase() || undefined,
      role: e.getAttribute('role') || undefined,
      name: e.getAttribute('name') || undefined,
      text: isTextField(e) ? undefined : clip(e.innerText || e.value, 60) || undefined,
      selector: cssPath(e),
    };
  }

  function step(s) {
    recCount++;
    const n = ui?.querySelector('.rec .n');
    if (n) n.textContent = `${recCount} step${recCount === 1 ? '' : 's'}`;
    chrome.runtime.sendMessage({ omnex: 'rec.step', step: { ...s, url: location.href, title: document.title } }).catch(() => {});
  }

  function recordValue(t) {
    if (!t || !isTextField(t)) return;
    const value = t.isContentEditable ? t.innerText : t.value;
    if (recValues.get(t) === value) return;
    recValues.set(t, value);
    const sens = isSensitive(t) || t.type === 'password';
    step({ op: 'type', label: labelOf(t) || 'text field', text: sens ? '' : String(value).slice(0, 500), masked: sens || undefined, target: describe(t) });
  }

  function onRecClick(ev) {
    if (fromUI(ev) || !ev.isTrusted) return;
    const t0 = ev.composedPath()[0];
    if (!t0 || t0.nodeType !== 1) return;
    const t = t0.closest(ACTIONABLE) || (getComputedStyle(t0).cursor === 'pointer' ? t0 : null);
    if (!t) return; // plain text or empty space, not a step
    if (isTextField(t) || t.tagName === 'SELECT' || t.tagName === 'OPTION') return;
    if (t.type === 'checkbox' || t.type === 'radio') return; // recorded on change
    step({ op: 'click', label: labelOf(t) || clip(t.innerText, 60) || t.tagName.toLowerCase(), target: describe(t) });
  }

  function onRecChange(ev) {
    if (fromUI(ev)) return;
    const t = ev.composedPath()[0];
    if (!t || t.nodeType !== 1) return;
    if (t.tagName === 'SELECT') {
      if (isSensitive(t)) { step({ op: 'select', label: labelOf(t), text: '', masked: true, target: describe(t) }); return; }
      step({ op: 'select', label: labelOf(t) || 'dropdown', text: clip(t.selectedOptions?.[0]?.text, 80), target: describe(t) });
    } else if (t.type === 'checkbox' || t.type === 'radio') {
      step({ op: 'check', label: labelOf(t) || t.type, text: t.checked ? 'on' : 'off', target: describe(t) });
    } else recordValue(t);
  }

  function onRecKey(ev) {
    if (fromUI(ev) || ev.key !== 'Enter' || ev.shiftKey) return;
    const t = ev.composedPath()[0];
    if (!t || !isTextField(t) || t.tagName === 'TEXTAREA') return;
    recordValue(t);
    step({ op: 'enter', label: labelOf(t) || 'text field', target: describe(t) });
  }

  function onRecFocusIn(ev) {
    const t = ev.composedPath()[0];
    editFocus = t && t.nodeType === 1 && t.isContentEditable ? editableRoot(t) : null;
  }

  function onRecFocusOut() {
    if (editFocus) recordValue(editFocus);
    editFocus = null;
  }

  function recStart() {
    if (recording) return { ok: true };
    recording = true;
    recCount = 0;
    document.addEventListener('click', onRecClick, true);
    document.addEventListener('change', onRecChange, true);
    document.addEventListener('keydown', onRecKey, true);
    document.addEventListener('focusin', onRecFocusIn, true);
    document.addEventListener('focusout', onRecFocusOut, true);
    const root = getUI();
    root.querySelector('.rec')?.remove();
    root.appendChild(el('div', { class: 'rec' },
      el('span', { class: 'dot' }), el('span', { text: 'Omnex is recording' }), el('span', { class: 'n', text: 'ready' }),
      el('button', { onclick: () => chrome.runtime.sendMessage({ omnex: 'rec.stop' }).catch(() => {}) }, 'Stop')));
    return { ok: true };
  }

  function recStop() {
    if (!recording) return { ok: true };
    recording = false;
    document.removeEventListener('click', onRecClick, true);
    document.removeEventListener('change', onRecChange, true);
    document.removeEventListener('keydown', onRecKey, true);
    document.removeEventListener('focusin', onRecFocusIn, true);
    document.removeEventListener('focusout', onRecFocusOut, true);
    ui?.querySelector('.rec')?.remove();
    return { ok: true };
  }

  // ------------------------------------------------------------ element picker (page watches)

  function pick() {
    return new Promise((resolve) => {
      const root = getUI();
      const box = el('div', { class: 'pickbox' });
      const hint = el('div', { class: 'pickhint', text: 'Click the part of the page to watch. Esc cancels.' });
      root.append(box, hint);
      let cur = null;
      const move = (ev) => {
        if (fromUI(ev)) return;
        cur = deepFromPoint(ev.clientX, ev.clientY);
        if (!cur || cur === uiHost) return;
        const r = cur.getBoundingClientRect();
        Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      };
      const done = (res) => {
        document.removeEventListener('mousemove', move, true);
        document.removeEventListener('click', click, true);
        document.removeEventListener('keydown', key, true);
        box.remove();
        hint.remove();
        resolve(res);
      };
      const click = (ev) => {
        if (fromUI(ev)) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        const t = cur || ev.target;
        done({ ok: true, selector: cssPath(t), text: clip(t.innerText, 200), url: location.href });
      };
      const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); done({ ok: false, cancelled: true }); } };
      document.addEventListener('mousemove', move, true);
      document.addEventListener('click', click, true);
      document.addEventListener('keydown', key, true);
    });
  }

  // ------------------------------------------------------------ translate in place

  const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, blockquote, figcaption, caption, summary, label, button, a, span, div';
  const INLINE_OK = /^(B|I|EM|STRONG|SMALL|SUP|SUB|CODE|BR|ABBR|MARK|U|S|SPAN|TIME)$/;
  const originals = [];

  /** Units to translate: whole blocks of plain text, or just a label's own words when it wraps a control. */
  function translatable() {
    const out = [];
    const seen = new Set();
    let total = 0;
    for (const e of document.body.querySelectorAll(BLOCKS)) {
      if (out.length >= 220 || total > 14000) break;
      if (e.closest('script, style, noscript, textarea, [contenteditable="true"], code, pre, omnex-ui')) continue;
      if ([...e.children].some((c) => !INLINE_OK.test(c.tagName))) {
        if (e.tagName === 'LABEL' && vis(e)) {
          const tn = [...e.childNodes].find((c) => c.nodeType === 3 && /\p{L}/u.test(c.nodeValue));
          if (tn) { out.push({ node: tn, text: clip(tn.nodeValue, 300) }); total += tn.nodeValue.length; }
        }
        continue;
      }
      if ((e.tagName === 'SPAN' || e.tagName === 'DIV') && [...e.childNodes].every((c) => c.nodeType !== 3 || !c.nodeValue.trim())) continue;
      const parent = e.parentElement?.closest(BLOCKS);
      if (parent && seen.has(parent)) continue;
      const t = clip(e.innerText, 1500);
      if (t.length < 2 || !/\p{L}/u.test(t) || !vis(e)) continue;
      out.push({ el: e, text: t });
      seen.add(e);
      total += t.length;
    }
    return out;
  }

  async function translatePage({ lang }) {
    const target = lang || settings.translateTo || 'English';
    const units = translatable();
    if (!units.length) return { ok: false, msg: 'No text to translate here.' };
    toast(`Translating to ${target}...`, 120_000);
    let done = 0;
    for (let i = 0; i < units.length;) {
      const batch = [];
      let size = 0;
      while (i < units.length && (size < 3500 || !batch.length)) {
        batch.push(units[i]);
        size += units[i].text.length;
        i++;
      }
      const text = batch.map((u, k) => `[[${k + 1}]] ${u.text}`).join('\n');
      let out;
      try {
        out = await call('write.assist', { op: 'translate', text, lang: target, context: `Translate to ${target}. Keep every [[n]] marker at the start of its line, in the same order, and add nothing else.` });
      } catch (e) {
        toast(String(e.message || e));
        return { ok: false, msg: String(e.message || e), translated: done };
      }
      const got = new Map();
      for (const m of String(out?.text || '').matchAll(/\[\[(\d+)\]\]\s*([\s\S]*?)(?=\s*\[\[\d+\]\]|$)/g)) got.set(Number(m[1]), m[2].trim());
      batch.forEach((u, k) => {
        const tr = got.get(k + 1);
        if (!tr) return;
        if (u.node) {
          const orig = u.node.nodeValue;
          const [, lead, trail] = orig.match(/^(\s*)[\s\S]*?(\s*)$/);
          originals.push({ node: u.node, value: orig });
          u.node.nodeValue = lead + tr + trail;
        } else {
          originals.push({ el: u.el, kids: [...u.el.childNodes] }); // the page's own nodes, put back as they were
          u.el.textContent = tr;
        }
        done++;
      });
    }
    const root = getUI();
    root.querySelector('.pill')?.remove();
    root.appendChild(el('div', { class: 'pill' },
      el('span', { text: `Translated to ${target} by Omnex` }),
      el('button', { onclick: (ev) => { restoreOriginal(); ev.currentTarget.parentElement.remove(); } }, 'Show original')));
    toast(done ? `Translated ${done} parts.` : 'Omnex sent back no usable translation.');
    return { ok: done > 0, translated: done, msg: done ? `Translated ${done} parts of the page.` : 'No usable translation came back.' };
  }

  function restoreOriginal() {
    for (const o of originals.splice(0).reverse()) {
      if (o.node) o.node.nodeValue = o.value;
      else if (o.el.isConnected) o.el.replaceChildren(...o.kids);
    }
  }

  // ------------------------------------------------------------ browsing memory (opt-in, off by default)

  (function browsingMemory() {
    if (!/^https?:$/.test(location.protocol)) return;
    let seen = 0;
    let last = document.visibilityState === 'visible' ? Date.now() : 0;
    let sent = false;
    const tick = () => {
      if (sent) return;
      if (document.visibilityState === 'visible') {
        if (last) seen += Date.now() - last;
        last = Date.now();
      } else last = 0;
      if (seen < 30_000 || !settings.omnexSettings?.browsingMemory) return;
      sent = true;
      const desc = document.querySelector('meta[name="description"]')?.content || '';
      call('memory.add', {
        fact: `Read "${clip(document.title, 140)}"`,
        source: location.href,
        title: clip(document.title, 200),
        excerpt: clip(desc || document.body?.innerText, 600),
      }).catch(() => {});
    };
    setInterval(tick, 5000);
    document.addEventListener('visibilitychange', tick);
  })();

  // ------------------------------------------------------------ 5.14 (N189) learn from pages I read (opt-in, off by default)
  // After 30 seconds of reading, the page's main text goes to Omnex on this PC, which files it for the home AI.
  // Never in private windows or on pages with password or card fields; lib/learn.js has the other skip rules.

  (function learnFromPages() {
    const L = globalThis.OmnexLearn;
    const incognito = !!chrome.extension?.inIncognitoContext;
    if (!L || incognito || !/^https?:$/.test(location.protocol)) return;
    const reader = L.createReader();
    const secretFields = () => [...document.querySelectorAll('input, textarea, select, [contenteditable=""], [contenteditable=true]')].some(isSensitive);
    let busy = false;
    const tick = () => {
      const o = settings.omnexSettings || {};
      const url = location.href;
      const act = reader.step({ now: Date.now(), visible: document.visibilityState === 'visible', url, on: !!o.learnPages });
      if (act !== 'send' || busy) return;
      const why = L.skipReason({ on: !!o.learnPages, incognito, url, scope: o.learnScope, sites: o.learnSites, blockedSites: o.blockedSites, never: o.learnNever, secretFields: secretFields() });
      if (why) return;
      busy = true;
      call('learn.page', { url, title: clip(document.title, 200), text: L.mainText(document, 100_000), secretFields: false })
        .catch(() => {})
        .finally(() => { busy = false; });
    };
    setInterval(tick, 5000);
    document.addEventListener('visibilitychange', tick);
  })();

  // ------------------------------------------------------------ messages from the service worker

  const HANDLERS = {
    read: (m) => read(m.maxChars),
    locate,
    prepType,
    domType,
    domClick,
    select: selectOption,
    checkState,
    focus: focusEl,
    domEnter,
    scroll: scrollPage,
    pageText,
    fillForm,
    translatePage,
    pick,
    recStart,
    recStop,
    ping: () => ({ ok: true }),
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.omnex || sender.id !== chrome.runtime.id) return false;
    const fn = HANDLERS[msg.omnex];
    if (!fn) return false;
    Promise.resolve().then(() => fn(msg)).then(
      (r) => sendResponse(r === undefined ? { ok: true } : r),
      (e) => sendResponse({ error: String((e && e.message) || e) }),
    );
    return true;
  });

  // ------------------------------------------------------------ start

  chrome.runtime.sendMessage({ omnex: 'rec.state' }).then((r) => { if (r && r.recording) recStart(); }).catch(() => {});
  setTimeout(() => restoreHighlights().catch(() => {}), 600);
})();
