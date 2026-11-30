// File d'attente des fichiers reçus (partage Android ou bouton Importer), dans IndexedDB.
// Partagée entre la page (api.js) et le service worker (sw.js).
const DB_NAME = 'appli-fitness';
const STORE = 'pending';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(result?.result ?? result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function addPending(file) {
  const entry = { id: crypto.randomUUID(), name: file.name, bytes: await file.arrayBuffer(), receivedAt: Date.now(), attempts: 0 };
  await tx('readwrite', (s) => s.put(entry));
  return entry.id;
}

export const listPending = () => tx('readonly', (s) => s.getAll());
export async function markAttempt(id) {
  const db = await listPending();
  const entry = db.find((e) => e.id === id);
  if (entry) await tx('readwrite', (s) => s.put({ ...entry, attempts: (entry.attempts ?? 0) + 1 }));
}

export const removePending = (id) => tx('readwrite', (s) => s.delete(id));
