// Écran Courses : liste des séances et détail (carte, temps au km, zones de FC).
import { getActivities, getActivity, getSettings, getWeights, getStrava, sendToStrava, markStravaManual, patchActivity } from '../api.js';
import { formatDuration, formatPace, hrZones, goalProgress, runPlan, parsePace, parseDuration, zoneRanges, paceBarsSvg } from '../stats.js';
import { fcMaxOf } from '../profile.js';
import { esc, fmtDate, fmtKm, fmtNum, SPORT_LABELS, errorBox, loadScript, loadCss, cssVar } from './dom.js';
import { hrChart, elevationChart } from './charts.js';
import { typeIcon, typeClass, ICON, kindOf, KIND_LABELS } from './icons.js';
import { planHtml } from './objectifs.js';

const ON_STRAVA = ['sent', 'duplicate', 'manual'];

// « Course sur tapis » / « Course en extérieur » quand on sait où elle a eu lieu.
const pctTxt = (p) => `${fmtNum(p, p % 1 ? 1 : 0)} %`;
const TYPE_SHORT = { outdoor: 'Extérieur', treadmill: 'Tapis', incline: 'Pente' };
const STRAVA_ICON = ICON.strava;
const onStrava = (a) => ON_STRAVA.includes(String(a.stravaStatus).split(':')[0]);
// Libellé court du type : Course, Tapis, Pente 15 %, Marche…
const shortLabel = (a) => (a.runType === 'incline' ? `Pente ${pctTxt(a.inclinePct)}` : a.runType === 'treadmill' ? 'Tapis' : a.sport === 'running' ? 'Course' : SPORT_LABELS[a.sport]);
// Repère GPS (= extérieur) et Strava, côte à côte.
const badges = (a) => `<span class="badges">${a.hasGps ? ICON.gps : ''}${onStrava(a) ? ICON.strava : ICON.stravaOff}</span>`;
const statItem = (icon, v) => `<span class="si">${icon}${v}</span>`;

function sportLabel(a) {
  if (a.runType === 'incline') return `Course en pente (${pctTxt(a.inclinePct)})`;
  if (a.runType === 'treadmill') return 'Course sur tapis';
  if (a.runType === 'outdoor') return 'Course en extérieur';
  return SPORT_LABELS[a.sport];
}

const ZONE_LABELS = ['Récup', 'Endurance', 'Tempo', 'Seuil', 'Max'];

// Ligne de séance sur 3 lignes, en colonnes alignées d'une séance à l'autre :
// distance + GPS/Strava · type | date | durée · allure | FC | D+.
export function line(a) {
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)).replace('/km', '') : null;
  const cell = (html, cls = '') => `<span class="${cls}">${html}</span>`;
  return `<div class="card list-item act" data-id="${esc(a.id)}">
    <div class="typ ${typeClass(a)}" data-kind="${kindOf(a)}" title="${esc(sportLabel(a))}">${typeIcon(a)}</div>
    <div class="act-body">
      <div class="row" style="align-items:center"><b class="num" style="font-size:1.15rem">${fmtKm(a.distanceM)}</b>${badges(a)}</div>
      <div class="agrid">
        ${cell(shortLabel(a), 'muted')}${cell(fmtDate(a.startTs, { weekday: 'short', day: 'numeric', month: 'short' }), 'muted')}${cell(statItem(ICON.time, formatDuration(a.durationS)))}
        ${cell(pace ? statItem(ICON.pace, pace) : '')}${cell(a.avgHr ? statItem(ICON.heart, `${a.avgHr}${a.maxHr ? `/${a.maxHr}` : ''}`) : '')}${cell(a.ascentM ? statItem(ICON.dplus, `${Math.round(a.ascentM)} m`) : '')}
      </div>
    </div>
  </div>`;
}

const ZONE_SHARES = (a, settings, all = []) => hrZones(a.track?.hrSamples ?? [], fcMaxOf(settings, new Date(), all));


