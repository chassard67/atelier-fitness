// Écran Historique : par année ou par mois (flèches pour naviguer), régularité, poids, records, allure.
import { getActivities, getWeights, getSettings } from '../api.js';
import { totals, records, paceSeries, yearGrid, monthGrid, formatDuration, formatPace } from '../stats.js';
import { esc, fmtDate, fmtKm, fmtNum, errorBox, cssVar } from './dom.js';
import { chartLib } from './charts.js';
import { weightBlockHtml, drawWeightBlock } from './poids.js';
import { line as activityLine } from './courses.js';

// Filtre de l'historique : tout, course seule, ou marche/rando seule (mémorisé sur l'appareil).
const FILTERS = { tout: ['running', 'walking'], course: ['running'], rando: ['walking'] };
const getFilter = () => { try { return FILTERS[localStorage.getItem('histSport')] ? localStorage.getItem('histSport') : 'tout'; } catch { return 'tout'; } };

const pad = (n) => String(n).padStart(2, '0');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const MONTHS_SHORT = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

function recordRow(label, rec, fmt) {
  if (!rec) return `<tr><td>${label}</td><td colspan="2" class="muted">–</td></tr>`;
  return `<tr class="list-item" data-id="${rec.activityId}"><td>${label}</td><td>${fmt(rec.value)}</td><td class="muted">${fmtDate(rec.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td></tr>`;
}

const shade = (k) => (k ? `color-mix(in srgb, var(--accent-line) ${Math.round(Math.min(1, 0.3 + k / 15) * 100)}%, var(--line))` : 'var(--line)');

// Régularité de l'année en SVG : cases carrées sur une grille exacte (plus de décalage d'une ligne à l'autre).
function yearHeatmap(activities, year, sports) {
  const g = yearGrid(activities, year, { sports });
  const S = 11; const G = 2; const top = 14; const left = 14;
  const w = left + g.cols * (S + G); const h = top + 7 * (S + G);
  const cells = g.cells.map((c) => `<rect x="${left + c.col * (S + G)}" y="${top + c.row * (S + G)}" width="${S}" height="${S}" rx="2" style="fill:${shade(c.km)}"><title>${c.date}${c.km ? ` · ${fmtNum(c.km)} km` : ''}</title></rect>`).join('');
  const months = g.monthCols.map((col, m) => `<text x="${left + col * (S + G)}" y="10">${MONTHS_SHORT[m]}</text>`).join('');
  const days = ['L', 'M', 'V'].map((d, i) => `<text x="0" y="${top + [0, 2, 4][i] * (S + G) + 9}">${d}</text>`).join('');
  return `<svg class="heat" viewBox="0 0 ${w} ${h}" role="img" aria-label="Jours courus en ${year}">${months}${days}${cells}</svg>`;
}

// Barres des km par mois de l'année (cliquables → vue du mois).
function monthBars(byMonth, year) {
  const vals = Array.from({ length: 12 }, (_, m) => byMonth[`${year}-${pad(m + 1)}`] ?? 0);
  const max = Math.max(...vals, 1);
  return `<div class="mbars">${vals.map((v, m) => `<a href="#historique/${year}-${pad(m + 1)}" class="mbar" title="${fmtNum(v)} km">
      <span class="v">${v ? fmtNum(v, 0) : ''}</span><span class="b" style="height:${Math.round((v / max) * 100)}%"></span><span class="l">${MONTHS_SHORT[m]}</span></a>`).join('')}</div>`;
}

function monthCalendar(activities, year, month, sports) {
  const g = monthGrid(activities, year, month, { sports });
  const head = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => `<div class="dh">${d}</div>`).join('');
  const cells = g.flat().map((c) => (c ? `<div class="dc${c.km ? ' on' : ''}" style="${c.km ? `background:${shade(c.km)}` : ''}"><span>${c.day}</span>${c.km ? `<b>${fmtNum(c.km, c.km < 10 ? 1 : 0)}</b>` : ''}</div>` : '<div></div>')).join('');
  return `<div class="mcal">${head}${cells}</div>`;
}

