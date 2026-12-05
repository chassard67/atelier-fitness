// Client de l'API du Worker + traitement de la file d'attente hors ligne.
import { addPending, listPending, removePending, markAttempt } from './pending.js';
import { parseActivityFile, UnsupportedFileError } from './activity.js';

export { addPending, listPending, removePending };

export class ApiError extends Error {
  constructor(status, message) { super(message); this.name = 'ApiError'; this.status = status; }
}

async function request(method, path, body) {
  const init = { method, credentials: 'same-origin' };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.body = JSON.stringify(body); init.headers = { 'content-type': 'application/json' }; }
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.message ?? data.error ?? res.statusText);
  return { status: res.status, data };
}

export async function uploadActivity(parsed, rawFile) {
  const fd = new FormData();
  fd.set('summary', JSON.stringify(parsed.summary));
  fd.set('splits', JSON.stringify(parsed.splits));
  fd.set('track', JSON.stringify({ points: parsed.track, hrSamples: parsed.hrSamples, altSamples: parsed.altSamples ?? [] }));
  fd.set('raw', rawFile);
  const { status, data } = await request('POST', '/api/activities', fd);
  return status === 201 ? { status: 'created', id: data.id } : { status: 'duplicate', id: data.id };
}

// Séance de l'historique Strava : déjà sur Strava, sans fichier brut (inutile, et économise le stockage).
export async function uploadHistoryActivity(parsed) {
  const fd = new FormData();
  fd.set('summary', JSON.stringify(parsed.summary));
  fd.set('splits', JSON.stringify(parsed.splits));
  fd.set('track', JSON.stringify({ points: parsed.track, hrSamples: parsed.hrSamples, altSamples: parsed.altSamples ?? [] }));
  fd.set('source', 'history');
  const { status } = await request('POST', '/api/activities', fd);
  return status === 201 ? 'created' : 'duplicate';
}

// Résumé de séance Zepp (pas de tracé) : déjà sur Strava ou trop ancien pour y être envoyé.
export async function uploadZeppSession(z) {
  const fd = new FormData();
  fd.set('summary', JSON.stringify({ sport: z.sport, startTs: z.startTs, durationS: z.durationS, distanceM: z.distanceM,
    indoor: z.indoor ?? null, hasGps: false, ...(z.inclinePct ? { inclinePct: z.inclinePct } : {}) }));
  fd.set('splits', '[]');
  fd.set('track', JSON.stringify({ points: [], hrSamples: [] }));
  fd.set('source', 'history');
  const { status } = await request('POST', '/api/activities', fd);
  return status === 201 ? 'created' : 'duplicate';
}

export async function saveWeight(w) {
  const { status } = await request('POST', '/api/weights', w);
  return status === 201 ? 'created' : 'duplicate';
}

export const getActivities = async () => (await request('GET', '/api/activities')).data;
export const getActivity = async (id) => (await request('GET', `/api/activities/${encodeURIComponent(id)}`)).data;
export const patchActivity = async (id, patch) => (await request('PATCH', `/api/activities/${encodeURIComponent(id)}`, patch)).data;
export const getWeights = async () => (await request('GET', '/api/weights')).data;
export const getSettings = async () => (await request('GET', '/api/settings')).data;
export const putSettings = async (patch) => (await request('PUT', '/api/settings', patch)).data;
export const getStrava = async () => (await request('GET', '/api/strava')).data;
export const disconnectStrava = async () => (await request('POST', '/api/strava/disconnect')).data;
export const markStravaManual = async (id) => (await request('POST', `/api/activities/${encodeURIComponent(id)}/strava/manual`)).data;
export const sendToStrava = async (id) => (await request('POST', `/api/activities/${encodeURIComponent(id)}/strava`)).data;

// Rejet définitif : fichier illisible, ou refus du serveur hors session expirée.
const isRejection = (e) => e instanceof UnsupportedFileError
  || (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 403);

// onlyRetries : ne renvoie que les fichiers dont un envoi a déjà échoué (reprise automatique) ;
// les nouveaux attendent que Nicolas valide l'aperçu.
let running = null;

// Un seul traitement à la fois (reprise automatique et bouton Importer peuvent se croiser).
export function flushPending(parse = parseActivityFile, upload = uploadActivity, options = {}) {
  if (!running) running = runFlush(parse, upload, options).finally(() => { running = null; });
  return running;
}

async function runFlush(parse, upload, { onlyRetries = false }) {
  const report = { sent: 0, duplicates: 0, failed: 0, rejected: 0, messages: [] };
  for (const p of await listPending()) {
    if (onlyRetries && !p.attempts) continue;
    try {
      const parsed = await parse(p.name, p.bytes);
      const res = await upload(parsed, new File([p.bytes], p.name));
      if (res.status === 'duplicate') { report.duplicates++; report.messages.push(`${p.name} : déjà importée.`); }
      else { report.sent++; report.messages.push(`${p.name} : importée.`); }
      await removePending(p.id);
    } catch (e) {
      if (isRejection(e)) {
        report.rejected++;
        report.messages.push(`${p.name} : ${e.message}`);
        await removePending(p.id);
      } else {
        report.failed++;
        await markAttempt(p.id);
        report.messages.push(`${p.name} : envoi impossible pour l'instant (${e.message}), nouvel essai plus tard.`);
      }
    }
  }
  return report;
}