function zonesBar(zones, { legend = false } = {}) {
  const total = zones.reduce((x, y) => x + y, 0);
  if (!total) return '';
  const bar = `<div class="zones" role="img" aria-label="Répartition du temps par zone de FC">${zones.map((s, i) => (s ? `<div style="flex:${s};background:var(--z${i + 1})" title="Z${i + 1} ${ZONE_LABELS[i]}"></div>` : '')).join('')}</div>`;
  if (!legend) return bar;
  return `${bar}<div class="zleg">${ZONE_LABELS.map((l, i) => `<span><i style="background:var(--z${i + 1})"></i>Z${i + 1}</span>`).join('')}</div>`;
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
  const p = g.targetKm ? runPlan({ missingKm: g.targetKm - g.doneKm, runTimes: activities.filter((a) => a.sport === 'running').map((a) => a.startTs),
    end: new Date(now.getFullYear(), now.getMonth() + 1, 1), now }) : null;
  // Alerte sous l'anneau si retard ou aucune marge ; sinon une ligne discrète dans la carte.
  const plan = p && (p.status === 'late' || p.status === 'tight') ? planHtml(p) : '';
  const planLine = p && p.status === 'ok' ? planHtml(p, { compact: true }) : '';
  return `<div class="card hero">${ring(g.pct)}
    <div style="display:flex;flex-direction:column;gap:4px;min-width:0">
      <div class="muted">En ${now.toLocaleDateString('fr-FR', { month: 'long' })}</div>
      <div class="num" style="font-size:2.3rem;line-height:1">${fmtNum(g.doneKm)}${g.targetKm ? ` <span class="muted" style="font-size:1rem">/ ${fmtNum(g.targetKm, 0)} km</span>` : ' <span class="muted" style="font-size:1rem">km</span>'}</div>
      <div class="soft">${inMonth.length ? `${inMonth.length} sortie${inMonth.length > 1 ? 's' : ''} · ${formatDuration(dur)}${dplus ? ` · D+ ${Math.round(dplus)} m` : ''}` : 'Aucune sortie ce mois-ci'}</div>
      ${planLine}
      ${g.targetKm ? '' : '<a href="#reglages" class="muted">Fixer un objectif</a>'}
    </div></div>${plan}`;
}

function lastCard(a, settings, all) {
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)).replace('/km', '') : '–';
  const bars = paceBarsSvg(a.splits ?? [], 220, 64);
  const when = `${fmtDate(a.startTs, { weekday: 'long', day: 'numeric', month: 'short' })} · ${new Date(a.startTs).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  const stat = (label, v) => `<div><div class="muted" style="font-size:.75rem">${label}</div><div class="num" style="font-size:1.15rem;font-weight:600">${v}</div></div>`;
  return `<div class="card list-item" data-id="${esc(a.id)}">
    <div style="display:flex;gap:11px;align-items:center;margin-bottom:12px">
      <div class="typ ${typeClass(a)}" data-kind="${kindOf(a)}" title="${esc(sportLabel(a))}">${typeIcon(a)}</div>
      <div style="flex:1;min-width:0"><div class="row" style="align-items:center"><b>${shortLabel(a)}</b>${badges(a)}</div><div class="muted" style="font-size:.8rem">Dernière séance · ${when}</div></div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px">
      ${stat('Distance', fmtKm(a.distanceM, 2))}${stat('Allure', pace)}${stat('Durée', formatDuration(a.durationS))}${stat('FC moy.', a.avgHr ?? '–')}
    </div>
    ${bars ? `<div class="muted" style="font-size:.75rem;margin:12px 0 4px">Rythme au km</div>${bars}` : ''}
    ${ZONE_SHARES(a, settings, all).some(Boolean) ? '<div class="muted" style="font-size:.75rem;margin:12px 0 4px">Temps par zone de FC</div>' : ''}${zonesBar(ZONE_SHARES(a, settings, all), { legend: true })}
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
  if (code === 'sent') return `<div class="row"><span style="display:flex;align-items:center;gap:8px">${STRAVA_ICON}Envoyée sur Strava</span>${stravaLink(stravaId)}</div>`;
  if (code === 'duplicate') return `<div class="row"><span>Déjà sur Strava</span>${stravaId ? stravaLink(stravaId) : ''}</div>`;
  const label = code === 'pending' ? 'Strava traite encore le fichier.' : code === 'error' ? `Échec de l'envoi : ${esc(err)}` : 'Pas encore envoyée sur Strava.';
  const btn = code === 'pending' ? 'Vérifier' : code === 'error' ? 'Réessayer' : 'Envoyer sur Strava';
  return `<div class="soft" style="margin-bottom:10px">${label}</div><button type="button" id="toStrava">${btn}</button>`;
}

