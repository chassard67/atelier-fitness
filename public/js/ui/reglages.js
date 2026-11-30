// Écran Réglages : profil (pour la composition corporelle), FC max, objectifs.
import { getSettings, putSettings } from '../api.js';
import { fcMaxOf } from '../profile.js';
import { esc, errorBox } from './dom.js';

const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

export async function render(view) {
  let s;
  try { s = await getSettings(); } catch (e) { view.innerHTML = errorBox(e); return; }
  const p = s.profile ?? {};
  const g = s.goals ?? {};
  view.innerHTML = `
    <div class="card">
      <h2 style="margin-top:0">Profil</h2>
      <label>Taille (cm)</label><input id="h" type="number" inputmode="numeric" min="100" max="230" value="${esc(p.heightCm ?? '')}">
      <label>Date de naissance</label><input id="b" type="date" value="${esc(p.birthDate ?? '')}">
      <label>Sexe</label><select id="sx"><option value="">–</option>
        <option value="M" ${p.sex === 'M' ? 'selected' : ''}>Homme</option><option value="F" ${p.sex === 'F' ? 'selected' : ''}>Femme</option></select>
      <label>FC max (vide = 220 − âge, soit ${fcMaxOf({ profile: p })})</label><input id="fc" type="number" inputmode="numeric" min="120" max="230" value="${esc(s.fcMax ?? '')}">
    </div>
    <div class="card">
      <h2 style="margin-top:0">Objectifs (course)</h2>
      <label>Km par mois</label><input id="gm" type="number" inputmode="numeric" min="0" value="${esc(g.monthKm ?? '')}">
      <label>Km par an</label><input id="gy" type="number" inputmode="numeric" min="0" value="${esc(g.yearKm ?? '')}">
      <label>Poids cible (kg)</label><input id="gw" type="number" inputmode="decimal" step="0.1" value="${esc(g.targetWeightKg ?? '')}">
    </div>
    <div class="actions"><button id="save">Enregistrer</button></div>
    <div id="out"></div>`;

  view.querySelector('#save').onclick = async () => {
    const v = (id) => view.querySelector(`#${id}`).value;
    const patch = {
      profile: { heightCm: num(v('h')), birthDate: v('b') || null, sex: v('sx') || null },
      fcMax: num(v('fc')),
      goals: { monthKm: num(v('gm')), yearKm: num(v('gy')), targetWeightKg: num(v('gw')) },
    };
    try { await putSettings(patch); view.querySelector('#out').innerHTML = '<div class="msg good">Réglages enregistrés.</div>'; }
    catch (e) { view.querySelector('#out').innerHTML = errorBox(e); }
  };
}
