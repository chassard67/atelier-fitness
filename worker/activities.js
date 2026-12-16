import { json, badRequest, notFound, isNum, optNum } from './http.js';

const DUP_WINDOW_MS = 60_000;
const SPORTS = ['running', 'cycling', 'walking', 'other'];

function validSummary(s) {
  return s && SPORTS.includes(s.sport) && isNum(s.startTs) && isNum(s.durationS) && s.durationS >= 0
    && isNum(s.distanceM) && s.distanceM >= 0
    && ['ascentM', 'avgHr', 'maxHr', 'best5kS', 'best10kS', 'best21kS', 'strideM'].every((k) => optNum(s[k]))
    && (s.steps == null || (Number.isInteger(s.steps) && s.steps >= 0))
    && (s.strideM == null || s.strideM > 0)
    && ['indoor', 'hasGps'].every((k) => s[k] == null || typeof s[k] === 'boolean')
    && (s.inclinePct == null || (isNum(s.inclinePct) && s.inclinePct > 0 && s.inclinePct <= 40));
}

const bool = (v) => (v == null ? null : Boolean(v));

// Type de course : extérieur (toujours avec GPS, ou déclaré), tapis (par défaut sans GPS), ou pente sur tapis.
const RUN_TYPES = ['outdoor', 'treadmill', 'incline'];
function runType(r) {
  if (r.sport !== 'running') return null;
  if (r.has_gps === 1) return 'outdoor';
  if (r.incline_pct != null) return 'incline';
  if (r.indoor === 1) return 'treadmill';
  if (r.indoor === 0) return 'outdoor';
  return 'treadmill'; // pas de GPS ni de type déclaré : en salle
}

