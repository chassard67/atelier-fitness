// Écran Import : fichiers reçus par le partage Android ou choisis à la main.
import { addPending, listPending, removePending, flushPending, uploadHistoryActivity, uploadZeppSession, saveWeight, getActivities, getWeights } from '../api.js';
import { parseZeppBody, parseZeppSport, classifySessions } from '../zeppImport.js';
import { importStravaArchive } from '../stravaArchive.js';
import { parseActivityFile } from '../activity.js';
import { formatDuration } from '../stats.js';
import { esc, fmtDate, fmtKm, fmtNum, SPORT_LABELS, readLog, appendLog } from './dom.js';

async function preview(p) {
  try {
    const a = await parseActivityFile(p.name, p.bytes);
    const s = a.summary;
    const failed = p.attempts ? ' · <span class="muted">envoi en attente de réseau</span>' : '';
    return `<b>${SPORT_LABELS[s.sport]} ${fmtKm(s.distanceM)}</b> le ${fmtDate(s.startTs)} — ${formatDuration(s.durationS)}${failed}`;
  } catch (e) {
    return `<b>${esc(p.name)}</b> — <span style="color:var(--bad)">${esc(e.message)}</span>`;
  }
}

export async function render(view) {
  const pending = await listPending();
  const items = await Promise.all(pending.map(async (p) => `
    <div class="card row"><div>${await preview(p)}</div>
      <button class="secondary" data-drop="${esc(p.id)}" aria-label="Retirer">✕</button></div>`));

  view.innerHTML = `
    <h2>Fichiers reçus</h2>
    ${items.length ? items.join('') : '<p class="muted">Rien en attente. Dans Gadgetbridge, ouvre une séance → Partager → « fichier FIT » → Atelier Fitness.</p>'}
    <div class="actions">
      ${items.length ? '<button id="go">Importer</button>' : ''}
      <label class="btn" style="margin:0">Choisir des fichiers<input id="pick" type="file" accept=".fit,.gpx,.tcx" multiple hidden></label>
    </div>
    <div id="report"></div>
    <h2>Historique Strava</h2>
    <div class="card">
      <p class="soft" style="margin-top:0">Choisis ton archive Strava (ou le petit zip fait par le script d'extraction). Les séances déjà dans l'appli sont ignorées ; les autres sont marquées « déjà sur Strava ».</p>
      <label for="since">À partir du (vide = tout l'historique)</label><input id="since" type="date" value="">
      <div class="actions"><label class="btn" style="margin:0">Choisir le zip Strava<input id="zip" type="file" accept=".zip" hidden></label></div>
      <div id="histOut"></div>
    </div>
    <h2>Historique Zepp</h2>
    <div class="card">
      <p class="soft" style="margin-top:0">Choisis les fichiers <b>BODY_….csv</b> (pesées) et <b>SPORT_….csv</b> (séances) de ton export Zepp. Importe d'abord l'archive Strava : ses séances sont plus complètes (GPS, FC) et Zepp ne fera que compléter.</p>
      <div class="actions"><label class="btn" style="margin:0">Choisir les CSV Zepp<input id="zepp" type="file" accept=".csv" multiple hidden></label></div>
      <div id="zeppOut"></div>
    </div>
    <h2>Derniers imports</h2>
    <div class="card muted">${readLog().map(esc).join('<br>') || 'Aucun import pour l\'instant.'}</div>`;

  view.querySelector('#go')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    const r = await flushPending();
    appendLog(r.messages);
    await render(view);
    const cls = r.failed || r.rejected ? 'warn' : 'good';
    view.querySelector('#report').innerHTML = `<div class="msg ${cls}">${r.messages.map(esc).join('<br>')}</div>`;
  });

  view.querySelector('#pick').addEventListener('change', async (ev) => {
    for (const f of ev.target.files) await addPending(f);
    await render(view);
  });

  view.querySelector('#zip').addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = ''; // permet de rechoisir le même fichier
    if (!file) return;
    const out = view.querySelector('#histOut');
    const since = Date.parse(`${view.querySelector('#since').value || '1970-01-01'}T00:00:00`);
    const show = (r, done) => {
      const total = r.total ? ` sur ${r.total}` : '';
      out.innerHTML = `<div class="msg ${done ? (r.errors.length ? 'warn' : 'good') : ''}">
        ${done ? 'Import terminé.' : 'Import en cours… garde cette page ouverte.'}<br>
        Fichiers lus : ${r.seen}${total} · ajoutées : <b>${r.created}</b> · déjà présentes : ${r.duplicates} · avant la date : ${r.older}${r.errors.length ? ` · illisibles : ${r.errors.length}` : ''}
        ${done && r.errors.length ? `<details><summary>Voir les fichiers illisibles</summary>${r.errors.slice(0, 50).map((e) => `${esc(e.name)} : ${esc(e.message)}`).join('<br>')}</details>` : ''}</div>`;
    };
    out.innerHTML = '<div class="msg">Lecture de l\'archive…</div>';
    try {
      const r = await importStravaArchive(file, { since, upload: uploadHistoryActivity, onProgress: (st) => show(st, false) });
      show(r, true);
      appendLog([`Historique Strava : ${r.created} séance(s) ajoutée(s), ${r.duplicates} déjà présente(s).`]);
    } catch (e) {
      out.innerHTML = `<div class="msg bad">Import interrompu : ${esc(e.message)}</div>`;
    }
  });

  view.querySelector('#zepp').addEventListener('change', async (ev) => {
    const files = [...ev.target.files];
    ev.target.value = '';
    if (files.length) await zeppAnalyse(view.querySelector('#zeppOut'), files);
  });

  for (const b of view.querySelectorAll('[data-drop]')) {
    b.addEventListener('click', async () => { await removePending(b.dataset.drop); await render(view); });
  }
}

