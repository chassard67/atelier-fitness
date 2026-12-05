// Import de l'historique depuis l'archive Strava (.zip) : lu en flux (pas besoin de tout charger en mémoire),
// activities.csv pour les noms et types, puis chaque fichier d'activité (.fit/.gpx/.tcx, éventuellement .gz).
import { Unzip, UnzipInflate, gunzipSync } from '../vendor/fflate.js';
import { parseActivityFile } from './activity.js';

const concat = (chunks) => {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
};

// Parcourt le zip et appelle onFile(nom, octets) pour chaque fichier retenu, un à la fois.
async function scanZip(blob, wanted, onFile) {
  const queue = [];
  const uz = new Unzip();
  uz.register(UnzipInflate);
  uz.onfile = (f) => {
    if (!wanted(f.name)) return;
    const chunks = [];
    f.ondata = (err, data, final) => {
      if (err) { queue.push({ name: f.name, error: err }); return; }
      chunks.push(data);
      if (final) queue.push({ name: f.name, bytes: concat(chunks) });
    };
    f.start();
  };
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    uz.push(done ? new Uint8Array(0) : value, done);
    while (queue.length) {
      const stop = await onFile(queue.shift());
      if (stop === 'stop') { await reader.cancel(); return; }
    }
    if (done) return;
  }
}

// CSV (RFC 4180 : champs entre guillemets, virgules et retours à la ligne dans les champs).
export function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ''));
}

// activities.csv → { « activities/123.fit.gz » : { name, type } } (en-têtes anglais ou français).
export function activitiesIndex(csvText) {
  const [head, ...rows] = parseCsv(csvText);
  if (!head) return new Map();
  const col = (re) => head.findIndex((h) => re.test(h.trim()));
  // Strava répète « Nom du fichier »/« Filename » : on prend la première colonne qui ressemble à un chemin.
  const iFile = col(/^(filename|nom du fichier|fichier)$/i);
  const iName = col(/^(activity name|nom de l.activit)/i);
  const iType = col(/^(activity type|type d.activit)/i);
  const map = new Map();
  for (const r of rows) {
    const file = r[iFile];
    if (file) map.set(file.trim(), { name: iName >= 0 ? r[iName] : '', type: iType >= 0 ? r[iType] : '' });
  }
  return map;
}

// Type Strava (anglais ou français) → sport de l'appli.
export function sportFromStravaType(type) {
  const t = String(type ?? '').toLowerCase();
  if (/run|course/.test(t)) return 'running';
  if (/walk|marche|hike|rando/.test(t)) return 'walking';
  if (/ride|vélo|velo|cycl|bike/.test(t)) return 'cycling';
  return t ? 'other' : null;
}

// Indices dans le nom de l'activité : « Pente 15° » → pente 15 %, « tapis » → tapis.
export function hintsFromName(name) {
  const n = String(name ?? '');
  if (/pente|inclin/i.test(n)) {
    const v = Number(/(\d+(?:[.,]\d+)?)\s*(?:%|°|⁰|deg)/i.exec(n)?.[1]?.replace(',', '.'));
    return { runType: 'incline', inclinePct: v > 0 && v <= 40 ? v : 15 };
  }
  if (/tapis|treadmill/i.test(n)) return { runType: 'treadmill' };
  return {};
}

const ACTIVITY_FILE = /^activities\/[^/]+\.(fit|gpx|tcx)(\.gz)?$/i;

/**
 * Importe l'archive. upload(parsed) envoie une séance (renvoie 'created' ou 'duplicate').
 * Seules les séances à partir de `since` (ms) sont envoyées. onProgress(état) est appelé au fil de l'eau.
 */
export async function importStravaArchive(blob, { since = 0, upload, onProgress = () => {} }) {
  const report = { seen: 0, created: 0, duplicates: 0, older: 0, errors: [] };
  let index = new Map();
  await scanZip(blob, (n) => /(^|\/)activities\.csv$/i.test(n), async ({ bytes }) => {
    if (bytes) index = activitiesIndex(new TextDecoder().decode(bytes));
    return 'stop';
  });
  onProgress({ ...report, total: index.size || null });

  await scanZip(blob, (n) => ACTIVITY_FILE.test(n), async ({ name, bytes, error }) => {
    report.seen++;
    try {
      if (error) throw error;
      const gz = /\.gz$/i.test(name);
      const data = gz ? gunzipSync(bytes) : bytes;
      const fileName = gz ? name.replace(/\.gz$/i, '') : name;
      const parsed = await parseActivityFile(fileName, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      if (parsed.summary.startTs < since) { report.older++; return; }
      const meta = index.get(name) ?? {};
      const sport = sportFromStravaType(meta.type) ?? parsed.summary.sport;
      const hint = sport === 'running' && !parsed.summary.hasGps ? hintsFromName(meta.name) : {};
      parsed.summary = { ...parsed.summary, sport };
      if (hint.runType) {
        parsed.summary.indoor = true;
        parsed.summary.inclinePct = hint.runType === 'incline' ? hint.inclinePct : null;
      }
      const r = await upload(parsed);
      if (r === 'created') report.created++; else report.duplicates++;
    } catch (e) {
      report.errors.push({ name, message: e.message ?? String(e) });
    } finally {
      onProgress({ ...report, total: index.size || null, current: name });
    }
  });
  return { ...report, total: index.size || null };
}
