// Bloc « poids et masse grasse » partagé par Historique et Peser : deux graphes séparés, lisibles.
import { weightSeries } from '../stats.js';
import { fmtNum } from './dom.js';
import { datedChart } from './charts.js';

export function weightBlockHtml(weights) {
  if (!weights.length) return '<div class="card"><p class="muted" style="margin:0">Aucune pesée sur cette période.</p></div>';
  const hasFat = weights.some((w) => w.fatPct != null);
  const first = weights[0]; const last = weights.at(-1);
  const delta = Math.round((last.weightKg - first.weightKg) * 10) / 10;
  return `<div class="card">
      <div class="row"><b>Poids</b><span class="soft">${fmtNum(last.weightKg, 1)} kg${weights.length > 1 ? ` · ${delta > 0 ? '+' : delta < 0 ? '−' : ''}${fmtNum(Math.abs(delta), 1)} kg sur la période` : ''}</span></div>
      <div class="chart"><canvas id="wChart"></canvas></div>
      <div class="zleg"><span><i style="background:var(--z2)"></i>Pesées</span><span><i style="background:var(--accent-line)"></i>Tendance (moyenne 7 jours)</span><span class="goal-leg" hidden></span></div>
    </div>
    ${hasFat ? `<div class="card"><div class="row"><b>Masse grasse</b><span class="soft">${(() => { const f = [...weights].reverse().find((w) => w.fatPct != null); return f ? `${fmtNum(f.fatPct, 1)} %` : ''; })()}</span></div>
      <div class="chart"><canvas id="fChart"></canvas></div></div>` : ''}`;
}

export async function drawWeightBlock(view, weights, goalKg) {
  if (!weights.length) return;
  const series = weightSeries(weights);
  await datedChart(view.querySelector('#wChart'), {
    points: series.map((w) => ({ x: w.ts, y: w.weightKg })),
    trend: series.length > 2 ? series.map((w) => ({ x: w.ts, y: w.avgKg })) : null,
    unit: 'kg',
  });
  if (goalKg != null) {
    const leg = view.querySelector('.goal-leg');
    if (leg) { leg.textContent = `Poids cible : ${fmtNum(goalKg, 1)} kg`; leg.hidden = false; }
  }
  const fat = weights.filter((w) => w.fatPct != null);
  if (fat.length && view.querySelector('#fChart')) {
    await datedChart(view.querySelector('#fChart'), { points: fat.map((w) => ({ x: w.ts, y: w.fatPct })), unit: '%' });
  }
}
