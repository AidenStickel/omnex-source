// ChatGPT (chatgpt.com, chat.openai.com) chat sync, read only. Runs inside the site so requests carry
// the owner's session. Endpoints (the ones the ChatGPT web app itself uses):
//   GET /api/auth/session                                -> {accessToken}  (none: signed out)
//   GET /backend-api/conversations?offset=N&limit=100&order=updated
//                                                        -> {items: [{id, title, create_time, update_time}], total}
//   GET /backend-api/conversation/{id}                   -> {title, create_time, update_time, current_node,
//        default_model_slug, mapping: {node: {message: {id, author: {role}, recipient, create_time,
//        content: {content_type, parts}, metadata: {attachments, model_slug, is_visually_hidden_from_conversation}}, parent}}}
//   Both backend-api calls send "Authorization: Bearer <accessToken>" and "oai-device-id: <oai-did cookie>".
// DOM fallback (open conversation only): [data-message-author-role] elements (data-message-id).

(() => {
  if (globalThis.__omnexSyncChatGPT) return;
  globalThis.__omnexSyncChatGPT = true;
  const K = globalThis.__omnexSyncKit;
  const SOURCE = 'chatgpt';
  let token = null;
  let tokenAt = 0;

  const convUrl = (id) => `${location.origin}/c/${id}`;
  const currentId = () => (location.pathname.match(/\/c\/([0-9a-f-]{8,})/i) || [])[1] || '';

  async function auth() {
    if (token && Date.now() - tokenAt < 5 * 60_000) return token;
    const s = await K.getJson('/api/auth/session');
    if (!s || !s.accessToken) throw new K.HttpError(401, '/api/auth/session');
    token = s.accessToken;
    tokenAt = Date.now();
    return token;
  }

  async function api(path) {
    const t = await auth();
    const headers = { authorization: `Bearer ${t}`, 'oai-language': navigator.language || 'en-US' };
    const did = K.cookie('oai-did');
    if (did) headers['oai-device-id'] = did;
    try {
      return await K.getJson(path, headers);
    } catch (e) {
      if (e.status === 401) { token = null; }
      throw e;
    }
  }

  function meta(c) {
    return {
      id: c.id,
      title: c.title || 'Untitled',
      url: convUrl(c.id),
      created: K.iso(c.create_time),
      updated: K.iso(c.update_time || c.create_time),
      model: c.default_model_slug || null,
    };
  }

  /** Newest first; stops paging once a whole page is older than `since` (ms), minus a minute of slack. */
  async function listApi(since) {
    const out = [];
    const limit = 100;
    for (let offset = 0; offset < 5000; offset += limit) {
      const page = await api(`/backend-api/conversations?offset=${offset}&limit=${limit}&order=updated`);
      const items = page?.items || [];
      out.push(...items.map(meta));
      if (items.length < limit || (page.total != null && offset + limit >= page.total)) break;
      const oldest = Date.parse(meta(items[items.length - 1]).updated || 0);
      if (since && oldest && oldest < since - 60_000) break;
      await K.sleep(150);
    }
    return out;
  }

  function partText(p) {
    if (typeof p === 'string') return p;
    if (p && typeof p.text === 'string') return p.text;
    return '';
  }

  async function getApi(id) {
    const c = await api(`/backend-api/conversation/${id}`);
    const mapping = c.mapping || {};
    const chain = [];
    const seen = new Set();
    for (let n = mapping[c.current_node]; n && !seen.has(n.id); n = mapping[n.parent]) { seen.add(n.id); chain.push(n); }
    chain.reverse();
    const messages = [];
    let model = c.default_model_slug || null;
    for (const n of chain) {
      const m = n.message;
      if (!m || !m.author) continue;
      const role = m.author.role;
      if (role !== 'user' && role !== 'assistant') continue;
      if (role === 'assistant' && m.recipient && m.recipient !== 'all') continue; // tool calls
      if (m.metadata?.is_visually_hidden_from_conversation) continue;
      const ct = m.content?.content_type;
      if (ct && !['text', 'multimodal_text'].includes(ct)) continue;
      const parts = m.content?.parts || [];
      const text = parts.map(partText).filter(Boolean).join('\n\n');
      const att = [];
      for (const a of m.metadata?.attachments || []) att.push({ name: a.name || 'attachment', kind: a.mime_type || 'file' });
      for (const p of parts) if (p && typeof p === 'object' && /image/.test(p.content_type || '')) att.push({ name: p.asset_pointer || 'image', kind: 'image' });
      if (!text && !att.length) continue;
      if (role === 'assistant' && m.metadata?.model_slug) model = m.metadata.model_slug;
      messages.push({ id: m.id, role, text, at: K.iso(m.create_time), attachments: att.length ? att : undefined });
    }
    return { ...meta({ ...c, id: c.conversation_id || id }), model, messages };
  }

  function readDom() {
    const id = currentId();
    if (!id) return null;
    const nodes = K.topLevel(document.querySelectorAll('[data-message-author-role]'));
    const messages = nodes.map((n, i) => ({
      id: n.getAttribute('data-message-id') || `${id}-dom-${i}`,
      role: n.getAttribute('data-message-author-role') === 'user' ? 'user' : 'assistant',
      text: (n.innerText || '').trim(),
      at: null,
    })).filter((m) => m.text && ['user', 'assistant'].includes(m.role));
    const last = messages[messages.length - 1];
    const title = document.title.replace(/\s*[-|]\s*ChatGPT\s*$/i, '').trim() || 'Untitled';
    return { id, title, url: convUrl(id), created: null, updated: `dom:${messages.length}:${last ? last.text.length : 0}`, model: null, messages, via: 'dom' };
  }

  K.serve(SOURCE, {
    async list({ since }) {
      try {
        return { signedIn: true, via: 'api', conversations: await listApi(Number(since) || 0) };
      } catch (e) {
        if (e.status === 401 || e.status === 403) return { signedIn: false, conversations: [] };
        const d = readDom();
        if (!d) throw e;
        const { messages, ...m } = d;
        return { signedIn: true, via: 'dom', conversations: [m], note: String(e.message || e) };
      }
    },
    async get({ id }) {
      try {
        return { conversation: await getApi(id) };
      } catch (e) {
        if (e.status === 401 || e.status === 403 || e.status === 429) throw e;
        const d = readDom();
        if (d && d.id === id) return { conversation: d };
        throw e;
      }
    },
  });

  K.watch(SOURCE, {
    currentId,
    isStreaming: () => !!document.querySelector('[data-testid="stop-button"], button[aria-label="Stop streaming"], button[aria-label="Stop generating"]'),
  });
})();
