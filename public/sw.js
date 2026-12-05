// Service worker : reçoit les fichiers partagés depuis Android et garde l'appli utilisable hors ligne.
// Script « classique » (sans import) : en mode module, Chrome le télécharge sans cookie,
// Cloudflare Access le bloque et l'enregistrement échoue sans bruit (partage → HTTP 405).

// Même file d'attente IndexedDB que public/js/pending.js (testé dans tests/sw.test.js).
function addPending(file) {
  return file.arrayBuffer().then((bytes) => new Promise((resolve, reject) => {
    const req = indexedDB.open('appli-fitness', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('pending', { keyPath: 'id' });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const t = db.transaction('pending', 'readwrite');
      t.objectStore('pending').put({ id: crypto.randomUUID(), name: file.name, bytes, receivedAt: Date.now(), attempts: 0 });
      t.oncomplete = () => { db.close(); resolve(); };
      t.onerror = () => { db.close(); reject(t.error); };
    };
  }));
}

const CACHE = 'atelier-fitness-v17';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png',
  '/js/app.js', '/js/api.js', '/js/pending.js', '/js/activity.js', '/js/stats.js',
  '/js/miscale.js', '/js/bodycomp.js', '/js/scale.js', '/js/weighing.js', '/js/profile.js',
  '/js/ui/dom.js', '/js/ui/import.js', '/js/ui/courses.js', '/js/ui/objectifs.js', '/js/ui/historique.js',
  '/js/ui/peser.js', '/js/ui/reglages.js', '/js/theme.js', '/js/route.js', '/js/ui/charts.js', '/js/ui/poids.js', '/js/ui/icons.js', '/js/stravaArchive.js', '/js/zeppImport.js', '/vendor/fflate.js',
  '/vendor/fonts/inter-latin-400-normal.woff2', '/vendor/fonts/inter-latin-500-normal.woff2', '/vendor/fonts/inter-latin-600-normal.woff2',
  '/vendor/fonts/space-grotesk-latin-600-normal.woff2', '/vendor/fonts/space-grotesk-latin-700-normal.woff2',
  '/vendor/fonts/poppins-latin-800-normal.woff2', '/vendor/fonts/poppins-latin-900-normal.woff2', '/icons/icon-512-maskable.png',
  '/vendor/chart.umd.js', '/vendor/leaflet/leaflet.js', '/vendor/leaflet/leaflet.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.method === 'POST' && url.pathname === '/share') {
    event.respondWith((async () => {
      const form = await event.request.formData();
      for (const f of form.getAll('file')) if (f && typeof f === 'object' && 'arrayBuffer' in f) await addPending(f);
      return Response.redirect(new URL('/#import', self.location).href, 303);
    })());
    return;
  }

  // Réseau d'abord pour l'appli, cache en secours (hors ligne) ; jamais de cache pour l'API.
  if (event.request.method === 'GET' && !url.pathname.startsWith('/api/')) {
    event.respondWith((async () => {
      try {
        const res = await fetch(event.request);
        if (res.ok && res.type === 'basic') (await caches.open(CACHE)).put(event.request, res.clone());
        return res;
      } catch {
        return (await caches.match(event.request)) ?? (await caches.match('/index.html')) ?? Response.error();
      }
    })());
  }
});