const zLine = (a) => `${SPORT_LABELS[a.sport] ?? a.sport}${a.sport === 'running' && a.indoor ? (a.inclinePct ? ' (pente)' : ' (tapis)') : ''} · ${new Date(a.startTs).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${fmtKm(a.distanceM)} · ${Math.round(a.durationS / 60)} min`;

// Analyse des CSV Zepp : ce qui manque, ce qui est déjà là, et les cas douteux à trancher.
async function zeppAnalyse(out, files) {
  out.innerHTML = '<div class="msg">Analyse des fichiers…</div>';
  let weights = []; let sessions = [];
  for (const f of files) {
    const text = await f.text();
    const head = text.slice(0, 200);
    if (/fatRate|bodyWaterRate/.test(head)) weights = parseZeppBody(text);
    else if (/sportTime/.test(head)) sessions = parseZeppSport(text);
  }
  if (!weights.length && !sessions.length) { out.innerHTML = '<div class="msg bad">Aucun fichier BODY ou SPORT reconnu.</div>'; return; }
  let acts; let have;
  try { [acts, have] = await Promise.all([getActivities(), getWeights()]); } catch (e) { out.innerHTML = `<div class="msg bad">${esc(e.message)}</div>`; return; }
  const newWeights = weights.filter((w) => !have.some((h) => Math.abs(h.ts - w.ts) < 10 * 60_000));
  const c = classifySessions(sessions, acts);
  const noStrava = !acts.some((a) => a.source === 'history');
  out.innerHTML = `
    ${noStrava && sessions.length ? '<div class="msg warn">Aucune séance de l\'archive Strava pour l\'instant : si tu comptes l\'importer, fais-le d\'abord (tracés et FC).</div>' : ''}
    <div class="msg">
      Pesées : <b>${newWeights.length}</b> à ajouter${weights.length - newWeights.length ? ` · ${weights.length - newWeights.length} déjà là` : ''}<br>
      Séances : <b>${c.toImport.length}</b> à ajouter · ${c.duplicates.length} déjà là${c.doubts.length ? ` · <b>${c.doubts.length} à trancher</b> ci-dessous` : ''}
    </div>
    ${c.doubts.length ? `<p class="soft">Le même jour, une séance du même type existe déjà mais avec des chiffres différents. Coche celles de Zepp à importer quand même :</p>
      <table>${c.doubts.map((d, i) => `<tr><td style="text-align:left"><label style="margin:0;display:flex;gap:8px;align-items:flex-start;color:var(--ink)"><input type="checkbox" data-doubt="${i}" style="width:auto;margin-top:3px">
        <span><b>${fmtDate(d.zepp.startTs, { day: 'numeric', month: 'short', year: 'numeric' })}</b><br>Zepp : ${esc(zLine(d.zepp))}<br><span class="muted">Déjà là : ${d.candidates.map((a) => esc(zLine(a))).join('<br>')}</span></span></label></td></tr>`).join('')}</table>` : ''}
    <div class="actions"><button id="zGo">Importer</button></div>
    <div id="zProg"></div>`;
  out.querySelector('#zGo').onclick = async (ev) => {
    ev.target.disabled = true;
    const chosen = [...out.querySelectorAll('[data-doubt]:checked')].map((b) => c.doubts[Number(b.dataset.doubt)].zepp);
    const todo = [...c.toImport, ...chosen];
    const prog = out.querySelector('#zProg');
    const r = { w: 0, s: 0, dupe: 0, err: [] };
    const total = newWeights.length + todo.length;
    let done = 0;
    const tick = () => { prog.innerHTML = `<div class="msg">Import en cours… ${done} / ${total} (garde la page ouverte)</div>`; };
    tick();
    for (const w of newWeights) {
      try { if ((await saveWeight(w)) === 'created') r.w++; } catch (e) { r.err.push(`pesée ${fmtDate(w.ts)} : ${e.message}`); }
      done++; if (done % 10 === 0) tick();
    }
    for (const z of todo) {
      try { if ((await uploadZeppSession(z)) === 'created') r.s++; else r.dupe++; } catch (e) { r.err.push(`séance ${fmtDate(z.startTs)} : ${e.message}`); }
      done++; if (done % 10 === 0) tick();
    }
    const msg = `Historique Zepp : ${r.w} pesée(s) et ${r.s} séance(s) ajoutées${r.dupe ? `, ${r.dupe} déjà présente(s)` : ''}.`;
    appendLog([msg]);
    prog.innerHTML = `<div class="msg ${r.err.length ? 'warn' : 'good'}">${esc(msg)}${r.err.length ? `<details><summary>${r.err.length} erreur(s)</summary>${r.err.slice(0, 50).map(esc).join('<br>')}</details>` : ''}</div>`;
  };
}
