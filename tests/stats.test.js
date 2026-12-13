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

import { parsePace, parseDuration, zoneRanges, paceBarsSvg } from '../public/js/stats.js';

describe('saisies de correction', () => {
  test("allure « 5:24 », « 5'24 » ou « 5.5 » → secondes par km", () => {
    expect(parsePace('5:24')).toBe(324);
    expect(parsePace("5'24")).toBe(324);
    expect(parsePace('5:24/km')).toBe(324);
    expect(parsePace('5.5')).toBe(330);
    expect(parsePace('abc')).toBeNull();
    expect(parsePace('5:75')).toBeNull();
  });
  test('durée « 46:31 » ou « 1:02:03 » → secondes', () => {
    expect(parseDuration('46:31')).toBe(2791);
    expect(parseDuration('1:02:03')).toBe(3723);
    expect(parseDuration('0:00')).toBeNull();
    expect(parseDuration('x')).toBeNull();
  });
});

describe('zones de FC', () => {
  test('plages en bpm selon la FC max (50/60/70/80/90 %)', () => {
    expect(zoneRanges(180)).toEqual([[90, 107], [108, 125], [126, 143], [144, 161], [162, 180]]);
  });
});

describe('graphe de rythme', () => {
  test('une barre par km, la plus rapide est la plus haute', () => {
    const svg = paceBarsSvg([{ km: 1, durationS: 340 }, { km: 2, durationS: 310 }, { km: 3, durationS: 330 }], 200, 60);
    const heights = [...svg.matchAll(/<rect[^>]* height="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(heights).toHaveLength(3);
    expect(Math.max(...heights)).toBe(heights[1]);
    expect(svg).toContain('5:10');
  });
  test('sans tours : vide', () => {
    expect(paceBarsSvg([], 200, 60)).toBe('');
  });
});

import { periodGoal } from '../public/js/stats.js';

describe('objectif d\'une période (mois ou année)', () => {
  const now = new Date(2026, 11, 5, 14); // 5 décembre 2026
  test('mois passé atteint / manqué', () => {
    expect(periodGoal({ doneKm: 64, targetKm: 60, start: new Date(2026, 10, 1), end: new Date(2026, 11, 1), now }))
      .toMatchObject({ status: 'reached', pct: 107 });
    expect(periodGoal({ doneKm: 42.5, targetKm: 60, start: new Date(2026, 9, 1), end: new Date(2026, 10, 1), now }))
      .toMatchObject({ status: 'missed', pct: 71, missingKm: 17.5 });
  });
  test('mois en cours : reste à faire et jours restants', () => {
    expect(periodGoal({ doneKm: 10, targetKm: 60, start: new Date(2026, 11, 1), end: new Date(2027, 0, 1), now }))
      .toMatchObject({ status: 'ongoing', missingKm: 50, daysLeft: 27 });
    expect(periodGoal({ doneKm: 61, targetKm: 60, start: new Date(2026, 11, 1), end: new Date(2027, 0, 1), now }).status).toBe('reached');
  });
  test('sans objectif', () => {
    expect(periodGoal({ doneKm: 10, targetKm: null, start: new Date(2026, 11, 1), end: new Date(2027, 0, 1), now }).status).toBe('none');
  });
});

import { yearGrid, monthGrid } from '../public/js/stats.js';

describe('grilles de régularité', () => {
  const acts = [
    { sport: 'running', startTs: new Date(2026, 0, 1, 10).getTime(), distanceM: 5000 }, // jeudi 1er janvier
    { sport: 'running', startTs: new Date(2026, 0, 1, 18).getTime(), distanceM: 3000 },
    { sport: 'running', startTs: new Date(2026, 0, 5, 10).getTime(), distanceM: 8000 }, // lundi 5
    { sport: 'cycling', startTs: new Date(2026, 0, 6, 10).getTime(), distanceM: 30000 },
  ];
  test('année : une case par jour, colonne = semaine (lundi en haut), sans décalage', () => {
    const g = yearGrid(acts, 2026);
    expect(g.cells).toHaveLength(365);
    const jan1 = g.cells[0];
    expect(jan1).toMatchObject({ col: 0, row: 3, km: 8 }); // jeudi = 4e ligne
    expect(g.cells[4]).toMatchObject({ col: 1, row: 0, km: 8 }); // lundi 5 : nouvelle colonne, 1re ligne
    expect(g.cells[5].km).toBe(0); // le vélo ne compte pas
    for (const c of g.cells) {
      expect(c.row).toBe((new Date(c.date).getDay() + 6) % 7);
    }
    expect(g.cols).toBe(53);
    expect(g.monthCols[1]).toBe(4); // février commence dans la 5e colonne
  });
  test('mois : semaines lundi → dimanche, cases vides avant le 1er', () => {
    const g = monthGrid(acts, 2026, 0);
    expect(g[0].slice(0, 3)).toEqual([null, null, null]);
    expect(g[0][3]).toMatchObject({ day: 1, km: 8, runs: 2 });
    expect(g[1][0]).toMatchObject({ day: 5, km: 8, runs: 1 });
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g.flat().filter(Boolean)).toHaveLength(31);
  });
});

describe('régularité avec randos', () => {
  const acts = [
    { sport: 'running', startTs: new Date(2025, 8, 2, 10).getTime(), distanceM: 5000 },
    { sport: 'walking', startTs: new Date(2025, 8, 2, 14).getTime(), distanceM: 17300 },
    { sport: 'walking', startTs: new Date(2025, 8, 3, 10).getTime(), distanceM: 11300 },
  ];
  test('par défaut la course seule ; avec sports, course + marche', () => {
    expect(monthGrid(acts, 2025, 8).flat().find((c) => c?.day === 3).km).toBe(0);
    const g = monthGrid(acts, 2025, 8, { sports: ['running', 'walking'] }).flat();
    expect(g.find((c) => c?.day === 2)).toMatchObject({ km: 22.3, runs: 2 });
    expect(g.find((c) => c?.day === 3).km).toBe(11.3);
    const y = yearGrid(acts, 2025, { sports: ['walking'] });
    expect(y.cells.find((c) => c.date === '2025-09-02').km).toBe(17.3);
  });
});

import { runPlan } from '../public/js/stats.js';

describe('runPlan : sorties de 5 km pour finir le mois, une tous les 2 jours max', () => {
  const run = (y, m, day, h = 12) => new Date(y, m, day, h).getTime();
  const end = new Date(2026, 11, 1);

  test('couru aujourd\'hui : prochaine sortie après-demain, jours restants comptés un sur deux', () => {
    // 13/11 couru → 15, 17, …, 29 = 8 sorties possibles ; 22 km restants → 5 sorties de 5 km
    const p = runPlan({ missingKm: 22, runTimes: [run(2026, 10, 13, 9), run(2026, 10, 13, 10)], end, now: new Date(2026, 10, 13, 14) });
    expect(p).toMatchObject({ needed: 5, possible: 8, status: 'ok' });
    expect(p.next).toEqual(new Date(2026, 10, 15));
  });

  test('pas couru hier ni aujourd\'hui : aujourd\'hui compte', () => {
    const p = runPlan({ missingKm: 5, runTimes: [run(2026, 10, 10)], end, now: new Date(2026, 10, 28, 8) });
    // 28 et 30 → 2 possibles
    expect(p).toMatchObject({ needed: 1, possible: 2, status: 'ok' });
    expect(p.next).toEqual(new Date(2026, 10, 28));
  });

  test('couru hier : prochaine sortie demain', () => {
    // couru le 27 → seul le 29 reste (le 31 n'existe pas en novembre) : 1 sortie pile, aucune marge
    const p = runPlan({ missingKm: 5, runTimes: [run(2026, 10, 27)], end, now: new Date(2026, 10, 28, 8) });
    expect(p).toMatchObject({ needed: 1, possible: 1, status: 'tight' });
    expect(p.next).toEqual(new Date(2026, 10, 29));
  });

  test('plus assez de jours : très en retard, avec les km à faire par sortie', () => {
    const p = runPlan({ missingKm: 30, runTimes: [], end, now: new Date(2026, 10, 26, 8) });
    // 26, 28, 30 → 3 possibles pour 6 nécessaires
    expect(p).toMatchObject({ needed: 6, possible: 3, status: 'late', kmPerRun: 10 });
  });

  test('objectif atteint : rien à planifier', () => {
    expect(runPlan({ missingKm: 0, runTimes: [], end, now: new Date(2026, 10, 26) }).status).toBe('done');
  });
});
