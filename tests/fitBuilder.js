// Fabrique des fichiers FIT synthétiques pour les tests (SDK Garmin officiel).
import { Encoder, Profile } from '@garmin/fitsdk';

const SEMI = 2 ** 31 / 180;

// points : [{ t: secondes depuis start, dist: m, hr, lat?, lon? }]
export function buildFit({ sport = 'running', subSport, start = new Date('2026-11-29T09:00:00Z'), points, ascent = 85, session = {} }) {
  const enc = new Encoder();
  const at = (s) => new Date(start.getTime() + s * 1000);
  const last = points[points.length - 1];
  const hrs = points.map((p) => p.hr);
  enc.onMesg(Profile.MesgNum.FILE_ID, { type: 'activity', manufacturer: 'development', product: 0, timeCreated: start, serialNumber: 1 });
  for (const p of points) {
    const rec = { timestamp: at(p.t), distance: p.dist, heartRate: p.hr };
    if (p.alt != null) rec.enhancedAltitude = p.alt;
    if (p.lat != null) { rec.positionLat = Math.round(p.lat * SEMI); rec.positionLong = Math.round(p.lon * SEMI); }
    enc.onMesg(Profile.MesgNum.RECORD, rec);
  }
  enc.onMesg(Profile.MesgNum.SESSION, {
    timestamp: at(last.t), startTime: start, sport, ...(subSport ? { subSport } : {}), totalElapsedTime: last.t, totalTimerTime: last.t,
    totalDistance: last.dist, totalAscent: ascent,
    avgHeartRate: Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length), maxHeartRate: Math.max(...hrs),
    ...session,
  });
  enc.onMesg(Profile.MesgNum.ACTIVITY, { timestamp: at(last.t), numSessions: 1, totalTimerTime: last.t });
  const u8 = enc.close();
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

// Course de `km` km à allure constante `pace` s/km, un point toutes les 10 s, vers le nord depuis Gambsheim.
export function steadyRun({ km = 3.5, pace = 330, gps = true, hr = 150, alt = false }) {
  const points = [];
  const total = km * pace;
  const times = [];
  for (let t = 0; t < total; t += 10) times.push(t);
  times.push(total);
  for (const t of times) {
    const dist = (t / pace) * 1000;
    const p = { t, dist, hr: hr + (t % 30 === 0 ? 2 : 0) };
    if (gps) { p.lat = 48.69 + dist / 111_195; p.lon = 7.88; }
    if (alt) p.alt = 130 + dist / 100; // monte de 1 m tous les 100 m
    points.push(p);
  }
  return points;
}
