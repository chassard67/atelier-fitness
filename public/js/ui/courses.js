// Écran Courses : liste des séances et détail (carte, temps au km, zones de FC).
import { getActivities, getActivity, getSettings, getWeights, getStrava, sendToStrava, markStravaManual } from '../api.js';
import { formatDuration, formatPace, hrZones, goalProgress } from '../stats.js';
import { fcMaxOf } from '../profile.js';
import { routePath } from '../route.js';

const ON_STRAVA = ['sent', 'duplicate', 'manual'];
import { esc, fmtDate, fmtKm, fmtNum, SPORT_LABELS, errorBox, loadScript, loadCss, cssVar } from './dom.js';

const ZONE_LABELS = ['Récup', 'Endurance', 'Tempo', 'Seuil', 'Max'];

function line(a) {
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)) : '–';
  const hr = a.avgHr ? `FC ${a.avgHr}${a.maxHr ? `/${a.maxHr}` : ''}` : '';
  const dplus = a.ascentM ? `D+ ${Math.round(a.ascentM)} m` : '';
  return `<div class="card list-item" data-id="${esc(a.id)}">
    <div class="row"><b class="num" style="font-size:1.15rem">${fmtKm(a.distanceM)}</b><span class="muted">${ON_STRAVA.includes(String(a.stravaStatus).split(':')[0]) ? 'Strava ✓ · ' : ''}${SPORT_LABELS[a.sport]} · ${fmtDate(a.startTs)}</span></div>
    <div class="row soft"><span>${formatDuration(a.durationS)}${a.sport === 'running' ? ` · ${pace}` : ''}</span><span>${[hr, dplus].filter(Boolean).join(' · ')}</span></div>
  </div>`;
}

const ZONE_SHARES = (a, settings) => hrZones(a.track?.hrSamples ?? [], fcMaxOf(settings));

function zonesBar(zones) {
  const total = zones.reduce((x, y) => x + y, 0);
  if (!total) return '';
  return `<div class="zones" role="img" aria-label="Zones de FC">${zones.map((s, i) => (s ? `<div style="flex:${s};background:var(--z${i + 1})" title="${ZONE_LABELS[i]}"></div>` : '')).join('')}</div>`;
}

// Anneau de progression (objectif du mois).
function ring(pct) {
  const r = 44; const c = 2 * Math.PI * r;
  const done = pct == null ? 0 : Math.min(100, pct) / 100 * c;
  return `<svg width="104" height="104" viewBox="0 0 104 104" role="img" aria-label="Objectif du mois : ${pct ?? 0} %" style="flex-shrink:0">
    <circle cx="52" cy="52" r="${r}" fill="none" stroke="var(--line)" stroke-width="12"/>
    ${done > 0 ? `<circle cx="52" cy="52" r="${r}" fill="none" stroke="var(--accent-line)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${done.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 52 52)"/>` : ''}
    <text x="52" y="59" text-anchor="middle" fill="var(--ink)" font-family="Space Grotesk, sans-serif" font-size="22" font-weight="700">${pct == null ? '–' : `${pct}%`}</text></svg>`;
}

function monthCard(activities, settings) {
  const now = new Date();
  const g = goalProgress(activities, settings.goals ?? {}, now).month;
  const inMonth = activities.filter((a) => a.sport === 'running' && new Date(a.startTs).getMonth() === now.getMonth() && new Date(a.startTs).getFullYear() === now.getFullYear());
  const dur = inMonth.reduce((t, a) => t + a.durationS, 0);
  const dplus = inMonth.reduce((t, a) => t + (a.ascentM ?? 0), 0);
  return `<div class="card hero">${ring(g.pct)}
    <div style="display:flex;flex-direction:column;gap:4px;min-width:0">
      <div class="muted">En ${now.toLocaleDateString('fr-FR', { month: 'long' })}</div>
      <div class="num" style="font-size:2.3rem;line-height:1">${fmtNum(g.doneKm)}${g.targetKm ? ` <span class="muted" style="font-size:1rem">/ ${fmtNum(g.targetKm, 0)} km</span>` : ' <span class="muted" style="font-size:1rem">km</span>'}</div>
      <div class="soft">${inMonth.length ? `${inMonth.length} sortie${inMonth.length > 1 ? 's' : ''} · ${formatDuration(dur)}${dplus ? ` · D+ ${Math.round(dplus)} m` : ''}` : 'Aucune sortie ce mois-ci'}</div>
      ${g.targetKm ? '' : '<a href="#reglages" class="muted">Fixer un objectif</a>'}
    </div></div>`;
}

