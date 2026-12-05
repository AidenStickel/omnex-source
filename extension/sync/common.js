// Shared helpers for the Claude and ChatGPT chat sync content scripts (loaded before sync/claude.js and
// sync/chatgpt.js in the same isolated world). Read only: these scripts only GET the site's own JSON
// endpoints with the page's session, or read the open conversation from the page. They never post,
// delete or change anything, and they only hand what they read to the Omnex service worker.

(() => {
  if (globalThis.__omnexSyncKit) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** ISO 8601 from an ISO string, epoch seconds (ChatGPT) or epoch milliseconds. */
  function iso(t) {
    if (t == null || t === '') return null;
    if (typeof t === 'number') return new Date(t < 1e12 ? t * 1000 : t).toISOString();
    const n = Number(t);
    if (Number.isFinite(n) && /^\d+(\.\d+)?$/.test(String(t))) return iso(n);
    const d = Date.parse(t);
    return Number.isFinite(d) ? new Date(d).toISOString() : null;
  }

  class HttpError extends Error {
    constructor(status, url) {
      super(`HTTP ${status} for ${url}`);
      this.status = status;
    }
  }

  /** Same-origin GET with the page's cookies. */
  async function getJson(path, headers) {
    const r = await fetch(path, { method: 'GET', credentials: 'include', headers: { accept: 'application/json', ...(headers || {}) } });
    if (!r.ok) throw new HttpError(r.status, path);
    return r.json();
  }

  function cookie(name) {
    const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&')}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : '';
  }

  /** Answers the service worker's sync.* messages for one site. */
  function serve(source, impl) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || sender.id !== chrome.runtime.id || msg.source !== source) return false;
      let job;
      if (msg.omnex === 'sync.list') job = impl.list(msg);
      else if (msg.omnex === 'sync.get') job = impl.get(msg);
      else if (msg.omnex === 'sync.probe') job = Promise.resolve({ ok: true, source, url: location.href });
      else return false;
      Promise.resolve(job).then(
        (r) => sendResponse(r),
        (e) => sendResponse({ error: String((e && e.message) || e), status: e && e.status }),
      );
      return true;
    });
  }

  /**
   * Tells the service worker when the owner opens a conversation or a reply finishes
   * (it debounces by 10 s and syncs only what changed).
   */
  function watch(source, { currentId, isStreaming }) {
    let lastId = currentId();
    let streaming = false;
    const poke = (why) => {
      if (!chrome.runtime?.id) return;
      chrome.runtime.sendMessage({ omnex: 'sync.poke', source, id: currentId(), why }).catch(() => {});
    };
    setInterval(() => {
      const id = currentId();
      if (id && id !== lastId) poke('opened');
      lastId = id;
      const s = isStreaming();
      if (streaming && !s) poke('reply-done');
      streaming = s;
    }, 1000);
    if (lastId) setTimeout(() => poke('opened'), 1500);
  }

  /** Message elements in document order, dropping ones nested inside another match. */
  function topLevel(nodes) {
    const list = [...nodes];
    return list.filter((n) => !list.some((o) => o !== n && o.contains(n)));
  }

  globalThis.__omnexSyncKit = { sleep, iso, getJson, cookie, serve, watch, topLevel, HttpError };
})();
