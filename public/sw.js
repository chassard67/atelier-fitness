// Service worker : reçoit les fichiers partagés depuis Android et garde l'appli utilisable hors ligne.
import { addPending } from './js/pending.js';

const CACHE = 'atelier-fitness-v2';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png',
  '/js/app.js', '/js/api.js', '/js/pending.js', '/js/activity.js', '/js/stats.js',
  '/js/miscale.js', '/js/bodycomp.js', '/js/scale.js', '/js/weighing.js', '/js/profile.js',
  '/js/ui/dom.js', '/js/ui/import.js', '/js/ui/courses.js', '/js/ui/objectifs.js', '/js/ui/historique.js',
  '/js/ui/peser.js', '/js/ui/reglages.js',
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
      return Response.redirect('/#import', 303);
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