const toApi = (r) => ({
  id: r.id, sport: r.sport, startTs: r.start_ts, durationS: r.duration_s, distanceM: r.distance_m,
  ascentM: r.ascent_m, avgHr: r.avg_hr, maxHr: r.max_hr,
  best5kS: r.best5k_s, best10kS: r.best10k_s, best21kS: r.best21k_s,
  steps: r.steps, strideM: r.stride_m, indoor: r.has_gps === 1 ? false : bool(r.indoor), hasGps: bool(r.has_gps), edited: Boolean(r.edited),
  runType: runType(r), inclinePct: r.incline_pct ?? null,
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
  // « share » : séance partagée depuis le téléphone ; « history » : import d'historique (déjà sur Strava).
  const source = form.get('source') ?? 'share';
  if (!['share', 'history'].includes(source)) return badRequest('source invalide');
  if (!Array.isArray(splits) || !track || typeof track !== 'object') return badRequest('tours ou tracé invalides');

  const hasGps = Array.isArray(track.points) && track.points.length > 0;
  const incline = !hasGps && s.sport === 'running' && s.inclinePct != null ? s.inclinePct : null;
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
     splits_json, raw_key, track_key, source, strava_status, strava_id, created_at, has_gps, steps, stride_m, indoor, incline_pct)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM activities WHERE sport = ? AND start_ts BETWEEN ? AND ?)`)
    .bind(id, s.sport, s.startTs, s.durationS, s.distanceM, incline != null ? Math.round(s.distanceM * incline / 100) : s.ascentM ?? null, s.avgHr ?? null, s.maxHr ?? null,
      s.best5kS ?? null, s.best10kS ?? null, s.best21kS ?? null, JSON.stringify(splits), rawKey, trackKey,
      source, source === 'history' ? 'manual' : null, Date.now(),
      Array.isArray(track.points) ? (hasGps ? 1 : 0) : null, s.steps ?? null, s.strideM ?? null,
      hasGps ? 0 : s.indoor == null ? null : (s.indoor ? 1 : 0), incline,
      s.sport, from, to)
    .run();

  if (!res.meta.changes) {
    const dup = await env.DB.prepare('SELECT id FROM activities WHERE sport = ? AND start_ts BETWEEN ? AND ? LIMIT 1')
      .bind(s.sport, from, to).first();
    return json({ status: 'duplicate', id: dup?.id ?? null });
  }

  // Fichiers écrits seulement une fois la séance créée : pas d'orphelins dans R2.
  if (hasRaw) await env.FILES.put(rawKey, await raw.arrayBuffer());
  await env.FILES.put(trackKey, JSON.stringify({ points: track.points ?? [], hrSamples: track.hrSamples ?? [], altSamples: track.altSamples ?? [] }));
  return json({ id }, 201);
}

export async function listActivities(env) {
  const { results } = await env.DB.prepare('SELECT * FROM activities ORDER BY start_ts DESC').all();
  // Séances antérieures à la colonne has_gps : on regarde une fois leur tracé (par lots de 20).
  const unknown = results.filter((r) => r.has_gps == null && r.track_key).slice(0, 20);
  for (const r of unknown) {
    const obj = await env.FILES.get(r.track_key);
    const t = obj ? await obj.json().catch(() => null) : null;
    r.has_gps = t?.points?.length ? 1 : 0;
    await env.DB.prepare('UPDATE activities SET has_gps = ? WHERE id = ?').bind(r.has_gps, r.id).run();
  }
  return json(results.map(toApi));
}

// Correction manuelle : sport (séance mal reconnue par la montre), distance, durée (donc l'allure)
// et type de course (extérieur / tapis / pente en %).
export async function patchActivity(request, env, id) {
  let p;
  try { p = await request.json(); } catch { return badRequest('JSON attendu'); }
  const allowed = ['sport', 'distanceM', 'durationS', 'runType', 'inclinePct'];
  if (!p || typeof p !== 'object' || !Object.keys(p).length || Object.keys(p).some((k) => !allowed.includes(k))) {
    return badRequest('seuls le sport, la distance, la durée et le type de course se corrigent');
  }
  if ('sport' in p && !SPORTS.includes(p.sport)) return badRequest('sport invalide');
  if ('distanceM' in p && !(isNum(p.distanceM) && p.distanceM > 0 && p.distanceM < 1e6)) return badRequest('distance invalide');
  if ('durationS' in p && !(isNum(p.durationS) && p.durationS > 0 && p.durationS < 864e3)) return badRequest('durée invalide');
  if ('runType' in p && !RUN_TYPES.includes(p.runType)) return badRequest('type de course invalide');
  if (p.runType === 'incline' && !(isNum(p.inclinePct) && p.inclinePct > 0 && p.inclinePct <= 40)) return badRequest('pente invalide (en %, entre 0 et 40)');
  const row = await env.DB.prepare('SELECT * FROM activities WHERE id = ?').bind(id).first();
  if (!row) return notFound();
  const sport = p.sport ?? row.sport;
  if (p.runType && sport !== 'running') return badRequest('le type de course ne concerne que la course');
  if (row.has_gps === 1 && p.runType && p.runType !== 'outdoor') return badRequest('séance avec GPS : course en extérieur');

  const dist = p.distanceM ?? row.distance_m;
  let indoor = row.indoor; let incline = row.incline_pct; let ascent = row.ascent_m;
  // Plus une course : la pente de tapis et le D+ qui en découlait ne veulent plus rien dire.
  if (sport !== 'running' && incline != null) { incline = null; ascent = null; }
  if (p.runType === 'outdoor') { indoor = 0; incline = null; }
  if (p.runType === 'treadmill') { indoor = 1; incline = null; if (row.incline_pct != null) ascent = null; }
  if (p.runType === 'incline') { indoor = 1; incline = p.inclinePct; }
  if (incline != null) ascent = Math.round(dist * incline / 100); // D+ = distance × pente
  await env.DB.prepare('UPDATE activities SET sport = ?, distance_m = ?, duration_s = ?, indoor = ?, incline_pct = ?, ascent_m = ?, edited = 1 WHERE id = ?')
    .bind(sport, dist, p.durationS ?? row.duration_s, indoor, incline, ascent, id).run();
  return json(toApi(await env.DB.prepare('SELECT * FROM activities WHERE id = ?').bind(id).first()));
}

export async function getActivity(env, id) {
  const row = await env.DB.prepare('SELECT * FROM activities WHERE id = ?').bind(id).first();
  if (!row) return notFound();
  const obj = row.track_key ? await env.FILES.get(row.track_key) : null;
  const track = obj ? await obj.json() : { points: [], hrSamples: [] };
  return json({ ...toApi(row), splits: JSON.parse(row.splits_json ?? '[]'), track });
}
