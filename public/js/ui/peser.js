// Écran Peser : lecture en direct de la balance, résultat, enregistrement ; saisie manuelle en secours.
import { startScaleScan, ScanUnavailableError } from '../scale.js';
import { decideWeighing } from '../weighing.js';
import { computeBodyComposition } from '../bodycomp.js';
import { getSettings, getWeights, saveWeight } from '../api.js';
import { ageAt, profileComplete } from '../profile.js';
import { esc, fmtNum, fmtDate, errorBox } from './dom.js';
import { weightBlockHtml, drawWeightBlock } from './poids.js';

let activeScan = null;
const stopScan = () => { activeScan?.stop(); activeScan = null; };
addEventListener('hashchange', stopScan);

function compositionFor(reading, settings) {
  const { heightCm, birthDate, sex } = settings.profile;
  return computeBodyComposition({ weightKg: reading.weightKg, impedance: reading.impedance, heightCm, age: ageAt(birthDate), sex });
}

function resultHtml(reading, comp, last) {
  const delta = last ? reading.weightKg - last.weightKg : null;
  const deltaTxt = delta == null ? '' : `<div class="muted" style="text-align:center">${delta >= 0 ? '+' : ''}${fmtNum(delta, 1)} kg depuis la dernière pesée</div>`;
  const cells = comp.fatPct == null
    ? '<div class="msg warn">Composition indisponible (pieds secs ou chaussettes ?). Seul le poids sera enregistré.</div>'
    : `<div class="grid">
        <div class="stat">IMC<b>${fmtNum(comp.bmi, 1)}</b></div>
        <div class="stat">Masse grasse<b>${fmtNum(comp.fatPct)} %</b></div>
        <div class="stat">Eau<b>${fmtNum(comp.waterPct)} %</b></div>
        <div class="stat">Muscle<b>${fmtNum(comp.muscleKg)} kg</b></div>
        <div class="stat">Os<b>${fmtNum(comp.boneKg)} kg</b></div>
        <div class="stat">Graisse viscérale<b>${fmtNum(comp.visceralFat, 0)}</b></div>
        <div class="stat">Métabolisme<b>${comp.bmrKcal} kcal</b></div>
      </div>`;
  return `<div class="huge">${fmtNum(reading.weightKg, 2)} kg</div>${deltaTxt}${cells}`;
}

async function save(view, reading, comp, source) {
  const status = await saveWeight({ ts: reading.ts, weightKg: reading.weightKg, impedance: reading.impedance ?? null, ...comp, source });
  view.querySelector('#out').innerHTML = status === 'created'
    ? '<div class="msg good">Pesée enregistrée.</div>'
    : '<div class="msg">Cette pesée était déjà enregistrée.</div>';
}

function showResult(view, reading, settings, last, needsConfirm) {
  const comp = compositionFor(reading, settings);
  view.querySelector('#live').innerHTML = resultHtml(reading, comp, last);
  const warn = needsConfirm
    ? `<div class="msg warn">Écart de plus de 5 kg avec la dernière pesée (${fmtNum(last.weightKg, 1)} kg). C'est bien toi ?</div>` : '';
  view.querySelector('#out').innerHTML = `${warn}<div class="actions">
      <button id="save">${needsConfirm ? 'Oui, enregistrer' : 'Enregistrer'}</button>
      <button id="cancel" class="secondary">Annuler</button></div>`;
  view.querySelector('#save').onclick = () => save(view, reading, comp, 'scale').catch((e) => { view.querySelector('#out').innerHTML = errorBox(e); });
  view.querySelector('#cancel').onclick = () => render(view);
}

async function startWeighing(view, settings, last, byName) {
  stopScan();
  const readings = [];
  const live = view.querySelector('#live');
  const out = view.querySelector('#out');
  live.innerHTML = '<div class="huge">…</div><p class="muted" style="text-align:center">Monte sur la balance.</p>';
  out.innerHTML = '';
  let done = false;
  const tick = () => {
    if (done) return;
    const d = decideWeighing(readings, last?.weightKg ?? null, Date.now());
    if (d.state === 'live') live.innerHTML = `<div class="huge">${fmtNum(d.reading.weightKg, 2)} kg</div><p class="muted" style="text-align:center">${d.reading.stabilized ? 'Stable, mesure de la composition…' : 'Ne bouge pas…'}</p>`;
    if (d.state === 'ready' || d.state === 'needsConfirm') {
      done = true;
      stopScan();
      clearInterval(timer);
      showResult(view, d.reading, settings, last, d.state === 'needsConfirm');
    }
  };
  const timer = setInterval(tick, 500);
  try {
    activeScan = await startScaleScan((r) => { readings.push(r); tick(); }, { byName });
  } catch (e) {
    clearInterval(timer);
    live.innerHTML = '';
    out.innerHTML = e instanceof ScanUnavailableError
      ? `<div class="msg warn">${esc(e.message)}</div>`
      : `<div class="msg bad">Scan impossible : ${esc(e.message)}</div>`;
    return;
  }
  setTimeout(() => {
    if (!done && !readings.length) {
      out.innerHTML = '<div class="msg warn">Balance non détectée en 30 s.</div><div class="actions"><button id="byname" class="secondary">Réessayer (recherche par nom)</button></div>';
      view.querySelector('#byname').onclick = () => startWeighing(view, settings, last, true);
    }
  }, 30000);
}

