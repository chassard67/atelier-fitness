// Décodage des séances partagées par Gadgetbridge (FIT de préférence, GPX en secours).
// Format de tracé : [lat, lon, tSec, hr|null, distM] ; hrSamples : [tSec, hr].
import { Decoder, Stream } from '../vendor/fitsdk/index.js';

export class UnsupportedFileError extends Error {
  constructor(message) { super(message); this.name = 'UnsupportedFileError'; }
}

const SEMI_TO_DEG = 180 / 2 ** 31;
const SPORTS = { running: 'running', cycling: 'cycling', walking: 'walking', hiking: 'walking', biking: 'cycling' };
const mapSport = (s) => SPORTS[String(s ?? '').toLowerCase()] ?? 'other';

export async function parseActivityFile(fileName, data) {
  const ext = String(fileName).toLowerCase().split('.').pop();
  if (ext === 'fit') return parseFit(data);
  if (ext === 'gpx') return parseGpx(new TextDecoder().decode(data));
  if (ext === 'tcx') return parseTcx(new TextDecoder().decode(data));
  throw new UnsupportedFileError(`Fichier « ${fileName} » non reconnu : seuls les fichiers .fit, .gpx et .tcx sont acceptés.`);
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

// Pas et longueur de pas. Le FIT compte en principe des foulées (1 foulée = 2 pas), mais certaines montres
// y mettent déjà des pas : on garde la lecture qui donne une longueur de pas plausible.
export function stepsAndStride({ cycles, stepLengthMm, distanceM, sport }) {
  if (!cycles) return { steps: null, strideM: stepLengthMm ? Math.round(stepLengthMm) / 1000 : null };
  const candidates = [cycles * 2, cycles];
  const target = stepLengthMm ? stepLengthMm / 1000 : (sport === 'walking' ? 0.7 : 1.0);
  const steps = distanceM > 0
    ? candidates.reduce((best, c) => (Math.abs(distanceM / c - target) < Math.abs(distanceM / best - target) ? c : best))
    : candidates[0];
  const strideM = stepLengthMm ? stepLengthMm / 1000 : (distanceM > 0 ? distanceM / steps : null);
  return { steps: Math.round(steps), strideM: strideM != null ? Math.round(strideM * 100) / 100 : null };
}

// Pente sur tapis : séance courte (5 à 20 min) sans GPS à allure lente (plus de 9:00/km) → 15 % par défaut.
export function guessIncline({ sport, hasGps, durationS, distanceM }) {
  if (sport !== 'running' || hasGps || !(distanceM > 0)) return null;
  const pace = durationS / (distanceM / 1000);
  return durationS >= 300 && durationS <= 1200 && pace > 540 ? 15 : null;
}

const INDOOR_SUBSPORTS = ['treadmill', 'indoorRunning', 'indoorWalking', 'virtualActivity', 'indoor_running', 'indoor_walking'];

function finish({ format, sport, startTs, durationS, distanceM, ascentM, avgHr, maxHr, samples, gpsPoints,
  altSamples = [], steps = null, strideM = null, subSport = null }) {
  // samples : [tSec, distM, hr|null] ; gpsPoints : [lat, lon, tSec, hr, distM]
  const effortTrack = samples.map(([t, d, h]) => [null, null, t, h, d]);
  return {
    format,
    summary: {
      sport, startTs, durationS, distanceM, ascentM, avgHr, maxHr, steps, strideM,
      hasGps: gpsPoints.length > 0,
      // avec GPS : forcément dehors ; sinon tapis / salle (sous-sport explicite, ou course/marche sans GPS)
      indoor: gpsPoints.length > 0 ? false : INDOOR_SUBSPORTS.includes(subSport) || sport === 'running' || sport === 'walking',
      inclinePct: guessIncline({ sport, hasGps: gpsPoints.length > 0, durationS, distanceM }),
      best5kS: bestEffort(effortTrack, 5000),
      best10kS: bestEffort(effortTrack, 10000),
      best21kS: bestEffort(effortTrack, 21097.5),
    },
    track: gpsPoints,
    hrSamples: samples.filter((s) => s[2] != null).map(([t, , h]) => [t, h]),
    altSamples,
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

  const altSamples = records
    .filter((r) => (r.enhancedAltitude ?? r.altitude) != null)
    .map((r) => [Math.round((new Date(r.timestamp).getTime() - startMs) / 1000), Math.round(r.distance ?? 0),
      Math.round((r.enhancedAltitude ?? r.altitude) * 10) / 10]);
  const sport = mapSport(session.sport);
  const distanceM = session.totalDistance ?? samples.at(-1)?.[1] ?? 0;
  const { steps, strideM } = stepsAndStride({
    cycles: session.totalCycles ?? session.totalStrides ?? null, stepLengthMm: session.avgStepLength ?? null, distanceM, sport,
  });

  return finish({
    format: 'fit',
    sport,
    subSport: session.subSport ?? null,
    altSamples, steps, strideM,
    startTs: startMs,
    durationS: session.totalTimerTime ?? session.totalElapsedTime ?? 0,
    distanceM,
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
    altSamples: hasEle ? pts.map((p, i) => (Number.isFinite(p.ele) ? [Math.round(gpsPoints[i][2]), Math.round(gpsPoints[i][4]), p.ele] : null)).filter(Boolean) : [],
  });
}

// TCX (Garmin Training Center, présent dans les archives Strava) : Trackpoints avec temps, position, altitude, distance, FC.
function parseTcx(xml) {
  const tag = (body, name) => new RegExp(`<(?:\\w+:)?${name}>([^<]+)</(?:\\w+:)?${name}>`).exec(body)?.[1];
  const pts = [...xml.matchAll(/<(?:\w+:)?Trackpoint>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/g)].map(([, b]) => ({
    time: Date.parse(tag(b, 'Time')),
    lat: parseFloat(tag(b, 'LatitudeDegrees')),
    lon: parseFloat(tag(b, 'LongitudeDegrees')),
    ele: parseFloat(tag(b, 'AltitudeMeters')),
    dist: parseFloat(tag(b, 'DistanceMeters')),
    hr: parseInt(/<(?:\w+:)?HeartRateBpm>[\s\S]*?<(?:\w+:)?Value>(\d+)</.exec(b)?.[1], 10),
  })).filter((p) => Number.isFinite(p.time));
  if (pts.length < 2) throw new UnsupportedFileError('Ce fichier .tcx ne contient pas de tracé horodaté.');
  const t0 = pts[0].time;
  const laps = [...xml.matchAll(/<(?:\w+:)?Lap\b[\s\S]*?<\/(?:\w+:)?Lap>/g)].map(([l]) => ({
    time: parseFloat(tag(l.replace(/<(?:\w+:)?Track>[\s\S]*$/, ''), 'TotalTimeSeconds')) || 0,
    dist: parseFloat(tag(l.replace(/<(?:\w+:)?Track>[\s\S]*$/, ''), 'DistanceMeters')) || 0,
  }));
  const lapTime = laps.reduce((t, l) => t + l.time, 0);
  const lapDist = laps.reduce((t, l) => t + l.dist, 0);
  // distance : celle des points, sinon calculée à partir des positions
  let dist = 0;
  const withDist = pts.map((p, i) => {
    if (Number.isFinite(p.dist)) dist = p.dist;
    else if (i > 0 && Number.isFinite(p.lat) && Number.isFinite(pts[i - 1].lat)) dist += haversine(pts[i - 1].lat, pts[i - 1].lon, p.lat, p.lon);
    return { ...p, d: dist };
  });
  let ascent = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].ele > pts[i - 1].ele) ascent += pts[i].ele - pts[i - 1].ele;
  const hasEle = pts.some((p) => Number.isFinite(p.ele));
  const hrs = pts.map((p) => p.hr).filter((h) => Number.isFinite(h));
  const gpsPoints = withDist.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
    .map((p) => [p.lat, p.lon, (p.time - t0) / 1000, Number.isFinite(p.hr) ? p.hr : null, p.d]);
  const sport = mapSport(/<(?:\w+:)?Activity\s+Sport="([^"]+)"/.exec(xml)?.[1]);
  const durationS = lapTime || (pts.at(-1).time - t0) / 1000;
  const distanceM = lapDist || withDist.at(-1).d;
  return finish({
    format: 'tcx', sport, startTs: t0, durationS, distanceM,
    ascentM: hasEle ? Math.round(ascent) : null,
    avgHr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
    maxHr: hrs.length ? Math.max(...hrs) : null,
    samples: withDist.map((p) => [(p.time - t0) / 1000, p.d, Number.isFinite(p.hr) ? p.hr : null]),
    gpsPoints,
    altSamples: hasEle ? withDist.filter((p) => Number.isFinite(p.ele)).map((p) => [Math.round((p.time - t0) / 1000), Math.round(p.d), p.ele]) : [],
  });
}
