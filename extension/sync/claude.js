// Claude (claude.ai) chat sync, read only. Runs inside claude.ai so requests carry the owner's session.
// Endpoints (the ones the claude.ai web app itself uses):
//   GET /api/organizations                                         -> [{uuid, capabilities}]
//   GET /api/organizations/{org}/chat_conversations                -> [{uuid, name, created_at, updated_at, model}]
//       (fallback: /chat_conversations_v2?limit=50&offset=N        -> {data: [...]} or [...])
//   GET /api/organizations/{org}/chat_conversations/{id}?tree=True&rendering_mode=messages&render_all_tools=true
//       -> {uuid, name, model, created_at, updated_at, current_leaf_message_uuid,
//           chat_messages: [{uuid, parent_message_uuid, sender: human|assistant, text, content: [{type, text}],
//                            created_at, index, attachments: [{file_name, file_type}], files: [{file_name, file_kind}]}]}
// DOM fallback (open conversation only): [data-testid="user-message"] for the owner's messages and
// .font-claude-response / .font-claude-message / [data-testid="assistant-message"] for Claude's.

(() => {
  if (globalThis.__omnexSyncClaude) return;
  globalThis.__omnexSyncClaude = true;
  const K = globalThis.__omnexSyncKit;
  const SOURCE = 'claude';
  let org = null;

  const convUrl = (id) => `${location.origin}/chat/${id}`;
  const currentId = () => (location.pathname.match(/^\/chat\/([0-9a-f-]{8,})/i) || [])[1] || '';

  async function getOrg() {
    if (org) return org;
    const orgs = await K.getJson('/api/organizations');
    const list = Array.isArray(orgs) ? orgs : [];
    if (!list.length) throw new K.HttpError(401, '/api/organizations');
    const last = K.cookie('lastActiveOrg');
    const chat = list.filter((o) => (o.capabilities || []).includes('chat'));
    org = (list.find((o) => o.uuid === last) || chat[0] || list[0]).uuid;
    return org;
  }

  function meta(c) {
    return {
      id: c.uuid,
      title: c.name || c.summary || 'Untitled',
      url: convUrl(c.uuid),
      created: K.iso(c.created_at),
      updated: K.iso(c.updated_at || c.created_at),
      model: c.model || null,
    };
  }

  async function listApi() {
    const o = await getOrg();
    try {
      const all = await K.getJson(`/api/organizations/${o}/chat_conversations`);
      if (Array.isArray(all)) return all.map(meta);
      if (Array.isArray(all?.data)) return all.data.map(meta);
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw e;
    }
    const out = [];
    for (let offset = 0; offset < 5000; offset += 50) {
      const page = await K.getJson(`/api/organizations/${o}/chat_conversations_v2?limit=50&offset=${offset}&consistency=eventual`);
      const items = Array.isArray(page) ? page : (page?.data || []);
      out.push(...items.map(meta));
      if (items.length < 50 || page?.has_more === false) break;
      await K.sleep(150);
    }
    return out;
  }

  function messageText(m) {
    const parts = (m.content || []).filter((c) => c && c.type === 'text' && c.text).map((c) => c.text);
    return parts.length ? parts.join('\n\n') : String(m.text || '');
  }

  function attachments(m) {
    const a = [];
    for (const x of m.attachments || []) a.push({ name: x.file_name || 'attachment', kind: x.file_type || 'file' });
    for (const x of [...(m.files || []), ...(m.files_v2 || [])]) a.push({ name: x.file_name || 'file', kind: x.file_kind || 'file' });
    return a.length ? a : undefined;
  }

  /** The branch the owner sees: walk from the current leaf up through parent_message_uuid. */
  function mainBranch(conv) {
    const msgs = conv.chat_messages || [];
    const byId = new Map(msgs.map((m) => [m.uuid, m]));
    const leaf = conv.current_leaf_message_uuid && byId.get(conv.current_leaf_message_uuid);
    if (leaf && msgs.some((m) => 'parent_message_uuid' in m)) {
      const chain = [];
      const seen = new Set();
      for (let m = leaf; m && !seen.has(m.uuid); m = byId.get(m.parent_message_uuid)) { seen.add(m.uuid); chain.push(m); }
      return chain.reverse();
    }
    return [...msgs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  }

  async function getApi(id) {
    const o = await getOrg();
    const c = await K.getJson(`/api/organizations/${o}/chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`);
    return {
      ...meta(c),
      messages: mainBranch(c).map((m) => ({
        id: m.uuid,
        role: m.sender === 'human' ? 'user' : 'assistant',
        text: messageText(m),
        at: K.iso(m.created_at),
        attachments: attachments(m),
      })),
    };
  }

  function readDom() {
    const id = currentId();
    if (!id) return null;
    const nodes = K.topLevel(document.querySelectorAll('[data-testid="user-message"], .font-claude-response, .font-claude-message, [data-testid="assistant-message"]'));
    const messages = nodes.map((n, i) => ({
      id: `${id}-dom-${i}`,
      role: n.matches('[data-testid="user-message"]') ? 'user' : 'assistant',
      text: (n.innerText || '').trim(),
      at: null,
    })).filter((m) => m.text);
    const title = document.title.replace(/\s*[-|]\s*Claude\s*$/i, '').trim() || 'Untitled';
    const last = messages[messages.length - 1];
    return { id, title, url: convUrl(id), created: null, updated: `dom:${messages.length}:${last ? last.text.length : 0}`, model: null, messages, via: 'dom' };
  }

  K.serve(SOURCE, {
    async list() {
      try {
        return { signedIn: true, via: 'api', conversations: await listApi() };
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
    isStreaming: () => !!document.querySelector('[data-is-streaming="true"]'),
  });
})();
