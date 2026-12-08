// Local storage: settings + history in localStorage, audio in IndexedDB.
// Everything stays on the user's device.

const SETTINGS_KEY = 'encore.settings';
const HISTORY_KEY = 'encore.history';

const DEFAULTS = { voice: 'alto', octaveFree: true, tolerance: 50, guideVolume: 0.8, theme: 'light', onboarded: false };

export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; }
  catch (e) { return { ...DEFAULTS }; }
}
export function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }

export function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) { return []; }
}
export function addHistory(entry) {
  const h = loadHistory();
  h.push({ ...entry, date: new Date().toISOString() });
  localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(-500)));
}
export function clearHistory() { localStorage.removeItem(HISTORY_KEY); }

export function streak(history) {
  const days = new Set(history.map((h) => h.date.slice(0, 10)));
  let n = 0;
  const d = new Date();
  // today counts if practiced; otherwise start from yesterday
  if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  while (days.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('encore', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('songs', { keyPath: 'id' });
        d.createObjectStore('recordings', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

function tx(store, mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
  }));
}

export const idb = {
  put: (store, obj) => tx(store, 'readwrite', (s) => s.put(obj)),
  get: (store, id) => tx(store, 'readonly', (s) => s.get(id)),
  all: (store) => tx(store, 'readonly', (s) => s.getAll()),
  del: (store, id) => tx(store, 'readwrite', (s) => s.delete(id)),
};

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
