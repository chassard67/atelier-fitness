import { describe, test, expect } from 'vitest';
import { parseZeppBody, parseZeppSport, classifySessions } from '../public/js/zeppImport.js';

const BODY = '﻿time,weight,height,bmi,fatRate,bodyWaterRate,boneMass,metabolism,muscleRate,visceralFat\n'
  + '2020-01-02 12:41:39+0000,87.4,182.0,26.3,26.4,50.4,3.2,1708.0,61.0,12.0\n'
  + '2020-01-02 12:42:03+0000,87.4,182.0,26.3,26.4,50.4,3.2,1708.0,61.0,12.0\n'
  + '2020-01-18 18:35:17+0000,88.0,182.0,26.5,25.4,51.1,3.3,1717.0,62.2,12.0\n'
  + '2020-02-07 06:24:07+0000,86.1,182.0,0,0,0,0,0,0,0\n';
const SPORT = '﻿type,startTime,sportTime(s),maxPace(/meter),minPace(/meter),distance(m),avgPace(/meter),calories(kcal)\n'
  + '1,2026-11-25 11:21:38+0000,2760,4.2,0.29,5062.0,0.545,592.0\n'
  + '8,2026-11-21 10:37:32+0000,603,2.6,0.5,850.0,0.89,80.0\n'
  + '8,2026-10-25 09:51:27+0000,2400,1.28,0.39,4530.0,0.564,561.0\n'
  + '6,2026-11-01 09:00:00+0000,5400,1,1,6000.0,0.9,300.0\n'
  + '108,2026-03-14 10:00:00+0000,600,0,0,-1,0,50\n';

describe('export Zepp', () => {
  test('pesées : doublons à quelques secondes fusionnés, composition reprise, valeurs nulles = absentes', () => {
    const w = parseZeppBody(BODY);
    expect(w).toHaveLength(3);
    expect(w[0]).toMatchObject({ ts: Date.parse('2020-01-02T12:41:39Z'), weightKg: 87.4, bmi: 26.3, fatPct: 26.4, waterPct: 50.4, boneKg: 3.2, bmrKcal: 1708, muscleKg: 61, visceralFat: 12, source: 'history' });
    expect(w[2]).toMatchObject({ weightKg: 86.1, fatPct: null, bmi: null });
  });

  test('séances : types Zepp → course extérieur / tapis / pente, marche, autre', () => {
    const s = parseZeppSport(SPORT);
    expect(s).toHaveLength(5);
    expect(s[0]).toMatchObject({ sport: 'running', indoor: false, startTs: Date.parse('2026-11-25T11:21:38Z'), durationS: 2760, distanceM: 5062 });
    expect(s[1]).toMatchObject({ sport: 'running', indoor: true, inclinePct: 15 }); // 10 min lent sur tapis → pente
    expect(s[2]).toMatchObject({ sport: 'running', indoor: true, inclinePct: null });
    expect(s[3].sport).toBe('walking');
    expect(s[4]).toMatchObject({ sport: 'other', distanceM: 0 });
  });

  test('comparaison : même jour, même sport, chiffres proches → déjà là ; même jour mais différents → à trancher ; sinon nouvelle', () => {
    const s = parseZeppSport(SPORT);
    const existing = [
      { id: 'a', sport: 'running', startTs: Date.parse('2026-11-25T11:22:00Z'), durationS: 2770, distanceM: 5040 }, // ≈ s[0]
      { id: 'b', sport: 'running', startTs: Date.parse('2026-10-25T16:00:00Z'), durationS: 1200, distanceM: 2500 }, // même jour que s[2], très différente
      { id: 'c', sport: 'cycling', startTs: Date.parse('2026-11-01T09:00:00Z'), durationS: 5400, distanceM: 6000 }, // autre sport
    ];
    const r = classifySessions(s, existing);
    expect(r.duplicates.map((d) => d.zepp.startTs)).toEqual([s[0].startTs]);
    expect(r.doubts).toHaveLength(1);
    expect(r.doubts[0].zepp).toBe(s[2]);
    expect(r.doubts[0].candidates.map((c) => c.id)).toEqual(['b']);
    expect(r.toImport).toEqual([s[1], s[3], s[4]]);
  });

  test('une séance Zepp à 2 min près de la même heure est un doublon même si les chiffres diffèrent un peu plus', () => {
    const [z] = parseZeppSport(SPORT);
    const r = classifySessions([z], [{ id: 'x', sport: 'running', startTs: z.startTs + 60000, durationS: 2400, distanceM: 4500 }]);
    expect(r.duplicates).toHaveLength(1);
  });
});
