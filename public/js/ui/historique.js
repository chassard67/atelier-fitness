// Écran Historique : totaux, poids, records, régularité, allure.
import { getActivities, getWeights } from '../api.js';
import { totals, records, paceSeries, weightSeries, calendar, formatDuration, formatPace } from '../stats.js';
import { fmtDate, fmtNum, errorBox, loadScript, cssVar } from './dom.js';

const charts = [];

function recordRow(label, rec, fmt) {
  if (!rec) return `<tr><td>${label}</td><td colspan="2" class="muted">–</td></tr>`;
  return `<tr class="list-item" data-id="${rec.activityId}"><td>${label}</td><td>${fmt(rec.value)}</td><td class="muted">${fmtDate(rec.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td></tr>`;
}

function calendarHtml(activities, year) {
  const cal = calendar(activities, year);
  const start = new Date(year, 0, 1);
  const offset = (start.getDay() + 6) % 7; // lundi = 0
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push('<i style="visibility:hidden"></i>');
  for (let d = new Date(start); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const key = `${year}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const k = cal.get(key) ?? 0;
    const alpha = k ? Math.min(1, 0.3 + k / 15) : 0;
    cells.push(`<i title="${key}${k ? ` · ${fmtNum(k)} km` : ''}" ${k ? `style="background:color-mix(in srgb, var(--accent-line) ${Math.round(alpha * 100)}%, var(--line))"` : ''}></i>`);
  }
  // 7 lignes (jours) × 53 colonnes (semaines) : on remplit colonne par colonne
  return `<div class="cal" style="grid-auto-flow:column;grid-template-rows:repeat(7,auto);grid-template-columns:none;grid-auto-columns:1fr">${cells.join('')}</div>`;
}

async function drawCharts(view, weights, pace) {
  const Chart = await loadScript('/vendor/chart.umd.js', 'Chart');
  const accent = cssVar('--accent-line'); const soft = cssVar('--z2'); const warm = cssVar('--z4');
  Chart.defaults.color = cssVar('--muted');
  Chart.defaults.borderColor = cssVar('--line');
  Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
  while (charts.length) charts.pop().destroy();
  const ws = weightSeries(weights);
  const dateLabel = (ts) => new Date(ts).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  if (ws.length) {
    charts.push(new Chart(view.querySelector('#wchart'), {
      type: 'line',
      data: {
        labels: ws.map((w) => dateLabel(w.ts)),
        datasets: [
          { label: 'Poids (kg)', data: ws.map((w) => w.weightKg), borderColor: soft, pointRadius: 2, yAxisID: 'y' },
          { label: 'Moyenne 7 j', data: ws.map((w) => w.avgKg), borderColor: accent, pointRadius: 0, borderWidth: 3, yAxisID: 'y' },
          { label: 'Masse grasse (%)', data: ws.map((w) => w.fatPct), borderColor: warm, pointRadius: 2, spanGaps: true, yAxisID: 'y1' },
        ],
      },
      options: { responsive: true, interaction: { mode: 'index', intersect: false },
        scales: { y: { position: 'left' }, y1: { position: 'right', grid: { drawOnChartArea: false } } } },
    }));
  }
  if (pace.length) {
    charts.push(new Chart(view.querySelector('#pchart'), {
      type: 'line',
      data: { labels: pace.map((p) => dateLabel(p.date)), datasets: [{ label: 'Allure (min/km)', data: pace.map((p) => p.paceSecPerKm / 60), borderColor: accent, backgroundColor: accent, pointRadius: 3 }] },
      options: { responsive: true, scales: { y: { reverse: true, ticks: { callback: (v) => formatPace(v * 60).replace('/km', '') } } },
        plugins: { tooltip: { callbacks: { label: (c) => formatPace(c.parsed.y * 60) } } } },
    }));
  }
}

export async function render(view) {
  let activities; let weights;
  try { [activities, weights] = await Promise.all([getActivities(), getWeights()]); } catch (e) { view.innerHTML = errorBox(e); return; }
  const t = totals(activities, { sport: 'running' });
  const rec = records(activities);
  const pace = paceSeries(activities);
  const year = new Date().getFullYear();
  const years = Object.keys(t.byYear).sort().reverse();
  const months = Object.entries(t.byMonth).sort().reverse().slice(0, 12);

  view.innerHTML = `
    <div class="card"><div class="muted">Total couru</div><div class="big">${fmtNum(t.allKm, 0)} km</div>
      <table>${years.map((y) => `<tr><td>${y}</td><td>${fmtNum(t.byYear[y], 0)} km</td></tr>`).join('')}</table></div>
    <h2>12 derniers mois</h2>
    <div class="card"><table>${months.map(([m, k]) => `<tr><td>${new Date(`${m}-01T00:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</td><td>${fmtNum(k)} km</td></tr>`).join('') || '<tr><td class="muted">–</td></tr>'}</table></div>
    <h2>Poids et masse grasse</h2>
    <div class="card">${weights.length ? '<canvas id="wchart"></canvas>' : '<p class="muted">Aucune pesée.</p>'}</div>
    <h2>Records</h2>
    <div class="card"><table>
      ${recordRow('5 km', rec.best5k, formatDuration)}
      ${recordRow('10 km', rec.best10k, formatDuration)}
      ${recordRow('Semi', rec.best21k, formatDuration)}
      ${recordRow('Plus longue', rec.longest, (m) => `${fmtNum(m / 1000)} km`)}
    </table></div>
    <h2>Régularité ${year}</h2>
    <div class="card">${calendarHtml(activities, year)}</div>
    <h2>Allure</h2>
    <div class="card">${pace.length ? '<canvas id="pchart"></canvas>' : '<p class="muted">Pas encore de course de 3 km ou plus.</p>'}</div>
    <h2>Santé</h2>
    <div class="card muted">Pas, FC au repos et sommeil : disponibles après l'import de la sauvegarde Gadgetbridge (étape suivante du projet).</div>`;

  for (const el of view.querySelectorAll('[data-id]')) el.addEventListener('click', () => { location.hash = `courses/${el.dataset.id}`; });
  if (weights.length || pace.length) drawCharts(view, weights, pace).catch(() => {});
}
