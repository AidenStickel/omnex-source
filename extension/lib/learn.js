// Omnex in Chrome 5.14 (N189): Learn from pages I read. The rules the content script runs before a page's
// text leaves the browser. A plain script (no imports) so it loads as a content script ahead of content.js
// and in the Node tests. Omnex checks every rule again (learn.rs) whatever this file decides.
//
// - pageKey: the address without #, the same page however it is scrolled.
// - skipReason: why a page is never sent (switch off, private window, password or card fields, not a web
//   page, the owner's blocked sites, email, work, Everbetter and other AIs, not on the owner's list).
// - createReader: counts the seconds a page is visible, starts again when the page changes, and stops when
//   the switch goes off. It says "send" once per page.
// - mainText: the page's main text (article or main, else the whole page).

(() => {
  const NEED_MS = 30_000;

  const pageKey = (url) => {
    try { const u = new URL(url); u.hash = ''; return u.href.replace(/\/$/, ''); } catch { return String(url || ''); }
  };

  const hostOf = (url) => {
    try {
      const raw = String(url || '').trim();
      const h = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.toLowerCase().replace(/\.$/, '');
      return h.startsWith('www.') ? h.slice(4) : h;
    } catch { return ''; }
  };

  const onList = (host, list) => (list || []).map(hostOf).some((d) => d && (host === d || host.endsWith(`.${d}`)));

  /** Why this page is never sent to Omnex ('' = it may be sent). */
  function skipReason({ on, incognito, url, scope, sites, blockedSites, never, secretFields }) {
    if (!on) return 'Learn from pages I read is off';
    if (incognito) return 'a private window';
    if (!/^https?:\/\//i.test(String(url || ''))) return 'not a web page';
    if (secretFields) return 'a page with password or card fields';
    const host = hostOf(url);
    if (!host || host === 'localhost' || host.endsWith('.localhost') || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('[')) return 'not a public web page';
    if (onList(host, blockedSites)) return 'a site you blocked';
    if (onList(host, never?.hosts) || (never?.words || []).some((w) => host.includes(w))) return 'a private kind of site';
    if (scope !== 'all' && !onList(host, sites)) return 'not on your list of sites';
    return '';
  }

  /** Counts visible time on one page. step() returns 'send' once, when the page was visible long enough. */
  function createReader({ needMs = NEED_MS } = {}) {
    let key = '';
    let seen = 0;
    let last = null; // when the page was last seen visible (null: not counting)
    let sent = false;
    return {
      step({ now, visible, url, on }) {
        const k = pageKey(url);
        // A new page (a link inside a single-page app, or the address changed): start again.
        if (k !== key) { key = k; seen = 0; last = null; sent = false; }
        // Switched off: forget the time read so far, so turning it back on doesn't send at once.
        if (!on) { seen = 0; last = null; return ''; }
        if (visible) {
          if (last !== null) seen += Math.max(0, now - last);
          last = now;
        } else last = null;
        if (sent || seen < needMs) return '';
        sent = true;
        return 'send';
      },
      get seen() { return seen; },
    };
  }

  /** The page's main text: an article or main area with real text, else the whole page. */
  function mainText(doc, max = 100_000) {
    const tidy = (t) => String(t || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    for (const sel of ['article', 'main', '[role="main"]']) {
      const t = tidy(doc.querySelector?.(sel)?.innerText);
      if (t.length >= 300) return t.slice(0, max);
    }
    return tidy(doc.body?.innerText).slice(0, max);
  }

  globalThis.OmnexLearn = Object.freeze({ NEED_MS, pageKey, hostOf, skipReason, createReader, mainText });
})();
