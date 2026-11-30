// Écran Import : fichiers reçus par le partage Android ou choisis à la main.
import { addPending, listPending, removePending, flushPending } from '../api.js';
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
      <label class="btn" style="margin:0;color:#fff">Choisir des fichiers<input id="pick" type="file" accept=".fit,.gpx" multiple hidden></label>
    </div>
    <div id="report"></div>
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

  for (const b of view.querySelectorAll('[data-drop]')) {
    b.addEventListener('click', async () => { await removePending(b.dataset.drop); await render(view); });
  }
}
