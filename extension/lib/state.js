// What the side panel shows, kept in the service worker so it survives the panel closing:
// the chat log, the task list and the recorder. Stored in chrome.storage.session (cleared when the
// browser closes) so a worker restart does not lose it.

const SAVE_DELAY = 300;
const CHAT_MAX = 200;

export const chat = { log: [], early: new Map() }; // early: deltas that arrived before chat.ask answered
export const tasks = new Map();
export const rec = { tabId: null, steps: [], startedAt: 0, url: '' };

let loaded = null;
let saveTimer = null;

export function load() {
  if (!loaded) {
    loaded = chrome.storage.session.get({ chatLog: [], tasks: [], rec: null }).then((s) => {
      chat.log = Array.isArray(s.chatLog) ? s.chatLog : [];
      for (const t of s.tasks || []) if (t && t.id) tasks.set(String(t.id), t);
      if (s.rec && s.rec.tabId) Object.assign(rec, s.rec);
    }).catch(() => {});
  }
  return loaded;
}

export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    chrome.storage.session.set({
      chatLog: chat.log.slice(-CHAT_MAX),
      tasks: [...tasks.values()].slice(-100),
      rec: rec.tabId ? rec : null,
    }).catch(() => {});
  }, SAVE_DELAY);
}

export function addChat(entry) {
  const e = { id: crypto.randomUUID(), ts: Date.now(), ...entry };
  chat.log.push(e);
  if (chat.log.length > CHAT_MAX) chat.log.splice(0, chat.log.length - CHAT_MAX);
  save();
  return e;
}

export function chatByReq(reqId) {
  for (let i = chat.log.length - 1; i >= 0; i--) if (chat.log[i].reqId === reqId) return chat.log[i];
  return null;
}

/** Task objects from Omnex may say id or taskId; keep one shape. */
export function upsertTask(t) {
  if (!t) return null;
  const id = String(t.id ?? t.taskId ?? '');
  if (!id) return null;
  const merged = { ...(tasks.get(id) || {}), ...t, id };
  tasks.set(id, merged);
  save();
  return merged;
}

export function waitingCount() {
  let n = 0;
  for (const t of tasks.values()) if (t.status === 'waiting') n++;
  return n;
}
