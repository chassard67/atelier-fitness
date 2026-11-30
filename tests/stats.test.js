import { describe, test, expect } from 'vitest';
import { totals, goalProgress, records, paceSeries, weightSeries, calendar, hrZones, formatPace, formatDuration } from '../public/js/stats.js';

const d = (iso) => new Date(iso).getTime();
const A = [
  { id: 'a1', sport: 'running', startTs: d('2025-06-10T08:00:00'), durationS: 1800, distanceM: 6000, best5kS: 1480, best10kS: null, best21kS: null },
  { id: 'a2', sport: 'running', startTs: d('2026-11-02T08:00:00'), durationS: 3300, distanceM: 10000, best5kS: 1550, best10kS: 3300, best21kS: null },
  { id: 'a3', sport: 'running', startTs: d('2026-11-15T08:00:00'), durationS: 600, distanceM: 2000, best5kS: null, best10kS: null, best21kS: null },
  { id: 'a4', sport: 'cycling', startTs: d('2026-11-20T08:00:00'), durationS: 3600, distanceM: 30000, best5kS: 420, best10kS: 900, best21kS: 1900 },
  { id: 'a5', sport: 'running', startTs: d('2026-11-29T08:00:00'), durationS: 7600, distanceM: 21500, best5kS: 1600, best10kS: 3250, best21kS: 7500 },
  { id: 'a6', sport: 'walking', startTs: d('2026-10-05T08:00:00'), durationS: 3000, distanceM: 4000, best5kS: null, best10kS: null, best21kS: null },
];

describe('totals', () => {
  test('course : total, par année, par mois', () => {
    const t = totals(A, { sport: 'running' });
    expect(t.allKm).toBeCloseTo(39.5, 5);
    expect(t.byYear).toEqual({ 2025: 6, 2026: 33.5 });
    expect(t.byMonth['2026-11']).toBeCloseTo(33.5, 5);
  });
  test('sans filtre : tous sports', () => {
    expect(totals(A).allKm).toBeCloseTo(73.5, 5);
  });
});

test('goalProgress : objectif mois et année en course', () => {
  const g = goalProgress(A, { monthKm: 100, yearKm: 1000 }, new Date('2026-11-30T12:00:00'));
  expect(g.month).toEqual({ doneKm: 33.5, targetKm: 100, pct: 34 });
  expect(g.year.doneKm).toBe(33.5);
  expect(g.year.pct).toBe(3);
});

test('goalProgress sans objectif → pct null', () => {
  expect(goalProgress(A, {}, new Date('2026-11-30')).month.pct).toBeNull();
});

test('records : course uniquement, plus petit temps, plus longue sortie', () => {
  const r = records(A);
  expect(r.best5k).toEqual({ activityId: 'a1', value: 1480, date: A[0].startTs });
  expect(r.best10k.activityId).toBe('a5');
  expect(r.best21k.activityId).toBe('a5');
  expect(r.longest).toEqual({ activityId: 'a5', value: 21500, date: A[4].startTs });
});

test('paceSeries exclut les courses < 3 km et les autres sports, ordre chronologique', () => {
  const s = paceSeries(A);
  expect(s.map((p) => p.date)).toEqual([A[0].startTs, A[1].startTs, A[4].startTs]);
  expect(s[0].paceSecPerKm).toBe(300);
});

test('weightSeries : moyenne glissante sur 7 jours', () => {
  const day = 86_400_000;
  const W = [{ ts: 0, weightKg: 80, fatPct: 22 }, { ts: 3 * day, weightKg: 79, fatPct: null }, { ts: 10 * day, weightKg: 78 }];
  const s = weightSeries(W);
  expect(s[1].avgKg).toBeCloseTo(79.5, 5);
  expect(s[2].avgKg).toBe(78); // les deux premières sont hors fenêtre
  expect(s[0].fatPct).toBe(22);
  expect(s[2].fatPct).toBeNull();
});

test('calendar : km par jour de l\'année demandée', () => {
  const c = calendar(A, 2026);
  expect(c.get('2026-11-29')).toBeCloseTo(21.5, 5);
  expect(c.has('2025-06-10')).toBe(false);
});

test('hrZones : secondes par zone 50/60/70/80/90 % de FC max', () => {
  // FC max 200 : 110 → Z1, 130 → Z2, 150 → Z3, 170 → Z4, 190 → Z5 ; 10 s entre échantillons
  const s = [[0, 110], [10, 130], [20, 150], [30, 170], [40, 190], [50, 190]];
  expect(hrZones(s, 200)).toEqual([10, 10, 10, 10, 20]);
});

test('hrZones : sous 50 % non compté', () => {
  expect(hrZones([[0, 80], [10, 80]], 200)).toEqual([0, 0, 0, 0, 0]);
});

test('formats', () => {
  expect(formatPace(319)).toBe('5:19/km');
  expect(formatPace(359.6)).toBe('6:00/km');
  expect(formatDuration(3252)).toBe('0:54:12');
  expect(formatDuration(7600)).toBe('2:06:40');
});
