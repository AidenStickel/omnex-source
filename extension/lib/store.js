// Settings kept in chrome.storage.local. Omnex owns the AI settings (sign-in method, voice, blocked
// sites, browsing memory); the extension keeps a cached copy so the panel and content script can show
// them while Omnex is closed.

export const BLOCKED_DEFAULT = [
  { id: 'finance', label: 'Banks, payments and crypto' },
  { id: 'health', label: 'Health portals' },
  { id: 'government', label: 'Government and ID' },
  { id: 'adult', label: 'Adult and pirated' },
];

export const OMNEX_SETTINGS_DEFAULT = {
  signinMethod: 'self', // self | chrome | manager
  passwordManager: '', // the password manager's fill shortcut, e.g. Ctrl+Shift+L
  voice: 'off', // push | talk | off
  browsingMemory: false,
  learnPages: false, // 5.14 (N189): Learn from pages I read
  learnScope: 'listed', // listed | all
  learnSites: [],
  blocked: BLOCKED_DEFAULT,
  allowedSites: [],
};

export const LOCAL_DEFAULTS = {
  mode: 'native', // native | ws
  wsToken: '',
  toolbar: true, // writing toolbar on selected text
  slash: true, // "/" commands in text fields
  draftReply: true, // Draft reply button on Gmail and Outlook
  translateTo: 'English',
  hlIndex: {}, // page URL (no #) -> number of saved highlights, so only those pages ask Omnex
  omnexSettings: OMNEX_SETTINGS_DEFAULT,
};

export async function getLocal(keys) {
  const want = {};
  for (const k of keys) want[k] = LOCAL_DEFAULTS[k];
  return chrome.storage.local.get(want);
}

export async function getOne(key) {
  return (await getLocal([key]))[key];
}

export async function setLocal(obj) {
  await chrome.storage.local.set(obj);
}

export async function omnexSettings() {
  return { ...OMNEX_SETTINGS_DEFAULT, ...(await getOne('omnexSettings')) };
}

export async function cacheOmnexSettings(s) {
  if (!s || typeof s !== 'object') return;
  const cur = await omnexSettings();
  await setLocal({ omnexSettings: { ...cur, ...s } });
}
