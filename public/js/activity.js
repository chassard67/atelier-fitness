// Décodage des séances partagées par Gadgetbridge (FIT de préférence, GPX en secours).
// Format de tracé : [lat, lon, tSec, hr|null, distM] ; hrSamples : [tSec, hr].
import { Decoder, Stream } from '../vendor/fitsdk/index.js';

export class UnsupportedFileError extends Error {
  constructor(message) { super(message); this.name = 'UnsupportedFileError'; }
}

const SEMI_TO_DEG = 180 / 2 ** 31;
const SPORTS = { running: 'running', cycling: 'cycling', walking: 'walking', hiking: 'walking' };
const mapSport = (s) => SPORTS[String(s ?? '').toLowerCase()] ?? 'other';

export async function parseActivityFile(fileName, data) {
  const ext = String(fileName).toLowerCase().split('.').pop();
  if (ext === 'fit') return parseFit(data);
  if (ext === 'gpx') return parseGpx(new TextDecoder().decode(data));
  throw new UnsupportedFileError(`Fichier « ${fileName} » non reconnu : seuls les fichiers .fit et .gpx sont acceptés.`);
}

// Temps (s) le plus court pour couvrir `distanceM` dans le tracé (fenêtre glissante).
export function bestEffort(track, distanceM) {
  if (track.length < 2 || track[track.length - 1][4] - track[0][4] < distanceM) return null;
  let best = Infinity;
  let j = 0;
  for (let i = 0; i < track.length; i++) {
    while (j < track.length && track[j][4] - track[i][4] < distanceM) j++;
    if (j === track.length) break;
    // interpolation linéaire au point exact où la distance est atteinte
    const [, , t1, , d1] = track[j - 1];
    const [, , t2, , d2] = track[j];
    const target = track[i][4] + distanceM;
    const tAt = d2 === d1 ? t2 : t1 + ((target - d1) / (d2 - d1)) * (t2 - t1);
    best = Math.min(best, tAt - track[i][2]);
  }
  return Number.isFinite(best) ? Math.round(best) : null;
}

function splitsFrom(samples) {
  // samples : [tSec, distM, hr|null]
  const splits = [];
  let startIdx = 0;
  let nextKm = 1000;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i][1] < nextKm) continue;
    const [t1, d1] = samples[i - 1];
    const [t2, d2] = samples[i];
    const tAt = d2 === d1 ? t2 : t1 + ((nextKm - d1) / (d2 - d1)) * (t2 - t1);
    const prevT = splits.length ? splits.reduce((a, s) => a + s.durationS, 0) : samples[0][0];
    const hrs = samples.slice(startIdx, i + 1).map((s) => s[2]).filter((h) => h != null);
    splits.push({
      km: splits.length + 1,
      durationS: Math.round(tAt - prevT),
      avgHr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
    });
    startIdx = i;
    nextKm += 1000;
    i--; // un même échantillon peut franchir plusieurs km
  }
  return splits;
}

function finish({ format, sport, startTs, durationS, distanceM, ascentM, avgHr, maxHr, samples, gpsPoints }) {
  // samples : [tSec, distM, hr|null] ; gpsPoints : [lat, lon, tSec, hr, distM]
  const effortTrack = samples.map(([t, d, h]) => [null, null, t, h, d]);
  return {
    format,
    summary: {
      sport, startTs, durationS, distanceM, ascentM, avgHr, maxHr,
      best5kS: bestEffort(effortTrack, 5000),
      best10kS: bestEffort(effortTrack, 10000),
      best21kS: bestEffort(effortTrack, 21097.5),
    },
    track: gpsPoints,
    hrSamples: samples.filter((s) => s[2] != null).map(([t, , h]) => [t, h]),
    splits: splitsFrom(samples),
  };
}

function parseFit(data) {
  const stream = Stream.fromArrayBuffer(data);
  if (!Decoder.isFIT(stream)) throw new UnsupportedFileError('Ce fichier .fit est illisible (en-tête invalide).');
  const decoder = new Decoder(stream);
  if (!decoder.checkIntegrity()) throw new UnsupportedFileError('Ce fichier .fit est abîmé (contrôle d\'intégrité en échec).');
  const { messages, errors } = decoder.read({ convertDateTimesToDates: true });
  const session = messages.sessionMesgs?.[0];
  if (errors.length || !session) throw new UnsupportedFileError('Ce fichier .fit ne contient pas de séance lisible.');

  const startMs = new Date(session.startTime).getTime();
  const records = (messages.recordMesgs ?? []).filter((r) => r.timestamp);
  const samples = records
    .filter((r) => r.distance != null)
    .map((r) => [(new Date(r.timestamp).getTime() - startMs) / 1000, r.distance, r.heartRate ?? null]);
  const gpsPoints = records
    .filter((r) => r.positionLat != null && r.positionLong != null)
    .map((r) => [r.positionLat * SEMI_TO_DEG, r.positionLong * SEMI_TO_DEG,
      (new Date(r.timestamp).getTime() - startMs) / 1000, r.heartRate ?? null, r.distance ?? null]);

  return finish({
    format: 'fit',
    sport: mapSport(session.sport),
    startTs: startMs,
    durationS: session.totalTimerTime ?? session.totalElapsedTime ?? 0,
    distanceM: session.totalDistance ?? samples.at(-1)?.[1] ?? 0,
    ascentM: session.totalAscent ?? null,
    avgHr: session.avgHeartRate ?? null,
    maxHr: session.maxHeartRate ?? null,
    samples,
    gpsPoints,
  });
}

const R_EARTH = 6371008.8;
function haversine(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(a));
}

function parseGpx(xml) {
  const pts = [...xml.matchAll(/<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g)].map(([, attrs, body]) => ({
    lat: parseFloat(/lat="([^"]+)"/.exec(attrs)?.[1]),
    lon: parseFloat(/lon="([^"]+)"/.exec(attrs)?.[1]),
    time: Date.parse(/<time>([^<]+)<\/time>/.exec(body)?.[1]),
    ele: parseFloat(/<ele>([^<]+)<\/ele>/.exec(body)?.[1]),
    hr: parseInt(/<(?:\w+:)?hr>(\d+)<\/(?:\w+:)?hr>/.exec(body)?.[1], 10),
  })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.time));
  if (pts.length < 2) throw new UnsupportedFileError('Ce fichier .gpx ne contient pas de tracé horodaté.');

  const t0 = pts[0].time;
  let dist = 0;
  let ascent = 0;
  const gpsPoints = pts.map((p, i) => {
    if (i > 0) {
      const q = pts[i - 1];
      dist += haversine(q.lat, q.lon, p.lat, p.lon);
      if (Number.isFinite(p.ele) && Number.isFinite(q.ele) && p.ele > q.ele) ascent += p.ele - q.ele;
    }
    return [p.lat, p.lon, (p.time - t0) / 1000, Number.isFinite(p.hr) ? p.hr : null, dist];
  });
  const hrs = gpsPoints.map((p) => p[3]).filter((h) => h != null);
  const hasEle = pts.some((p) => Number.isFinite(p.ele));

  return finish({
    format: 'gpx',
    sport: mapSport(/<trk>[\s\S]*?<type>([^<]+)<\/type>/.exec(xml)?.[1]),
    startTs: t0,
    durationS: (pts.at(-1).time - t0) / 1000,
    distanceM: Math.round(dist),
    ascentM: hasEle ? Math.round(ascent) : null,
    avgHr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
    maxHr: hrs.length ? Math.max(...hrs) : null,
    samples: gpsPoints.map(([, , t, h, d]) => [t, d, h]),
    gpsPoints,
  });
}
