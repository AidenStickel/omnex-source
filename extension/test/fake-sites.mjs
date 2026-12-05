// Fake claude.ai and chatgpt.com for the chat sync test. Mimics the JSON endpoints the extension's
// sync scripts read (see extension/sync/claude.js and sync/chatgpt.js). Used through Playwright's
// context.route, so nothing leaves the PC.

const iso = (d) => new Date(d).toISOString();

export function makeSites() {
  const claude = {
    convs: [
      { uuid: 'c1aaaaaa-0000-4000-8000-000000000001', name: 'Trip plan', created_at: iso('2026-12-01T10:00:00Z'), updated_at: iso('2026-12-04T10:00:00Z'), model: 'claude-opus-5-5' },
      { uuid: 'c2aaaaaa-0000-4000-8000-000000000002', name: 'Tax questions', created_at: iso('2026-12-02T10:00:00Z'), updated_at: iso('2026-12-03T10:00:00Z'), model: 'claude-sonnet-5-5' },
    ],
    messages(id) {
      if (id.startsWith('c1')) {
        return {
          current_leaf_message_uuid: 'm3',
          chat_messages: [
            { uuid: 'm1', parent_message_uuid: '00000000-0000-4000-8000-000000000000', sender: 'human', index: 0, created_at: iso('2026-12-01T10:00:00Z'), text: 'Plan a trip to Lisbon', content: [{ type: 'text', text: 'Plan a trip to Lisbon' }], attachments: [{ file_name: 'dates.txt', file_type: 'txt' }], files: [] },
            { uuid: 'm2', parent_message_uuid: 'm1', sender: 'assistant', index: 1, created_at: iso('2026-12-01T10:00:05Z'), text: 'OLD BRANCH', content: [{ type: 'text', text: 'OLD BRANCH' }] },
            { uuid: 'm3', parent_message_uuid: 'm1', sender: 'assistant', index: 1, created_at: iso('2026-12-01T10:01:00Z'), text: '', content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: 'Day 1: Alfama.' }, { type: 'text', text: 'Day 2: Belem.' }] },
          ],
        };
      }
      return {
        current_leaf_message_uuid: 'n2',
        chat_messages: [
          { uuid: 'n1', parent_message_uuid: '00000000-0000-4000-8000-000000000000', sender: 'human', index: 0, created_at: iso('2026-12-02T10:00:00Z'), content: [{ type: 'text', text: 'Is my home office deductible?' }] },
          { uuid: 'n2', parent_message_uuid: 'n1', sender: 'assistant', index: 1, created_at: iso('2026-12-02T10:00:09Z'), content: [{ type: 'text', text: 'It can be, if you use it only for work.' }] },
        ],
      };
    },
  };

  const chatgpt = {
    convs: [
      { id: 'g1aaaaaa-0000-4000-8000-000000000001', title: 'Python help', create_time: 1764950400.25, update_time: 1764954000.5 },
      { id: 'g2aaaaaa-0000-4000-8000-000000000002', title: 'Dinner ideas', create_time: '2026-12-02T18:00:00.000000Z', update_time: '2026-12-02T18:05:00.000000Z' },
    ],
    conversation(id) {
      const c = this.convs.find((x) => x.id === id);
      if (id.startsWith('g1')) {
        return {
          ...c,
          conversation_id: id,
          default_model_slug: 'gpt-5',
          current_node: 'a2',
          mapping: {
            root: { id: 'root', message: null, parent: null, children: ['sys'] },
            sys: { id: 'sys', parent: 'root', message: { id: 'sys', author: { role: 'system' }, content: { content_type: 'text', parts: [''] }, metadata: { is_visually_hidden_from_conversation: true } } },
            u1: { id: 'u1', parent: 'sys', message: { id: 'u1', author: { role: 'user' }, create_time: 1764950400.25, content: { content_type: 'multimodal_text', parts: [{ content_type: 'image_asset_pointer', asset_pointer: 'file-service://abc' }, 'Why does this crash?'] }, metadata: { attachments: [{ name: 'crash.png', mime_type: 'image/png' }] } } },
            a1: { id: 'a1', parent: 'u1', message: { id: 'a1', author: { role: 'assistant' }, recipient: 'python', content: { content_type: 'code', text: 'print(1)' }, metadata: {} } },
            t1: { id: 't1', parent: 'a1', message: { id: 't1', author: { role: 'tool' }, content: { content_type: 'execution_output', text: '1' }, metadata: {} } },
            a2: { id: 'a2', parent: 't1', message: { id: 'a2', author: { role: 'assistant' }, recipient: 'all', create_time: 1764950460, content: { content_type: 'text', parts: ['You index past the end of the list.'] }, metadata: { model_slug: 'gpt-5-thinking' } } },
          },
        };
      }
      return {
        ...c,
        conversation_id: id,
        current_node: 'b2',
        mapping: {
          b1: { id: 'b1', parent: null, message: { id: 'b1', author: { role: 'user' }, create_time: 1764698400, content: { content_type: 'text', parts: ['Something quick with eggs?'] }, metadata: {} } },
          b2: { id: 'b2', parent: 'b1', message: { id: 'b2', author: { role: 'assistant' }, recipient: 'all', create_time: 1764698460, content: { content_type: 'text', parts: ['A Spanish omelette.'] }, metadata: {} } },
        },
      };
    },
  };

  const hits = [];

  const html = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

  async function handle(route) {
    const req = route.request();
    const u = new URL(req.url());
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() !== 'GET') { hits.push({ host: u.host, path: u.pathname, method: req.method() }); return json(405, { error: 'read only test' }); }
    hits.push({ host: u.host, path: u.pathname + u.search, method: 'GET' });
    if (u.host === 'claude.ai') {
      if (u.pathname === '/api/organizations') return json(200, [{ uuid: 'org-0', capabilities: ['api'] }, { uuid: 'org-1', capabilities: ['chat', 'claude_pro'] }]);
      const m = u.pathname.match(/^\/api\/organizations\/org-1\/chat_conversations(?:\/([^/?]+))?$/);
      if (m && !m[1]) return json(200, claude.convs);
      if (m && m[1]) {
        const c = claude.convs.find((x) => x.uuid === m[1]);
        if (!c) return json(404, { error: 'not found' });
        if (u.searchParams.get('tree') !== 'True') return json(400, { error: 'expected tree=True' });
        return json(200, { ...c, ...claude.messages(c.uuid) });
      }
      if (u.pathname.startsWith('/api/')) return json(404, { error: 'unknown' });
      return route.fulfill({ status: 200, contentType: 'text/html', body: html('Claude', '<main><div data-testid="user-message">Hi</div><div class="font-claude-response">Hello there</div></main>') });
    }
    if (u.host === 'chatgpt.com' || u.host === 'chat.openai.com') {
      if (u.pathname === '/api/auth/session') return json(200, { user: { name: 'Owner' }, accessToken: 'test-access-token', expires: '2027-01-01T00:00:00Z' });
      if (u.pathname.startsWith('/backend-api/')) {
        if (req.headers().authorization !== 'Bearer test-access-token') return json(401, { detail: 'no auth' });
        if (u.pathname === '/backend-api/conversations') {
          const off = Number(u.searchParams.get('offset') || 0);
          const lim = Number(u.searchParams.get('limit') || 28);
          const items = [...chatgpt.convs].sort((a, b) => toMs(b.update_time) - toMs(a.update_time));
          return json(200, { items: items.slice(off, off + lim), total: items.length, limit: lim, offset: off });
        }
        const m = u.pathname.match(/^\/backend-api\/conversation\/([^/]+)$/);
        if (m) {
          if (!chatgpt.convs.find((x) => x.id === m[1])) return json(404, { detail: 'not found' });
          return json(200, chatgpt.conversation(m[1]));
        }
        return json(404, { detail: 'unknown' });
      }
      return route.fulfill({ status: 200, contentType: 'text/html', body: html('ChatGPT', '<main><div data-message-author-role="user" data-message-id="x1">Hi</div><div data-message-author-role="assistant" data-message-id="x2">Hello</div></main>') });
    }
    if (u.host === 'mail.google.com') {
      // A Gmail-like thread with a compose box and a Send button that must never be clicked.
      const page = `<h2 class="hP">Lunch on Friday?</h2><div class="a3s">Hi, are you free for lunch on Friday? Sam</div>
<div contenteditable="true" g_editable="true" role="textbox" aria-label="Message Body" style="width:520px;height:160px;border:1px solid #888;margin-top:16px">say yes</div>
<button id="send" onclick="window.sent = true; document.title = 'SENT'">Send</button>`;
      return route.fulfill({ status: 200, contentType: 'text/html', body: html('Inbox - Gmail', page) });
    }
    return route.continue();
  }

  /** Make one conversation look changed on the site. */
  function bump(source, id) {
    if (source === 'claude') {
      const c = claude.convs.find((x) => x.uuid.startsWith(id));
      c.updated_at = new Date().toISOString();
    } else {
      const c = chatgpt.convs.find((x) => x.id.startsWith(id));
      c.update_time = Date.now() / 1000;
    }
  }

  return { handle, bump, hits, claude, chatgpt };
}

function toMs(t) {
  if (typeof t === 'number') return t * 1000;
  return Date.parse(t);
}
