// Écran Objectifs : un mois au choix (flèches pour remonter le temps), atteint ou non, l'année, le poids.
import { getActivities, getSettings, getWeights } from '../api.js';
import { totals, periodGoal } from '../stats.js';
import { fmtNum, errorBox } from './dom.js';

const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const monthName = (d, year = true) => d.toLocaleDateString('fr-FR', year ? { month: 'long', year: 'numeric' } : { month: 'long' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const BADGE = {
  reached: '<span class="badge ok">Atteint ✓</span>',
  missed: '<span class="badge ko">Non atteint</span>',
  ongoing: '<span class="badge run">En cours</span>',
  none: '',
};

function goalCard(title, g, { subtitle = '' } = {}) {
  let detail = '<div class="muted">Pas d\'objectif : à définir dans Réglages.</div>';
  if (g.status === 'reached') detail = `<div class="soft">Objectif de ${fmtNum(g.targetKm, 0)} km dépassé (${g.pct} %).</div>`;
  if (g.status === 'missed') detail = `<div class="soft">Il a manqué ${fmtNum(g.missingKm)} km sur ${fmtNum(g.targetKm, 0)} km (${g.pct} %).</div>`;
  if (g.status === 'ongoing') {
    const perWeek = g.missingKm / Math.max(1, g.daysLeft / 7);
    detail = `<div class="soft">Reste ${fmtNum(g.missingKm)} km en ${g.daysLeft} jour${g.daysLeft > 1 ? 's' : ''}${g.daysLeft > 7 ? ` (≈ ${fmtNum(perWeek)} km par semaine)` : ''}.</div>`;
  }
  return `<div class="card">
    <div class="row" style="align-items:center"><b>${title}</b>${BADGE[g.status] ?? ''}</div>
    ${subtitle}
    <div class="num" style="font-size:2rem;margin:6px 0 2px">${fmtNum(g.doneKm)}<span class="muted" style="font-size:1rem">${g.targetKm ? ` / ${fmtNum(g.targetKm, 0)}` : ''} km</span></div>
    ${g.pct != null ? `<div class="bar"><div style="width:${Math.min(100, g.pct)}%${g.status === 'missed' ? ';background:var(--z4)' : ''}"></div></div>` : ''}
    ${detail}
  </div>`;
}

export async function render(view, [sel] = []) {
  let activities; let settings; let weights;
  try { [activities, settings, weights] = await Promise.all([getActivities(), getSettings(), getWeights()]); } catch (e) { view.innerHTML = errorBox(e); return; }
  const now = new Date();
  const current = new Date(now.getFullYear(), now.getMonth(), 1);
  const m = /^(\d{4})-(\d{2})$/.exec(sel ?? '');
  let month = m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : current;
  if (month > current) month = current;
  const prev = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const goals = settings.goals ?? {};
  const t = totals(activities, { sport: 'running' });
  const runsIn = activities.filter((a) => a.sport === 'running' && keyOf(new Date(a.startTs)) === keyOf(month));

  const mg = periodGoal({ doneKm: t.byMonth[keyOf(month)] ?? 0, targetKm: goals.monthKm, start: month, end: next, now });
  const y = month.getFullYear();
  const yg = periodGoal({ doneKm: t.byYear[y] ?? 0, targetKm: goals.yearKm, start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1), now });

  // 12 derniers mois jusqu'au mois affiché, avec atteint / non atteint.
  const history = [];
  const firstRun = Math.min(...activities.filter((a) => a.sport === 'running').map((a) => a.startTs));
  const firstMonth = Number.isFinite(firstRun) ? new Date(new Date(firstRun).getFullYear(), new Date(firstRun).getMonth(), 1) : current;
  for (let i = 0; i < 12; i++) {
    const d = new Date(month.getFullYear(), month.getMonth() - i, 1);
    if (d < firstMonth) break; // avant la première séance enregistrée : pas de verdict
    const g = periodGoal({ doneKm: t.byMonth[keyOf(d)] ?? 0, targetKm: goals.monthKm, start: d, end: new Date(d.getFullYear(), d.getMonth() + 1, 1), now });
    history.push({ d, g });
  }
  const hist = history.map(({ d, g }) => `<tr class="list-item" data-month="${keyOf(d)}"${keyOf(d) === keyOf(month) ? ' style="font-weight:600"' : ''}>
      <td>${cap(monthName(d))}</td><td>${fmtNum(g.doneKm)} km</td>
      <td>${g.status === 'reached' ? '<span class="badge ok">✓</span>' : g.status === 'missed' ? '<span class="badge ko">✗</span>' : g.status === 'ongoing' ? '<span class="badge run">…</span>' : ''}</td></tr>`).join('');

  const last = weights.at(-1);
  const first = weights[0];
  const target = goals.targetWeightKg;
  let weightCard = '<div class="card muted">Aucune pesée pour l\'instant.</div>';
  if (last) {
    const pct = target && first && first.weightKg !== target
      ? Math.max(0, Math.min(100, Math.round(((first.weightKg - last.weightKg) / (first.weightKg - target)) * 100))) : null;
    weightCard = `<div class="card"><div class="row"><b>Poids</b><span>${fmtNum(last.weightKg, 1)} kg${target ? ` → ${fmtNum(target, 1)} kg` : ''}</span></div>
      ${pct != null ? `<div class="bar"><div style="width:${pct}%"></div></div><div class="muted">${pct} % du chemin depuis ${fmtNum(first.weightKg, 1)} kg · reste ${fmtNum(Math.abs(last.weightKg - target), 1)} kg</div>` : '<div class="muted">Pas de poids cible : à définir dans Réglages.</div>'}</div>`;
  }

  view.innerHTML = `
    <div class="monthnav">
      <a class="navbtn" href="#objectifs/${keyOf(prev)}" aria-label="Mois précédent">‹</a>
      <b>${cap(monthName(month))}</b>
      ${month < current ? `<a class="navbtn" href="#objectifs/${keyOf(next)}" aria-label="Mois suivant">›</a>` : '<span class="navbtn" aria-hidden="true"></span>'}
    </div>
    ${goalCard('Course du mois', mg, { subtitle: `<div class="muted">${runsIn.length} sortie${runsIn.length > 1 ? 's' : ''}</div>` })}
    ${goalCard(`Course en ${y}`, yg)}
    ${weightCard}
    <h2>12 derniers mois</h2>
    <div class="card"><table>${hist}</table>
      ${goals.monthKm ? `<p class="muted" style="margin:8px 0 0">Comparé à l'objectif actuel de ${fmtNum(goals.monthKm, 0)} km par mois.</p>` : ''}</div>`;
  for (const el of view.querySelectorAll('[data-month]')) el.addEventListener('click', () => { location.hash = `objectifs/${el.dataset.month}`; });
}
