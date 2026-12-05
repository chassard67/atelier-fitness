// Écran Import : fichiers reçus par le partage Android ou choisis à la main.
import { addPending, listPending, removePending, flushPending, uploadHistoryActivity } from '../api.js';
import { importStravaArchive } from '../stravaArchive.js';
import { parseActivityFile } from '../activity.js';
import { formatDuration } from '../stats.js';
import { esc, fmtDate, fmtKm, SPORT_LABELS, readLog, appendLog } from './dom.js';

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
      <label for="since">À partir du</label><input id="since" type="date" value="${new Date().getFullYear()}-01-01">
      <div class="actions"><label class="btn" style="margin:0">Choisir le zip Strava<input id="zip" type="file" accept=".zip" hidden></label></div>
      <div id="histOut"></div>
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

  for (const b of view.querySelectorAll('[data-drop]')) {
    b.addEventListener('click', async () => { await removePending(b.dataset.drop); await render(view); });
  }
}
