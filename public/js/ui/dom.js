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
