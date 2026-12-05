// Écran Réglages : profil (pour la composition corporelle), FC max, objectifs.
import { getSettings, putSettings, getStrava, disconnectStrava, getActivities } from '../api.js';
import { fcMaxOf } from '../profile.js';
import { esc, errorBox } from './dom.js';
import { getThemePref, setThemePref } from '../theme.js';

const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

const THEMES = [['auto', 'Auto'], ['light', 'Jour'], ['dark', 'Nuit']];

// Apparence : réglage de l'appareil (pas du compte), appliqué tout de suite.
function themeCard() {
  const cur = getThemePref();
  return `<div class="card">
    <h2 style="margin-top:0">Apparence</h2>
    <div class="seg" role="group" aria-label="Thème">${THEMES.map(([v, l]) => `<button type="button" data-theme-choice="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>
    <p class="muted" style="margin:8px 2px 0">Auto suit le mode jour/nuit du téléphone.</p>
    <label>Animation au lancement</label>
    <div class="seg" style="grid-template-columns:repeat(2,1fr)" role="group" aria-label="Animation au lancement">
      <button type="button" data-splash="on" aria-pressed="${splashOn()}">Oui</button><button type="button" data-splash="off" aria-pressed="${!splashOn()}">Non</button></div>
  </div>`;
}

const splashOn = () => { try { return localStorage.getItem('splash') !== 'off'; } catch { return true; } };

function bindTheme(view) {
  for (const b of view.querySelectorAll('[data-splash]')) {
    b.addEventListener('click', () => {
      try { localStorage.setItem('splash', b.dataset.splash); } catch { /* stockage indisponible */ }
      for (const o of view.querySelectorAll('[data-splash]')) o.setAttribute('aria-pressed', String(o === b));
    });
  }
  for (const b of view.querySelectorAll('[data-theme-choice]')) {
    b.addEventListener('click', () => {
      setThemePref(b.dataset.themeChoice);
      for (const o of view.querySelectorAll('[data-theme-choice]')) o.setAttribute('aria-pressed', String(o === b));
    });
  }
}

const STRAVA_BACK = {
  ok: '<div class="msg good">Strava est connecté.</div>',
  refus: '<div class="msg warn">Connexion Strava annulée.</div>',
  droits: '<div class="msg bad">Il faut cocher l\'autorisation d\'envoyer des activités. Recommence la connexion.</div>',
  erreur: '<div class="msg bad">La connexion Strava a échoué. Réessaie.</div>',
};

// Carte Strava : connexion, envoi automatique, déconnexion.
async function stravaCard(box, s) {
  let st;
  try { st = await getStrava(); } catch (e) { box.innerHTML = errorBox(e); return; }
  const back = new URLSearchParams(location.hash.split('?')[1] ?? '').get('strava');
  const msg = STRAVA_BACK[back] ?? '';
  if (!st.configured) {
    box.innerHTML = `<div class="card"><h2 style="margin-top:0">Strava</h2>${msg}<p class="soft" style="margin-top:0">Pour envoyer une séance : ouvre-la et touche <b>Envoyer sur Strava</b>. Le fichier est téléchargé et la page d'import Strava s'ouvre.</p>
      <p class="muted">L'envoi entièrement automatique demande l'API Strava, réservée aux abonnés Strava. Il s'activera ici si un abonnement et une application API sont mis en place.</p></div>`;
    return;
  }
  if (!st.connected) {
    box.innerHTML = `<div class="card"><h2 style="margin-top:0">Strava</h2>${msg}
      <p class="soft">Connecte ton compte pour envoyer tes séances et ton poids sur Strava.</p>
      <a class="btn" href="/api/strava/connect">Connecter Strava</a></div>`;
    return;
  }
  const auto = st.auto;
  box.innerHTML = `<div class="card"><h2 style="margin-top:0">Strava</h2>${msg}
    <p class="soft" style="margin-top:0">Connecté${st.athlete?.name ? ` : <b>${esc(st.athlete.name)}</b>` : ''}</p>
    <label>Envoyer automatiquement les nouvelles séances</label>
    <div class="seg" style="grid-template-columns:repeat(2,1fr)" role="group" aria-label="Envoi automatique">
      <button type="button" data-auto="true" aria-pressed="${auto}">Oui</button><button type="button" data-auto="false" aria-pressed="${!auto}">Non</button></div>
    <p class="muted" style="margin:8px 2px 0">Le poids Strava est mis à jour à chaque nouvelle pesée.</p>
    <div class="actions"><button type="button" class="secondary" id="stravaOff">Déconnecter Strava</button></div></div>`;
  for (const b of box.querySelectorAll('[data-auto]')) {
    b.onclick = async () => {
      const on = b.dataset.auto === 'true';
      try { await putSettings({ stravaAuto: on }); } catch (e) { box.insertAdjacentHTML('beforeend', errorBox(e)); return; }
      for (const o of box.querySelectorAll('[data-auto]')) o.setAttribute('aria-pressed', String(o === b));
    };
  }
  box.querySelector('#stravaOff').onclick = async () => {
    try { await disconnectStrava(); } catch (e) { box.insertAdjacentHTML('beforeend', errorBox(e)); return; }
    stravaCard(box, s);
  };
}

export async function render(view) {
  let s;
  let acts = [];
  try { [s, acts] = await Promise.all([getSettings(), getActivities().catch(() => [])]); } catch (e) { view.innerHTML = themeCard() + errorBox(e); bindTheme(view); return; }
  const p = s.profile ?? {};
  const g = s.goals ?? {};
  view.innerHTML = `${themeCard()}
    <div class="card">
      <h2 style="margin-top:0">Profil</h2>
      <label>Taille (cm)</label><input id="h" type="number" inputmode="numeric" min="100" max="230" value="${esc(p.heightCm ?? '')}">
      <label>Date de naissance</label><input id="b" type="date" value="${esc(p.birthDate ?? '')}">
      <label>Sexe</label><select id="sx"><option value="">–</option>
        <option value="M" ${p.sex === 'M' ? 'selected' : ''}>Homme</option><option value="F" ${p.sex === 'F' ? 'selected' : ''}>Femme</option></select>
      <label>FC max (vide = la plus haute entre 220 − âge et ta FC max atteinte en séance, soit ${fcMaxOf({ profile: p }, new Date(), acts)})</label><input id="fc" type="number" inputmode="numeric" min="120" max="230" value="${esc(s.fcMax ?? '')}">
    </div>
    <div class="card">
      <h2 style="margin-top:0">Objectifs (course)</h2>
      <label>Km par mois</label><input id="gm" type="number" inputmode="numeric" min="0" value="${esc(g.monthKm ?? '')}">
      <label>Km par an</label><input id="gy" type="number" inputmode="numeric" min="0" value="${esc(g.yearKm ?? '')}">
      <label>Poids cible (kg)</label><input id="gw" type="number" inputmode="decimal" step="0.1" value="${esc(g.targetWeightKg ?? '')}">
    </div>
    <div class="actions"><button id="save">Enregistrer</button></div>
    <div id="out"></div>
    <div id="strava" style="margin-top:12px"></div>`;
  bindTheme(view);
  stravaCard(view.querySelector('#strava'), s);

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
