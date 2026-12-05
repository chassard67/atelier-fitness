import { json, badRequest, notFound, isNum, optNum } from './http.js';

const DUP_WINDOW_MS = 60_000;
const SPORTS = ['running', 'cycling', 'walking', 'other'];

function validSummary(s) {
  return s && SPORTS.includes(s.sport) && isNum(s.startTs) && isNum(s.durationS) && s.durationS >= 0
    && isNum(s.distanceM) && s.distanceM >= 0
    && ['ascentM', 'avgHr', 'maxHr', 'best5kS', 'best10kS', 'best21kS'].every((k) => optNum(s[k]));
}

const toApi = (r) => ({
  id: r.id, sport: r.sport, startTs: r.start_ts, durationS: r.duration_s, distanceM: r.distance_m,
  ascentM: r.ascent_m, avgHr: r.avg_hr, maxHr: r.max_hr,
  best5kS: r.best5k_s, best10kS: r.best10k_s, best21kS: r.best21k_s,
  source: r.source, hasRaw: Boolean(r.raw_key), stravaStatus: r.strava_status, stravaId: r.strava_id, createdAt: r.created_at,
});

const parseJson = (v) => { try { return JSON.parse(v); } catch { return undefined; } };

export async function createActivity(request, env) {
  let form;
  try { form = await request.formData(); } catch { return badRequest('multipart attendu'); }
  const s = parseJson(form.get('summary'));
  const splits = parseJson(form.get('splits') ?? '[]');
  const track = parseJson(form.get('track') ?? '{"points":[],"hrSamples":[]}');
  const raw = form.get('raw');
  if (!validSummary(s)) return badRequest('résumé de séance invalide');
  if (!Array.isArray(splits) || !track || typeof track !== 'object') return badRequest('tours ou tracé invalides');

  // Insertion conditionnelle en une seule requête : deux envois simultanés ne créent qu'une séance.
  const id = crypto.randomUUID();
  const ext = String(raw?.name ?? '').toLowerCase().endsWith('.gpx') ? 'gpx' : 'fit';
  const hasRaw = raw && typeof raw === 'object' && 'arrayBuffer' in raw;
  const rawKey = hasRaw ? `raw/${id}.${ext}` : null;
  const trackKey = `tracks/${id}.json`;
  const from = s.startTs - DUP_WINDOW_MS;
  const to = s.startTs + DUP_WINDOW_MS;

  const res = await env.DB.prepare(`INSERT INTO activities
    (id, sport, start_ts, duration_s, distance_m, ascent_m, avg_hr, max_hr, best5k_s, best10k_s, best21k_s,
     splits_json, raw_key, track_key, source, strava_status, strava_id, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'share', NULL, NULL, ?
    WHERE NOT EXISTS (SELECT 1 FROM activities WHERE sport = ? AND start_ts BETWEEN ? AND ?)`)
    .bind(id, s.sport, s.startTs, s.durationS, s.distanceM, s.ascentM ?? null, s.avgHr ?? null, s.maxHr ?? null,
      s.best5kS ?? null, s.best10kS ?? null, s.best21kS ?? null, JSON.stringify(splits), rawKey, trackKey, Date.now(),
      s.sport, from, to)
    .run();

  if (!res.meta.changes) {
    const dup = await env.DB.prepare('SELECT id FROM activities WHERE sport = ? AND start_ts BETWEEN ? AND ? LIMIT 1')
      .bind(s.sport, from, to).first();
    return json({ status: 'duplicate', id: dup?.id ?? null });
  }

  // Fichiers écrits seulement une fois la séance créée : pas d'orphelins dans R2.
  if (hasRaw) await env.FILES.put(rawKey, await raw.arrayBuffer());
  await env.FILES.put(trackKey, JSON.stringify({ points: track.points ?? [], hrSamples: track.hrSamples ?? [] }));
  return json({ id }, 201);
}

export async function listActivities(env) {
  const { results } = await env.DB.prepare('SELECT * FROM activities ORDER BY start_ts DESC').all();
  return json(results.map(toApi));
}

export async function getActivity(env, id) {
  const row = await env.DB.prepare('SELECT * FROM activities WHERE id = ?').bind(id).first();
  if (!row) return notFound();
  const obj = row.track_key ? await env.FILES.get(row.track_key) : null;
  const track = obj ? await obj.json() : { points: [], hrSamples: [] };
  return json({ ...toApi(row), splits: JSON.parse(row.splits_json ?? '[]'), track });
}