// Sans API Strava (réservée aux abonnés) : on télécharge le fichier et on ouvre la page d'import Strava.
function mountManual(box, a) {
  const draw = (status) => {
    if (ON_STRAVA.includes(String(status).split(':')[0])) {
      box.innerHTML = `<div class="row"><span style="display:flex;align-items:center;gap:8px">${STRAVA_ICON}Sur Strava</span>${a.stravaId && status !== 'manual' ? stravaLink(a.stravaId) : ''}</div>`;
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

// Formulaire de correction : distance, allure ou durée (liées entre elles), tapis/extérieur.
function editForm(a) {
  const paceS = a.distanceM > 0 ? a.durationS / (a.distanceM / 1000) : null;
  return `<div class="card" id="editBox">
    <h2 style="margin-top:0">Corriger la séance</h2>
    <p class="muted" style="margin-top:0">La montre s'est trompée de sport ? Change-le ici.</p>
    <p class="muted" style="margin-top:0">Modifie la distance ou l'allure : l'autre est recalculée avec la durée. Modifier la durée garde la distance.</p>
    <label for="eDist">Distance (km)</label><input id="eDist" inputmode="decimal" value="${fmtNum(a.distanceM / 1000, 2)}">
    <label for="ePace">Allure (min:s par km)</label><input id="ePace" inputmode="text" value="${paceS ? formatPace(paceS).replace('/km', '') : ''}">
    <label for="eDur">Durée (h:mm:ss)</label><input id="eDur" inputmode="text" value="${formatDuration(a.durationS)}">
    <label>Sport</label>
    <div class="seg" style="grid-template-columns:repeat(4,1fr)" role="group" aria-label="Sport">${Object.entries(SPORT_LABELS).map(([k, l]) => `<button type="button" data-sport="${k}" aria-pressed="${a.sport === k}">${l}</button>`).join('')}</div>
    <div id="runTypeRow" ${a.sport === 'running' ? '' : 'hidden'}>
    ${a.hasGps ? '<label>Type de course</label><p class="soft" style="margin:0">Extérieur (séance avec GPS).</p>' : `<label>Type de course</label>
      <div class="seg" role="group" aria-label="Type de course">${['outdoor', 'treadmill', 'incline'].map((t) => `<button type="button" data-type="${t}" aria-pressed="${(a.runType ?? (a.hasGps ? 'outdoor' : 'treadmill')) === t}">${TYPE_SHORT[t]}</button>`).join('')}</div>
      <div id="inclineRow" ${a.runType === 'incline' ? '' : 'hidden'}><label for="eIncl">Pente du tapis (%)</label><input id="eIncl" inputmode="decimal" value="${a.inclinePct != null ? fmtNum(a.inclinePct, a.inclinePct % 1 ? 1 : 0) : '15'}">
      <p class="muted" style="margin:4px 2px 0">Le D+ est calculé : distance × pente.</p></div>`}
    </div>
    <div class="actions"><button type="button" id="eSave">Enregistrer</button><button type="button" class="secondary" id="eCancel">Annuler</button></div>
    <div id="eOut"></div>
    <p class="muted" style="margin-bottom:0">Le fichier envoyé sur Strava reste celui de la montre : corrige aussi le sport ou la distance sur Strava si besoin.</p>
  </div>`;
}

function bindEdit(view, a, rerender) {
  const $ = (sel) => view.querySelector(sel);
  const num = (v) => Number(String(v).replace(',', '.'));
  let dur = a.durationS; let type = a.runType ?? (a.hasGps ? 'outdoor' : 'treadmill'); let sport = a.sport;
  for (const b of view.querySelectorAll('[data-sport]')) {
    b.onclick = () => {
      sport = b.dataset.sport;
      for (const o of view.querySelectorAll('[data-sport]')) o.setAttribute('aria-pressed', String(o === b));
      $('#runTypeRow').hidden = sport !== 'running';
    };
  }
  $('#eDist').oninput = () => { const km = num($('#eDist').value); if (km > 0) $('#ePace').value = formatPace(dur / km).replace('/km', ''); };
  $('#ePace').oninput = () => { const p = parsePace($('#ePace').value); if (p) $('#eDist').value = fmtNum(dur / p, 2); };
  $('#eDur').oninput = () => { const d = parseDuration($('#eDur').value); const km = num($('#eDist').value); if (d) { dur = d; if (km > 0) $('#ePace').value = formatPace(d / km).replace('/km', ''); } };
  for (const b of view.querySelectorAll('[data-type]')) {
    b.onclick = () => {
      type = b.dataset.type;
      for (const o of view.querySelectorAll('[data-type]')) o.setAttribute('aria-pressed', String(o === b));
      $('#inclineRow').hidden = type !== 'incline';
    };
  }
  $('#eCancel').onclick = () => $('#editBox').remove();
  $('#eSave').onclick = async () => {
    const km = num($('#eDist').value); const d = parseDuration($('#eDur').value);
    if (!(km > 0) || !d) { $('#eOut').innerHTML = '<div class="msg bad">Distance ou durée invalide.</div>'; return; }
    const patch = {};
    if (Math.abs(km * 1000 - a.distanceM) >= 1) patch.distanceM = Math.round(km * 1000);
    if (d !== Math.round(a.durationS)) patch.durationS = d;
    if (sport !== a.sport) patch.sport = sport;
    if (sport === 'running' && type && !a.hasGps) {
      const pct = num($('#eIncl')?.value ?? '');
      if (type === 'incline' && !(pct > 0 && pct <= 40)) { $('#eOut').innerHTML = '<div class="msg bad">Pente invalide (en %, entre 0 et 40).</div>'; return; }
      if (type !== a.runType || sport !== a.sport || (type === 'incline' && pct !== a.inclinePct)) {
        patch.runType = type;
        if (type === 'incline') patch.inclinePct = pct;
      }
    }
    if (!Object.keys(patch).length) { $('#editBox').remove(); return; }
    try { await patchActivity(a.id, patch); rerender(); } catch (e) { $('#eOut').innerHTML = errorBox(e); }
  };
}

async function renderDetail(view, id) {
  let a; let settings; let all;
  try { [a, settings, all] = await Promise.all([getActivity(id), getSettings(), getActivities().catch(() => [])]); } catch (e) { view.innerHTML = errorBox(e); return; }
  const fcMax = fcMaxOf(settings, new Date(), all);
  const fcSource = settings.fcMax ? 'saisie dans Réglages' : fcMax > fcMaxOf(settings) ? 'la plus haute FC atteinte dans tes séances' : '220 − ton âge';
  const zones = hrZones(a.track.hrSamples ?? [], fcMax);
  const zTotal = zones.reduce((x, y) => x + y, 0);
  const ranges = zoneRanges(fcMax);
  const pace = a.distanceM > 0 ? formatPace(a.durationS / (a.distanceM / 1000)) : '–';
  const alt = a.track.altSamples ?? [];
  const hasAlt = alt.length > 1 && Math.max(...alt.map((p) => p[2])) - Math.min(...alt.map((p) => p[2])) >= 1;
  view.innerHTML = `
    <a href="#courses" class="muted">← Toutes les séances</a>
    <div class="row" style="margin:12px 4px 8px;align-items:center">
      <div style="display:flex;gap:10px;align-items:center;min-width:0"><div class="typ ${typeClass(a)}">${typeIcon(a)}</div>
        <div><h2 style="margin:0">${sportLabel(a)}</h2><div class="muted" style="font-size:.8rem;display:flex;gap:6px;align-items:center">${fmtDate(a.startTs, { weekday: 'long', day: 'numeric', month: 'long' })}${badges(a)}</div></div></div>
      <button type="button" class="secondary" id="editBtn" style="padding:8px 14px;font-size:.85rem">Corriger</button>
    </div>
    ${a.edited ? '<p class="muted" style="margin:0 4px 8px">Séance corrigée à la main.</p>' : ''}
    <div id="editSlot"></div>
    <div class="card grid">
      <div class="stat">Distance<b>${fmtKm(a.distanceM, 2)}</b></div>
      <div class="stat">Durée<b>${formatDuration(a.durationS)}</b></div>
      <div class="stat">Allure<b>${pace}</b></div>
      <div class="stat">FC moy / max<b>${a.avgHr ?? '–'} / ${a.maxHr ?? '–'}</b></div>
      <div class="stat">D+${a.runType === 'incline' ? ' (calculé)' : ''}<b>${a.ascentM != null ? `${Math.round(a.ascentM)} m` : '–'}</b></div>
      <div class="stat">Pas<b>${a.steps != null ? a.steps.toLocaleString('fr-FR') : '–'}</b></div>
      <div class="stat">Foulée moy.<b>${a.strideM != null ? `${fmtNum(a.strideM, 2)} m` : '–'}</b></div>
      ${a.sport === 'running' ? `<div class="stat">Type<b>${a.runType === 'incline' ? `Pente ${pctTxt(a.inclinePct)}` : TYPE_SHORT[a.runType] ?? '–'}</b></div>` : ''}
    </div>
    <div class="card" id="stravaBox"><span class="muted">Strava…</span></div>
    ${a.track.points?.length ? '<div id="map" class="map"></div>' : ''}
    ${a.track.hrSamples?.length ? '<h2>Fréquence cardiaque</h2><div class="card"><div class="chart"><canvas id="hrChart"></canvas></div></div>' : ''}
    ${zTotal ? `<h2>Zones de FC</h2><div class="card">${zonesBar(zones)}
      <table><tr><th>Zone</th><th>Plage</th><th>Temps</th><th>%</th></tr>${zones.map((s, i) => `<tr><td><span class="sw" style="background:var(--z${i + 1})"></span>Z${i + 1} ${ZONE_LABELS[i]}</td><td>${ranges[i][0]}–${ranges[i][1]}</td><td>${formatDuration(s)}</td><td>${Math.round((s / zTotal) * 100)} %</td></tr>`).join('')}</table>
      <p class="muted" style="margin:8px 0 0">Plages calculées sur une FC max de ${fcMax} bpm (${fcSource}). Tu peux la fixer dans Réglages, par exemple après un test d'effort.</p></div>` : ''}
    ${hasAlt ? '<h2>Dénivelé</h2><div class="card"><div class="chart"><canvas id="altChart"></canvas></div></div>' : ''}
    ${a.splits.length ? `<h2>Temps au km</h2><div class="card">${paceBarsSvg(a.splits, 320, 70)}<table style="margin-top:8px"><tr><th>Km</th><th>Temps</th><th>FC</th></tr>
      ${a.splits.map((s) => `<tr><td>${s.km}</td><td>${formatPace(s.durationS).replace('/km', '')}</td><td>${s.avgHr ?? '–'}</td></tr>`).join('')}</table></div>` : ''}`;
  view.querySelector('#editBtn').onclick = () => {
    const slot = view.querySelector('#editSlot');
    if (slot.firstChild) { slot.innerHTML = ''; return; }
    slot.innerHTML = editForm(a);
    bindEdit(view, a, () => renderDetail(view, id));
  };
  mountStrava(view.querySelector('#stravaBox'), a);
  if (a.track.points?.length) drawMap(view.querySelector('#map'), a.track.points).catch(() => { view.querySelector('#map').outerHTML = '<p class="muted">Carte indisponible hors ligne.</p>'; });
  if (a.track.hrSamples?.length) hrChart(view.querySelector('#hrChart'), a.track.hrSamples, fcMax).catch(() => {});
  if (hasAlt) elevationChart(view.querySelector('#altChart'), alt).catch(() => {});
}

export async function render(view, [id] = []) {
  if (id) return renderDetail(view, id);
  let list;
  try { list = await getActivities(); } catch (e) { view.innerHTML = errorBox(e); return; }
  if (!list.length) { view.innerHTML = '<p class="muted">Aucune séance. Partage une séance depuis Gadgetbridge pour commencer.</p>'; return; }
  const sorted = [...list].sort((x, y) => y.startTs - x.startTs);
  const [settings, weights, last] = await Promise.all([
    getSettings().catch(() => ({})), getWeights().catch(() => []), getActivity(sorted[0].id).catch(() => sorted[0])]);
  const rest = sorted.slice(1); // courses, randos et le reste, par date
  view.innerHTML = `${monthCard(list, settings)}${lastCard(last, settings, list)}${bodyTiles(weights)}
    ${rest.length ? `<h2>Séances précédentes</h2><div id="restList"></div>` : ''}`;
  for (const el of view.querySelectorAll('[data-id]')) el.addEventListener('click', () => { location.hash = `courses/${el.dataset.id}`; });
  const box = view.querySelector('#restList');
  if (box) renderRest(box, rest);
}

// Liste des séances précédentes, filtrable en touchant la pastille de type.
function renderRest(box, rest) {
  let kind = null;
  try { kind = sessionStorage.getItem('restKind'); } catch {}
  if (kind && !rest.some((a) => kindOf(a) === kind)) kind = null;
  const shown = kind ? rest.filter((a) => kindOf(a) === kind) : rest;
  box.innerHTML = `${kind ? `<button class="filterchip" type="button" aria-label="Retirer le filtre">${esc(KIND_LABELS[kind])} · ${shown.length} <span aria-hidden="true">✕</span></button>` : ''}
    ${shown.map(line).join('')}`;
  const set = (k) => { try { k ? sessionStorage.setItem('restKind', k) : sessionStorage.removeItem('restKind'); } catch {} renderRest(box, rest); };
  box.querySelector('.filterchip')?.addEventListener('click', () => set(null));
  for (const el of box.querySelectorAll('[data-id]')) el.addEventListener('click', () => { location.hash = `courses/${el.dataset.id}`; });
  for (const t of box.querySelectorAll('.typ[data-kind]')) {
    t.setAttribute('role', 'button');
    t.setAttribute('aria-label', kind ? 'Afficher toutes les séances' : `Filtrer : ${KIND_LABELS[t.dataset.kind]}`);
    t.addEventListener('click', (e) => { e.stopPropagation(); set(kind === t.dataset.kind ? null : t.dataset.kind); });
  }
}
