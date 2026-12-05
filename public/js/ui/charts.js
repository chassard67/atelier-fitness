// Graphiques (Chart.js) aux couleurs du thème : FC, dénivelé, poids, masse grasse.
import { loadScript, cssVar } from './dom.js';

const live = new WeakMap(); // canvas → graphique, pour le remplacer proprement

export async function chartLib() {
  const Chart = await loadScript('/vendor/chart.umd.js', 'Chart');
  Chart.defaults.color = cssVar('--muted');
  Chart.defaults.borderColor = cssVar('--line');
  Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.maintainAspectRatio = false;
  return Chart;
}

function mount(Chart, canvas, config) {
  live.get(canvas)?.destroy();
  const c = new Chart(canvas, config);
  live.set(canvas, c);
  return c;
}

// Couleur #rrggbb → rgba (le canevas ne comprend pas toujours color-mix).
export function withAlpha(hex, a) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})` : hex;
}

// Pas des graduations de temps : 5, 10, 15, 20 ou 30 min selon la durée (environ 5 graduations).
const niceStep = (totalS) => [300, 600, 900, 1200, 1800, 3600].find((s) => totalS / s <= 6) ?? 3600;

const fmtMin = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const dateFr = (ts, long) => new Date(ts).toLocaleDateString('fr-FR', long ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' });

// FC au fil de la séance, la courbe prend la couleur de la zone (mêmes couleurs que la barre des zones).
export async function hrChart(canvas, hrSamples, fcMax) {
  const Chart = await chartLib();
  const zoneColor = (hr) => cssVar(`--z${Math.max(1, Math.min(5, Math.floor((hr / fcMax - 0.5) * 10) + 1))}`);
  const step = Math.max(1, Math.ceil(hrSamples.length / 400));
  const pts = hrSamples.filter((_, i) => i % step === 0).map(([t, hr]) => ({ x: t, y: hr }));
  return mount(Chart, canvas, {
    type: 'line',
    data: { datasets: [{ data: pts, pointRadius: 0, borderWidth: 2.5, tension: 0.2,
      segment: { borderColor: (ctx) => zoneColor(ctx.p1.parsed.y) } }] },
    options: { parsing: false, interaction: { mode: 'nearest', axis: 'x', intersect: false },
      scales: { x: { type: 'linear', min: 0, max: pts.at(-1)?.x, ticks: { stepSize: niceStep(pts.at(-1)?.x ?? 600), callback: (v) => fmtMin(v) } }, y: { title: { display: true, text: 'bpm' } } },
      plugins: { tooltip: { callbacks: { title: (i) => fmtMin(i[0].parsed.x), label: (i) => `${i.parsed.y} bpm` } } } },
  });
}

// Profil d'altitude en fonction de la distance.
export async function elevationChart(canvas, altSamples) {
  const Chart = await chartLib();
  const step = Math.max(1, Math.ceil(altSamples.length / 400));
  const pts = altSamples.filter((_, i) => i % step === 0).map(([, d, h]) => ({ x: d / 1000, y: h }));
  const accent = cssVar('--accent-line');
  return mount(Chart, canvas, {
    type: 'line',
    data: { datasets: [{ data: pts, pointRadius: 0, borderWidth: 2, borderColor: accent, fill: 'start',
      backgroundColor: withAlpha(accent, 0.2), tension: 0.2 }] },
    options: { parsing: false, interaction: { mode: 'nearest', axis: 'x', intersect: false },
      scales: { x: { type: 'linear', ticks: { callback: (v) => `${v} km`, maxTicksLimit: 6 } }, y: { title: { display: true, text: 'm' } } },
      plugins: { tooltip: { callbacks: { title: (i) => `${i[0].parsed.x.toFixed(2).replace('.', ',')} km`, label: (i) => `${Math.round(i.parsed.y)} m` } } } },
  });
}

// Une courbe datée (poids ou masse grasse) : points = mesures, trait épais = moyenne glissante.
export async function datedChart(canvas, { points, trend, unit, decimals = 1, goal }) {
  const Chart = await chartLib();
  const accent = cssVar('--accent-line'); const soft = cssVar('--z2');
  const datasets = [
    { data: points, borderColor: soft, backgroundColor: soft, pointRadius: points.length > 60 ? 0 : 3, borderWidth: 1, showLine: points.length > 1 },
  ];
  if (trend) datasets.push({ data: trend, borderColor: accent, pointRadius: 0, borderWidth: 3, tension: 0.3 });
  if (goal != null && points.length) {
    const xs = points.map((p) => p.x);
    datasets.push({ data: [{ x: Math.min(...xs), y: goal }, { x: Math.max(...xs), y: goal }], borderColor: cssVar('--muted'), borderDash: [6, 6], borderWidth: 1.5, pointRadius: 0 });
  }
  return mount(Chart, canvas, {
    type: 'line',
    data: { datasets },
    options: { parsing: false, interaction: { mode: 'nearest', axis: 'x', intersect: false },
      scales: {
        x: { type: 'linear', min: points[0]?.x, max: points.at(-1)?.x, ticks: { maxTicksLimit: 5, callback: (v) => dateFr(v, false) } },
        y: { title: { display: true, text: unit }, ticks: { callback: (v) => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: decimals }) } },
      },
      plugins: { tooltip: { filter: (i) => i.datasetIndex === 0, callbacks: {
        title: (i) => dateFr(i[0].parsed.x, true),
        label: (i) => `${i.parsed.y.toLocaleString('fr-FR', { maximumFractionDigits: decimals })} ${unit}`,
      } } },
    },
  });
}
