// Coquille de l'appli : navigation par onglets, service worker, reprise des envois en attente.
import { flushPending, listPending } from './api.js';
import { appendLog } from './ui/dom.js';
import { applyTheme, getThemePref, watchSystemTheme } from './theme.js';

// Écran d'entrée : environ 2 s de course, ou un toucher pour passer ; puis couleurs du thème.
const splash = document.getElementById('splash');
function hideSplash() {
  if (!splash || splash.classList.contains('out')) return;
  splash.classList.add('out');
  applyTheme(getThemePref());
  setTimeout(() => splash.remove(), 500);
}
if (splash && document.documentElement.classList.contains('no-splash')) {
  splash.remove();
  applyTheme(getThemePref());
} else if (splash) {
  splash.addEventListener('click', hideSplash);
  splash.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') hideSplash(); });
  setTimeout(hideSplash, matchMedia('(prefers-reduced-motion: reduce)').matches ? 800 : 2200);
} else {
  applyTheme(getThemePref());
}
watchSystemTheme();
// Hauteur de l'en-tête fixe : les barres collées (filtres de l'Historique) se placent juste dessous.
const header = document.querySelector('header');
const setHdr = () => document.documentElement.style.setProperty('--hdr', `${header.offsetHeight}px`);
if (header) { setHdr(); if ('ResizeObserver' in window) new ResizeObserver(setHdr).observe(header); }
document.getElementById('today').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

// Pastille sur le bouton + : nombre de fichiers reçus en attente d'import.
async function refreshPendingBadge() {
  const dot = document.getElementById('pendingCount');
  const n = (await listPending().catch(() => [])).length;
  dot.hidden = !n;
  dot.textContent = n;
}

const TITLES = { courses: 'Salut Nicolas', objectifs: 'Objectifs', historique: 'Historique', peser: 'Peser', import: 'Import', reglages: 'Réglages' };
const view = document.getElementById('view');

async function route() {
  const path = location.hash.slice(1).split('?')[0]; // « #reglages?strava=ok » → écran reglages
  const name = path.split('/')[0] || 'courses';
  const screen = TITLES[name] ? name : 'courses';
  const sub = path.split('/')[1];
  document.getElementById('title').textContent = screen === 'courses' && sub ? 'Séance' : TITLES[screen];
  for (const a of document.querySelectorAll('nav a')) {
    const on = a.getAttribute('href') === `#${screen}`;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  refreshPendingBadge();
  view.innerHTML = '<p class="muted">Chargement…</p>';
  try {
    const mod = await import(`./ui/${screen}.js`);
    await mod.render(view, path.split('/').slice(1));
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
