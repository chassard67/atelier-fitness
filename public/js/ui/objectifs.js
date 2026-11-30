// Écran Objectifs : km du mois et de l'année, poids vers la cible.
import { getActivities, getSettings, getWeights } from '../api.js';
import { goalProgress } from '../stats.js';
import { fmtNum, errorBox } from './dom.js';

const bar = (title, p, unit = 'km') => `<div class="card"><div class="row"><b>${title}</b>
  <span>${fmtNum(p.doneKm)} ${p.targetKm ? `/ ${fmtNum(p.targetKm, 0)}` : ''} ${unit}</span></div>
  ${p.pct != null ? `<div class="bar"><div style="width:${Math.min(100, p.pct)}%"></div></div><div class="muted">${p.pct} %</div>` : '<div class="muted">Pas d\'objectif : à définir dans Réglages.</div>'}</div>`;

export async function render(view) {
  let activities; let settings; let weights;
  try { [activities, settings, weights] = await Promise.all([getActivities(), getSettings(), getWeights()]); } catch (e) { view.innerHTML = errorBox(e); return; }
  const g = goalProgress(activities, settings.goals ?? {}, new Date());
  const now = new Date();
  const month = now.toLocaleDateString('fr-FR', { month: 'long' });
  const last = weights.at(-1);
  const first = weights[0];
  const target = settings.goals?.targetWeightKg;
  let weightCard = '<div class="card muted">Aucune pesée pour l\'instant.</div>';
  if (last) {
    const pct = target && first && first.weightKg !== target
      ? Math.max(0, Math.min(100, Math.round(((first.weightKg - last.weightKg) / (first.weightKg - target)) * 100))) : null;
    weightCard = `<div class="card"><div class="row"><b>Poids</b><span>${fmtNum(last.weightKg, 1)} kg${target ? ` → ${fmtNum(target, 1)} kg` : ''}</span></div>
      ${pct != null ? `<div class="bar"><div style="width:${pct}%"></div></div><div class="muted">${pct} % du chemin depuis ${fmtNum(first.weightKg, 1)} kg · reste ${fmtNum(Math.abs(last.weightKg - target), 1)} kg</div>` : '<div class="muted">Pas de poids cible : à définir dans Réglages.</div>'}</div>`;
  }
  view.innerHTML = `${bar(`Course en ${month}`, g.month)}${bar(`Course en ${now.getFullYear()}`, g.year)}${weightCard}`;
}