function lastCard(a, settings) {
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)).replace('/km', '') : '–';
  const path = routePath(a.track?.points, 96, 72, 8);
  const when = `${fmtDate(a.startTs, { weekday: 'long', day: 'numeric', month: 'short' })} · ${new Date(a.startTs).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  const stat = (label, v) => `<div><div class="muted" style="font-size:.75rem">${label}</div><div class="num" style="font-size:1.35rem;font-weight:600">${v}</div></div>`;
  return `<div class="card list-item" data-id="${esc(a.id)}">
    <div class="row" style="align-items:center;margin-bottom:12px"><span class="muted">Dernière séance · ${when}</span><span class="pill">${ON_STRAVA.includes(String(a.stravaStatus).split(':')[0]) ? 'Strava ✓ · ' : ''}${SPORT_LABELS[a.sport]}</span></div>
    <div class="hero" style="gap:14px">
      ${path ? `<svg class="route" width="96" height="72" viewBox="0 0 96 72" aria-hidden="true"><path d="${path}"/></svg>` : ''}
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;flex:1">
        ${stat('Distance', fmtKm(a.distanceM, 2))}${stat('Allure', pace)}${stat('Durée', formatDuration(a.durationS))}${stat('FC moy.', a.avgHr ?? '–')}
      </div>
    </div>
    ${zonesBar(ZONE_SHARES(a, settings))}
  </div>`;
}

function bodyTiles(weights) {
  const last = weights.at(-1);
  if (!last) return '';
  const monthAgo = last.ts - 30 * 864e5;
  const ref = weights.find((w) => w.ts >= monthAgo) ?? weights[0];
  const delta = last.weightKg - ref.weightKg;
  const recent = weights.filter((w) => w.ts >= monthAgo).map((w) => w.weightKg);
  let spark = '';
  if (recent.length > 1) {
    const lo = Math.min(...recent); const hi = Math.max(...recent);
    const pts = recent.map((v, i) => `${((i / (recent.length - 1)) * 140).toFixed(1)},${(4 + (hi === lo ? 10 : ((hi - v) / (hi - lo)) * 20)).toFixed(1)}`).join(' ');
    spark = `<svg width="100%" height="28" viewBox="0 0 140 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="var(--accent-line)" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  }
  const fat = [...weights].reverse().find((w) => w.fatPct != null);
  return `<div class="tiles">
    <a class="card" href="#historique" style="text-decoration:none;color:inherit"><div class="muted">Poids</div>
      <div class="num" style="font-size:1.6rem">${fmtNum(last.weightKg, 1)} <span class="muted">kg</span></div>${spark}
      <div class="soft" style="font-size:.75rem">${delta > 0 ? '+' : delta < 0 ? '−' : ''}${fmtNum(Math.abs(delta), 1)} kg sur 30 j</div></a>
    <a class="card" href="#peser" style="text-decoration:none;color:inherit"><div class="muted">Masse grasse</div>
      <div class="num" style="font-size:1.6rem">${fat ? fmtNum(fat.fatPct, 1) : '–'} <span class="muted">%</span></div>
      <div class="soft" style="font-size:.75rem;margin-top:8px">Pesée du ${fmtDate(last.ts, { day: 'numeric', month: 'short' })}</div></a>
  </div>`;
}

