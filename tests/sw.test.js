import 'fake-indexeddb/auto';
import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { listPending } from '../public/js/pending.js';

const swCode = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const appCode = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');

// Exécute sw.js comme le ferait Chrome pour un service worker « classique » et récupère ses écouteurs.
function loadServiceWorker() {
  const listeners = {};
  const self = {
    location: new URL('https://fitness.example/sw.js'),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  new Function('self', 'caches', 'importScripts', swCode)(self, {}, () => { throw new Error('importScripts inattendu'); });
  return listeners;
}

test("le service worker est enregistré en mode classique (en mode module, Chrome n'envoie pas le cookie Cloudflare Access)", () => {
  expect(appCode).not.toMatch(/type:\s*['"]module['"]/);
  expect(swCode).not.toMatch(/^\s*(import|export)\s/m);
});

test('un fichier partagé vers /share est mis en attente et redirige vers Import', async () => {
  const { fetch: onFetch } = loadServiceWorker();
  const form = new FormData();
  form.append('file', new File([new Uint8Array([1, 2, 3])], 'course.fit'));
  const request = new Request('https://fitness.example/share', { method: 'POST', body: form });

  let responded;
  onFetch({ request, respondWith: (p) => { responded = p; } });
  const res = await responded;

  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toMatch(/\/#import$/);
  const pending = await listPending();
  expect(pending.map((p) => p.name)).toContain('course.fit');
  expect(new Uint8Array(pending.find((p) => p.name === 'course.fit').bytes)).toEqual(new Uint8Array([1, 2, 3]));
});