function manualForm(view, settings, last) {
  view.querySelector('#manual').innerHTML = `
    <label>Poids (kg)</label><input id="mw" type="number" inputmode="decimal" step="0.05" min="10" max="300">
    <label>Impédance (facultatif)</label><input id="mi" type="number" inputmode="numeric" min="1" max="3000">
    <div class="actions"><button id="msave">Enregistrer</button></div>`;
  view.querySelector('#msave').onclick = async () => {
    const weightKg = parseFloat(view.querySelector('#mw').value.replace(',', '.'));
    const imp = parseInt(view.querySelector('#mi').value, 10);
    if (!(weightKg >= 10 && weightKg <= 300)) { view.querySelector('#out').innerHTML = '<div class="msg bad">Poids invalide.</div>'; return; }
    const reading = { weightKg, impedance: Number.isFinite(imp) ? imp : null, ts: Date.now() };
    const comp = compositionFor(reading, settings);
    view.querySelector('#live').innerHTML = resultHtml(reading, comp, last);
    try { await save(view, reading, comp, 'manual'); } catch (e) { view.querySelector('#out').innerHTML = errorBox(e); }
  };
}

const recent90 = (weights) => { const from = Date.now() - 90 * 864e5; return weights.filter((w) => w.ts >= from); };

// Dernières mesures : date, poids, écart avec la précédente, masse grasse.
function recentHtml(weights) {
  if (!weights.length) return '';
  const rows = weights.slice(-8).reverse().map((w, i, arr) => {
    const prev = weights[weights.length - 2 - i];
    const d = prev ? Math.round((w.weightKg - prev.weightKg) * 10) / 10 : null;
    return `<tr><td>${fmtDate(w.ts, { weekday: 'short', day: 'numeric', month: 'short' })}</td><td><b>${fmtNum(w.weightKg, 1)} kg</b></td>
      <td class="muted">${d == null ? '' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${fmtNum(Math.abs(d), 1)}`}</td><td>${w.fatPct != null ? `${fmtNum(w.fatPct, 1)} %` : '–'}</td></tr>`;
  }).join('');
  return `<h2>Dernières mesures</h2><div class="card"><table><tr><th>Date</th><th>Poids</th><th>Écart</th><th>Graisse</th></tr>${rows}</table></div>`;
}

export async function render(view) {
  stopScan();
  let settings; let weights;
  try { [settings, weights] = await Promise.all([getSettings(), getWeights()]); } catch (e) { view.innerHTML = errorBox(e); return; }
  if (!profileComplete(settings)) {
    view.innerHTML = '<div class="msg warn">Renseigne d\'abord ta taille, ta date de naissance et ton sexe : ils servent au calcul de la composition.</div><a class="btn" href="#reglages">Ouvrir les réglages</a>';
    return;
  }
  const last = weights.at(-1) ?? null;
  view.innerHTML = `
    <div class="card"><div id="live">${last ? `<p class="muted" style="text-align:center">Dernière pesée : ${fmtNum(last.weightKg, 2)} kg</p>` : ''}</div>
      <div id="out"></div>
      <div class="actions"><button id="start">Peser</button><button id="showManual" class="secondary">Saisie manuelle</button></div>
    </div>
    <div id="manual"></div>
    ${recentHtml(weights)}
    <h2>Évolution (90 derniers jours)</h2>
    ${weightBlockHtml(recent90(weights))}`;
  drawWeightBlock(view, recent90(weights), settings.goals?.targetWeightKg).catch(() => {});
  view.querySelector('#start').onclick = () => startWeighing(view, settings, last, false);
  view.querySelector('#showManual').onclick = () => manualForm(view, settings, last);
}
