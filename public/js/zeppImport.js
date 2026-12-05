// Import de l'export de données Zepp (CSV) : pesées (BODY) et résumés de séances (SPORT, sans GPS ni FC).
import { parseCsv } from './stravaArchive.js';
import { guessIncline } from './activity.js';

// « 2026-11-25 11:21:38+0000 » → ms
const zeppTime = (s) => Date.parse(String(s).trim().replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

function rowsOf(text) {
  const [head, ...rows] = parseCsv(String(text).replace(/^﻿/, ''));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i]])));
}

// Pesées : la balance envoyait souvent deux fois la même mesure à quelques secondes d'écart → une seule.
export function parseZeppBody(text) {
  const out = [];
  for (const r of rowsOf(text)) {
    const ts = zeppTime(r.time);
    const weightKg = num(r.weight);
    if (!Number.isFinite(ts) || !weightKg) continue;
    const prev = out.at(-1);
    if (prev && Math.abs(ts - prev.ts) < 5 * 60_000 && prev.weightKg === weightKg) continue;
    out.push({
      ts, weightKg, impedance: null, source: 'history',
      bmi: num(r.bmi), fatPct: num(r.fatRate), waterPct: num(r.bodyWaterRate), boneKg: num(r.boneMass),
      bmrKcal: num(r.metabolism), muscleKg: num(r.muscleRate), visceralFat: num(r.visceralFat),
    });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

// Types de séance Zepp (Huami) : 1 course, 8 tapis, 6 marche, 9 et 10 vélo ; le reste en « autre ».
const ZEPP_TYPES = { 1: ['running', false], 8: ['running', true], 6: ['walking', null], 9: ['cycling', false], 10: ['cycling', true] };

export function parseZeppSport(text) {
  return rowsOf(text).map((r) => {
    const [sport, indoor] = ZEPP_TYPES[r.type] ?? ['other', null];
    const durationS = num(r['sportTime(s)']) ?? 0;
    const distanceM = num(r['distance(m)']) ?? 0;
    const s = { zeppType: Number(r.type), sport, startTs: zeppTime(r.startTime), durationS, distanceM, indoor, inclinePct: null, hasGps: false };
    if (sport === 'running' && indoor) s.inclinePct = guessIncline({ sport, hasGps: false, durationS, distanceM });
    return s;
  }).filter((s) => Number.isFinite(s.startTs));
}

const localDay = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const close = (a, b, rel, abs) => Math.abs(a - b) <= Math.max(abs, rel * Math.max(a, b));

/**
 * Compare les séances Zepp à celles déjà dans l'appli :
 * - doublon : même sport et même heure (± 5 min), ou même jour avec distance (±10 %) et durée (±10 %) proches ;
 * - à trancher : même jour, même sport, mais chiffres différents ;
 * - à importer : rien de comparable ce jour-là.
 */
export function classifySessions(sessions, existing) {
  const byDay = new Map();
  for (const a of existing) {
    const k = `${a.sport}|${localDay(a.startTs)}`;
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(a);
  }
  const res = { toImport: [], duplicates: [], doubts: [] };
  for (const z of sessions) {
    const same = byDay.get(`${z.sport}|${localDay(z.startTs)}`) ?? [];
    const match = same.find((a) => Math.abs(a.startTs - z.startTs) <= 5 * 60_000
      || (close(a.distanceM, z.distanceM, 0.1, 200) && close(a.durationS, z.durationS, 0.1, 180)));
    if (match) res.duplicates.push({ zepp: z, match });
    else if (same.length) res.doubts.push({ zepp: z, candidates: same });
    else res.toImport.push(z);
  }
  return res;
}