async function drawMap(el, points) {
  loadCss('/vendor/leaflet/leaflet.css');
  const L = await loadScript('/vendor/leaflet/leaflet.js', 'L');
  const map = L.map(el, { zoomControl: false, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  const line = L.polyline(points.map(([lat, lon]) => [lat, lon]), { color: cssVar('--accent-line') || '#5B8A00', weight: 4 }).addTo(map);
  map.fitBounds(line.getBounds(), { padding: [12, 12] });
}

const stravaLink = (sid) => `<a href="https://www.strava.com/activities/${encodeURIComponent(sid)}" target="_blank" rel="noopener">Voir sur Strava</a>`;

// Carte Strava d'une séance : état de l'envoi + bouton Envoyer / Réessayer.
function stravaBox(st, stravaId) {
  const [code, ...rest] = String(st ?? '').split(':');
  const err = rest.join(':');
  if (code === 'sent') return `<div class="row"><span>Envoyée sur Strava ✓</span>${stravaLink(stravaId)}</div>`;
  if (code === 'duplicate') return `<div class="row"><span>Déjà sur Strava</span>${stravaId ? stravaLink(stravaId) : ''}</div>`;
  const label = code === 'pending' ? 'Strava traite encore le fichier.' : code === 'error' ? `Échec de l'envoi : ${esc(err)}` : 'Pas encore envoyée sur Strava.';
  const btn = code === 'pending' ? 'Vérifier' : code === 'error' ? 'Réessayer' : 'Envoyer sur Strava';
  return `<div class="soft" style="margin-bottom:10px">${label}</div><button type="button" id="toStrava">${btn}</button>`;
}

// Sans API Strava (réservée aux abonnés) : on télécharge le fichier et on ouvre la page d'import Strava.
function mountManual(box, a) {
  const draw = (status) => {
    if (ON_STRAVA.includes(String(status).split(':')[0])) {
      box.innerHTML = `<div class="row"><span>Sur Strava ✓</span>${a.stravaId && status !== 'manual' ? stravaLink(a.stravaId) : ''}</div>`;
      return;
    }
    if (!a.hasRaw) { box.innerHTML = '<div class="muted">Pas de fichier d\'origine pour cette séance : envoi sur Strava impossible.</div>'; return; }
    box.innerHTML = `<div class="soft" style="margin-bottom:10px">Pas encore sur Strava.</div>
      <button type="button" id="toStrava">Envoyer sur Strava</button>`;
    box.querySelector('#toStrava').onclick = () => {
      const dl = document.createElement('a');
      dl.href = `/api/activities/${encodeURIComponent(a.id)}/raw`;
      dl.download = '';
      document.body.append(dl); dl.click(); dl.remove();
      window.open('https://www.strava.com/upload/select', '_blank', 'noopener');
      box.innerHTML = `<div class="soft" style="line-height:1.5">
          Le fichier de la séance est dans tes <b>Téléchargements</b>, et la page d'import Strava s'est ouverte :
          <b>Choisir un fichier</b>, sélectionne-le, puis <b>Enregistrer</b>.<br>
          <span class="muted">Sur téléphone, si Strava ne propose pas l'import : menu ⋮ › Version pour ordinateur.</span></div>
        <div class="actions"><button type="button" id="done">C'est fait</button>
          <a class="muted" href="https://www.strava.com/upload/select" target="_blank" rel="noopener" style="align-self:center">Rouvrir Strava</a></div>`;
      box.querySelector('#done').onclick = async () => {
        try { draw((await markStravaManual(a.id)).stravaStatus); } catch (e) { box.innerHTML = errorBox(e); }
      };
    };
  };
  draw(a.stravaStatus);
}

async function mountStrava(box, a) {
  const st = await getStrava().catch(() => null);
  if (!st?.connected) { mountManual(box, a); return; }
  const draw = (status, sid) => {
    box.innerHTML = stravaBox(status, sid);
    const b = box.querySelector('#toStrava');
    if (!b) return;
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Envoi…';
      try { const r = await sendToStrava(a.id); draw(r.stravaStatus, r.stravaId); }
      catch (e) { box.innerHTML = errorBox(e); }
    };
  };
  draw(a.stravaStatus, a.stravaId);
}

async function renderDetail(view, id) {
  let a; let settings;
  try { [a, settings] = await Promise.all([getActivity(id), getSettings()]); } catch (e) { view.innerHTML = errorBox(e); return; }
  const zones = hrZones(a.track.hrSamples ?? [], fcMaxOf(settings));
  const zTotal = zones.reduce((x, y) => x + y, 0);
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)) : '–';
  view.innerHTML = `
    <a href="#courses" class="muted">← Toutes les séances</a>
    <h2 style="margin-top:12px">${SPORT_LABELS[a.sport]} du ${fmtDate(a.startTs, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
    <div class="card grid">
      <div class="stat">Distance<b>${fmtKm(a.distanceM, 2)}</b></div>
      <div class="stat">Durée<b>${formatDuration(a.durationS)}</b></div>
      <div class="stat">Allure<b>${pace}</b></div>
      <div class="stat">FC moy / max<b>${a.avgHr ?? '–'} / ${a.maxHr ?? '–'}</b></div>
      <div class="stat">D+<b>${a.ascentM != null ? `${Math.round(a.ascentM)} m` : '–'}</b></div>
    </div>
    <div class="card" id="stravaBox"><span class="muted">Strava…</span></div>
    ${a.track.points?.length ? '<div id="map" class="map"></div>' : '<p class="muted">Séance sans GPS : pas de carte.</p>'}
    ${zTotal ? `<h2>Zones de FC</h2><div class="card">${zonesBar(zones)}
      <table>${zones.map((s, i) => `<tr><td>Z${i + 1} ${ZONE_LABELS[i]}</td><td>${formatDuration(s)}</td><td>${Math.round((s / zTotal) * 100)} %</td></tr>`).join('')}</table></div>` : ''}
    ${a.splits.length ? `<h2>Temps au km</h2><div class="card"><table><tr><th>Km</th><th>Temps</th><th>FC</th></tr>
      ${a.splits.map((s) => `<tr><td>${s.km}</td><td>${formatPace(s.durationS).replace('/km', '')}</td><td>${s.avgHr ?? '–'}</td></tr>`).join('')}</table></div>` : ''}`;
  mountStrava(view.querySelector('#stravaBox'), a);
  if (a.track.points?.length) drawMap(view.querySelector('#map'), a.track.points).catch(() => { view.querySelector('#map').outerHTML = '<p class="muted">Carte indisponible hors ligne.</p>'; });
}

export async function render(view, [id] = []) {
  if (id) return renderDetail(view, id);
  let list;
  try { list = await getActivities(); } catch (e) { view.innerHTML = errorBox(e); return; }
  if (!list.length) { view.innerHTML = '<p class="muted">Aucune séance. Partage une séance depuis Gadgetbridge pour commencer.</p>'; return; }
  const sorted = [...list].sort((x, y) => y.startTs - x.startTs);
  const [settings, weights, last] = await Promise.all([
    getSettings().catch(() => ({})), getWeights().catch(() => []), getActivity(sorted[0].id).catch(() => sorted[0])]);
  const runs = sorted.slice(1).filter((a) => a.sport === 'running');
  const others = sorted.slice(1).filter((a) => a.sport !== 'running');
  view.innerHTML = `${monthCard(list, settings)}${lastCard(last, settings)}${bodyTiles(weights)}
    ${runs.length ? `<h2>Courses précédentes</h2>${runs.map(line).join('')}` : ''}
    ${others.length ? `<h2>Autres activités</h2>${others.map(line).join('')}` : ''}`;
  for (const el of view.querySelectorAll('[data-id]')) el.addEventListener('click', () => { location.hash = `courses/${el.dataset.id}`; });
}
