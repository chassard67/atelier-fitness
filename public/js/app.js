// Coquille de l'appli : navigation par onglets, service worker, reprise des envois en attente.
import { flushPending } from './api.js';
import { appendLog } from './ui/dom.js';

const TITLES = { courses: 'Dernières courses', objectifs: 'Objectifs', historique: 'Historique', peser: 'Peser', import: 'Import', reglages: 'Réglages' };
const view = document.getElementById('view');

async function route() {
  const name = (location.hash.slice(1).split('/')[0]) || 'courses';
  const screen = TITLES[name] ? name : 'courses';
  document.getElementById('title').textContent = TITLES[screen];
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('active', a.getAttribute('href') === `#${screen}`);
  view.innerHTML = '<p class="muted">Chargement…</p>';
  try {
    const mod = await import(`./ui/${screen}.js`);
    await mod.render(view, location.hash.slice(1).split('/').slice(1));
  } catch (e) {
    view.innerHTML = `<div class="msg bad">Erreur d'affichage : ${e.message}</div>`;
  }
}

async function retryFailedUploads() {
  const r = await flushPending(undefined, undefined, { onlyRetries: true });
  if (r.sent || r.duplicates || r.rejected) appendLog(r.messages);
}

addEventListener('hashchange', route);
addEventListener('online', retryFailedUploads);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Service worker non enregistré :', e));
}

route();
if (navigator.onLine) retryFailedUploads();