const sum = (list, f) => list.reduce((t, a) => t + (f(a) ?? 0), 0);

function periodSummary(list) {
  return `<div class="grid">
    <div class="stat">Distance<b>${fmtNum(sum(list, (a) => a.distanceM) / 1000, 0)} km</b></div>
    <div class="stat">Sorties<b>${list.length}</b></div>
    <div class="stat">Durée<b>${formatDuration(sum(list, (a) => a.durationS))}</b></div>
    <div class="stat">D+<b>${Math.round(sum(list, (a) => a.ascentM))} m</b></div>
  </div>`;
}

async function paceChart(view, pace) {
  const canvas = view.querySelector('#pChart');
  if (!canvas || !pace.length) return;
  const Chart = await chartLib();
  const accent = cssVar('--accent-line');
  new Chart(canvas, {
    type: 'line',
    data: { datasets: [{ data: pace.map((p) => ({ x: p.date, y: p.paceSecPerKm / 60 })), borderColor: accent, backgroundColor: accent, pointRadius: 3, tension: 0.2 }] },
    options: { parsing: false,
      scales: { x: { type: 'linear', min: pace[0].date, max: pace.at(-1).date, ticks: { maxTicksLimit: 5, callback: (v) => new Date(v).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) } },
        y: { reverse: true, title: { display: true, text: 'min/km' }, ticks: { callback: (v) => formatPace(v * 60).replace('/km', '') } } },
      plugins: { tooltip: { callbacks: { title: (i) => new Date(i[0].parsed.x).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }), label: (c) => formatPace(c.parsed.y * 60) } } } },
  });
}

