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
    t.onerror = () => rej(t.error || new Error('Storage error'));
    t.onabort = () => rej(t.error || new Error('Storage was blocked (private browsing?)'));
  }));
}

// Safari/WebKit can refuse to store Blob/File objects in IndexedDB, so audio is
// saved as raw bytes (ArrayBuffer) and turned back into a Blob when read.
async function pack(obj) {
  const out = { ...obj };
  for (const [k, v] of Object.entries(out)) {
    if (v instanceof Blob) out[k] = { __blob: await v.arrayBuffer(), type: v.type || 'audio/webm' };
  }
  return out;
}
function unpack(obj) {
  if (!obj) return obj;
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && v.__blob instanceof ArrayBuffer) obj[k] = new Blob([v.__blob], { type: v.type });
  }
  return obj;
}

export const idb = {
  put: async (store, obj) => { const packed = await pack(obj); return tx(store, 'readwrite', (s) => s.put(packed)); },
  get: async (store, id) => unpack(await tx(store, 'readonly', (s) => s.get(id))),
  all: async (store) => ((await tx(store, 'readonly', (s) => s.getAll())) || []).map(unpack),
  del: (store, id) => tx(store, 'readwrite', (s) => s.delete(id)),
};

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
