// Petits utilitaires d'affichage partagés par les écrans.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmtDate = (ts, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(ts).toLocaleDateString('fr-FR', opts);

export const fmtKm = (m, digits = 1) => `${(m / 1000).toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })} km`;

export const fmtNum = (v, digits = 1) => (v == null ? '–' : v.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }));

export const SPORT_LABELS = { running: 'Course', cycling: 'Vélo', walking: 'Marche', other: 'Autre' };

export function errorBox(e) {
  if (e?.status === 401 || e?.status === 403) return '<div class="msg bad">Session expirée : recharge la page pour te reconnecter.</div>';
  return `<div class="msg bad">Impossible de charger les données (${esc(e?.message ?? e)}).</div>`;
}

// Journal des derniers imports (confort par appareil, sans importance si perdu).
const LOG_KEY = 'import-log';
export function readLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]'); } catch { return []; } }
export function appendLog(lines) {
  try {
    const stamp = new Date().toLocaleString('fr-FR');
    localStorage.setItem(LOG_KEY, JSON.stringify([...lines.map((l) => `${stamp} · ${l}`), ...readLog()].slice(0, 20)));
  } catch { /* stockage indisponible : on ignore */ }
}

// Chargement à la demande des bibliothèques UMD (Leaflet, Chart.js).
const loaded = new Map();
export function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve(window[globalName]);
      s.onerror = () => reject(new Error(`chargement de ${src} impossible`));
      document.head.append(s);
    }));
  }
  return loaded.get(src);
}
export function loadCss(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = href;
  document.head.append(l);
}

// Couleur du thème courant (graphiques, carte) : lue dans les variables CSS.
export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