export async function render(view, [sel] = []) {
  let activities; let weights; let settings;
  try { [activities, weights, settings] = await Promise.all([getActivities(), getWeights(), getSettings().catch(() => ({}))]); } catch (e) { view.innerHTML = errorBox(e); return; }
  const now = new Date();
  const mm = /^(\d{4})-(\d{2})$/.exec(sel ?? '');
  const yy = /^(\d{4})$/.exec(sel ?? '');
  const isMonth = Boolean(mm);
  const year = mm ? Number(mm[1]) : yy ? Number(yy[1]) : now.getFullYear();
  const month = mm ? Number(mm[2]) - 1 : now.getMonth();
  const from = isMonth ? new Date(year, month, 1) : new Date(year, 0, 1);
  const to = isMonth ? new Date(year, month + 1, 1) : new Date(year + 1, 0, 1);
  const inPeriod = (ts) => ts >= from.getTime() && ts < to.getTime();
  const filter = getFilter();
  const sports = FILTERS[filter];
  const runsP = activities.filter((a) => sports.includes(a.sport) && inPeriod(a.startTs)).sort((a, b) => b.startTs - a.startTs);
  const tf = totals(activities.filter((a) => sports.includes(a.sport)));
  const weightsP = weights.filter((w) => inPeriod(w.ts));
  const t = totals(activities, { sport: 'running' });
  const rec = records(activities);
  const pace = filter === 'rando' ? [] : paceSeries(activities).filter((p) => inPeriod(p.date));

  const prevKey = isMonth ? `${month === 0 ? year - 1 : year}-${pad(month === 0 ? 12 : month)}` : String(year - 1);
  const nextDate = isMonth ? new Date(year, month + 1, 1) : new Date(year + 1, 0, 1);
  const nextKey = isMonth ? `${nextDate.getFullYear()}-${pad(nextDate.getMonth() + 1)}` : String(year + 1);
  const hasNext = nextDate <= now;
  const title = isMonth ? cap(from.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })) : String(year);
  const curMonthKey = `${year}-${pad(isMonth ? month + 1 : (year === now.getFullYear() ? now.getMonth() + 1 : 12))}`;

  const EMPTY = { tout: 'Aucune séance', course: 'Aucune course', rando: 'Aucune rando' };
  const hidden = filter === 'tout' ? 0 : activities.filter((a) => FILTERS.tout.includes(a.sport) && !sports.includes(a.sport) && inPeriod(a.startTs)).length;
  const emptyMsg = `<div class="card muted">${EMPTY[filter]} ${isMonth ? 'ce mois-ci' : 'cette année'}.${hidden
    ? ` ${hidden} séance${hidden > 1 ? 's' : ''} masquée${hidden > 1 ? 's' : ''} par le filtre « ${filter === 'course' ? 'Course' : 'Rando'} ». <button type="button" class="linkbtn" data-filter="tout">Tout afficher</button>` : ''}</div>`;

  view.innerHTML = `
    <div class="stickybar">
    <div class="seg" style="margin-bottom:8px" role="group" aria-label="Activités">
      ${Object.entries({ tout: 'Tout', course: 'Course', rando: 'Rando' }).map(([k, l]) => `<button type="button" data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}
    </div>
    <div class="seg" style="grid-template-columns:repeat(2,1fr);margin-bottom:12px" role="group" aria-label="Période">
      <button type="button" data-go="${year}" aria-pressed="${!isMonth}">Année</button>
      <button type="button" data-go="${curMonthKey}" aria-pressed="${isMonth}">Mois</button>
    </div>
    </div>
    <div class="monthnav">
      <a class="navbtn" href="#historique/${prevKey}" aria-label="Période précédente">‹</a>
      <b>${title}</b>
      ${hasNext ? `<a class="navbtn" href="#historique/${nextKey}" aria-label="Période suivante">›</a>` : '<span class="navbtn" aria-hidden="true"></span>'}
    </div>
    <div class="card">${periodSummary(runsP)}</div>
    ${!isMonth && !runsP.length && hidden ? emptyMsg : ''}
    ${isMonth ? `
      <h2>Calendrier</h2><div class="card">${monthCalendar(activities, year, month, sports)}</div>
      <h2>Séances du mois</h2>
      ${runsP.length ? runsP.map(activityLine).join('') : emptyMsg}
    ` : `
      <h2>Km par mois</h2><div class="card">${monthBars(tf.byMonth, year)}</div>
      <h2>Régularité</h2><div class="card">${yearHeatmap(activities, year, sports)}</div>
    `}
    <h2>Poids et masse grasse</h2>
    ${weightBlockHtml(weightsP)}
    <h2>Allure (course)</h2>
    <div class="card">${pace.length ? '<div class="chart"><canvas id="pChart"></canvas></div>' : '<p class="muted" style="margin:0">Pas de course de 3 km ou plus sur cette période.</p>'}</div>
    <h2>Records (toutes périodes)</h2>
    <div class="card"><table>
      ${recordRow('5 km', rec.best5k, formatDuration)}
      ${recordRow('10 km', rec.best10k, formatDuration)}
      ${recordRow('Semi', rec.best21k, formatDuration)}
      ${recordRow('Plus longue', rec.longest, (m) => `${fmtNum(m / 1000)} km`)}
    </table>
    <p class="muted" style="margin:8px 0 0">Total depuis le début : ${fmtNum(t.allKm, 0)} km.</p></div>`;

  for (const b of view.querySelectorAll('[data-filter]')) {
    b.addEventListener('click', () => { try { localStorage.setItem('histSport', b.dataset.filter); } catch { /* */ } render(view, [sel]); });
  }
  for (const b of view.querySelectorAll('[data-go]')) b.addEventListener('click', () => { location.hash = `historique/${b.dataset.go}`; });
  for (const el of view.querySelectorAll('[data-id]')) el.addEventListener('click', () => { location.hash = `courses/${el.dataset.id}`; });
  drawWeightBlock(view, weightsP, settings.goals?.targetWeightKg).catch(() => {});
  paceChart(view, pace).catch(() => {});
}
