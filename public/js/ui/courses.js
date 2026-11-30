// Écran Courses : liste des séances et détail (carte, temps au km, zones de FC).
import { getActivities, getActivity, getSettings } from '../api.js';
import { formatDuration, formatPace, hrZones } from '../stats.js';
import { fcMaxOf } from '../profile.js';
import { esc, fmtDate, fmtKm, SPORT_LABELS, errorBox, loadScript, loadCss } from './dom.js';

const ZONE_LABELS = ['Récup', 'Endurance', 'Tempo', 'Seuil', 'Max'];

function line(a) {
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)) : '–';
  const hr = a.avgHr ? `FC ${a.avgHr}${a.maxHr ? `/${a.maxHr}` : ''}` : '';
  const dplus = a.ascentM ? `D+ ${Math.round(a.ascentM)} m` : '';
  return `<div class="card list-item" data-id="${esc(a.id)}">
    <div class="row"><b>${SPORT_LABELS[a.sport]} · ${fmtKm(a.distanceM)}</b><span class="muted">${fmtDate(a.startTs)}</span></div>
    <div class="row muted"><span>${formatDuration(a.durationS)} · ${a.sport === 'running' ? pace : ''}</span><span>${[hr, dplus].filter(Boolean).join(' · ')}</span></div>
  </div>`;
}

async function drawMap(el, points) {
  loadCss('/vendor/leaflet/leaflet.css');
  const L = await loadScript('/vendor/leaflet/leaflet.js', 'L');
  const map = L.map(el, { zoomControl: false, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  const line = L.polyline(points.map(([lat, lon]) => [lat, lon]), { color: '#1f6feb', weight: 4 }).addTo(map);
  map.fitBounds(line.getBounds(), { padding: [12, 12] });
}

async function renderDetail(view, id) {
  let a; let settings;
  try { [a, settings] = await Promise.all([getActivity(id), getSettings()]); } catch (e) { view.innerHTML = errorBox(e); return; }
  const zones = hrZones(a.track.hrSamples ?? [], fcMaxOf(settings));
  const zTotal = zones.reduce((x, y) => x + y, 0);
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)) : '–';
  view.innerHTML = `
    <a href="#courses" class="muted">← Toutes les séances</a>
    <h2>${SPORT_LABELS[a.sport]} du ${fmtDate(a.startTs, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
    <div class="card grid">
      <div class="stat">Distance<b>${fmtKm(a.distanceM, 2)}</b></div>
      <div class="stat">Durée<b>${formatDuration(a.durationS)}</b></div>
      <div class="stat">Allure<b>${pace}</b></div>
      <div class="stat">FC moy / max<b>${a.avgHr ?? '–'} / ${a.maxHr ?? '–'}</b></div>
      <div class="stat">D+<b>${a.ascentM != null ? `${Math.round(a.ascentM)} m` : '–'}</b></div>
    </div>
    ${a.track.points?.length ? '<div id="map" class="map"></div>' : '<p class="muted">Séance sans GPS : pas de carte.</p>'}
    ${zTotal ? `<h2>Zones de FC</h2><div class="card"><div class="zones">${zones.map((s, i) => s ? `<div style="flex:${s};background:var(--z${i + 1})" title="${ZONE_LABELS[i]}"></div>` : '').join('')}</div>
      <table>${zones.map((s, i) => `<tr><td>Z${i + 1} ${ZONE_LABELS[i]}</td><td>${formatDuration(s)}</td><td>${Math.round((s / zTotal) * 100)} %</td></tr>`).join('')}</table></div>` : ''}
    ${a.splits.length ? `<h2>Temps au km</h2><div class="card"><table><tr><th>Km</th><th>Temps</th><th>FC</th></tr>
      ${a.splits.map((s) => `<tr><td>${s.km}</td><td>${formatPace(s.durationS).replace('/km', '')}</td><td>${s.avgHr ?? '–'}</td></tr>`).join('')}</table></div>` : ''}`;
  if (a.track.points?.length) drawMap(view.querySelector('#map'), a.track.points).catch(() => { view.querySelector('#map').outerHTML = '<p class="muted">Carte indisponible hors ligne.</p>'; });
}

export async function render(view, [id] = []) {
  if (id) return renderDetail(view, id);
  let list;
  try { list = await getActivities(); } catch (e) { view.innerHTML = errorBox(e); return; }
  if (!list.length) { view.innerHTML = '<p class="muted">Aucune séance. Partage une séance depuis Gadgetbridge pour commencer.</p>'; return; }
  const runs = list.filter((a) => a.sport === 'running');
  const others = list.filter((a) => a.sport !== 'running');
  view.innerHTML = `${runs.map(line).join('')}${others.length ? `<h2>Autres activités</h2>${others.map(line).join('')}` : ''}`;
  for (const el of view.querySelectorAll('[data-id]')) el.addEventListener('click', () => { location.hash = `courses/${el.dataset.id}`; });
}
