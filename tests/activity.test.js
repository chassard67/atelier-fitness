import { describe, test, expect } from 'vitest';
import { parseActivityFile, bestEffort, UnsupportedFileError } from '../public/js/activity.js';
import { buildFit, steadyRun } from './fitBuilder.js';
import { hasFixture, loadFixture } from './helpers.js';

const enc = (s) => new TextEncoder().encode(s).buffer;

describe('parseActivityFile — FIT', () => {
  test('FIT avec GPS : résumé, tracé, tours au km', async () => {
    const a = await parseActivityFile('course.fit', buildFit({ points: steadyRun({ km: 3.5 }) }));
    expect(a.format).toBe('fit');
    expect(a.summary.sport).toBe('running');
    expect(a.summary.startTs).toBe(Date.parse('2026-11-29T09:00:00Z'));
    expect(a.summary.distanceM).toBeCloseTo(3500, 0);
    expect(a.summary.durationS).toBeCloseTo(1155, 0);
    expect(a.summary.ascentM).toBe(85);
    expect(a.summary.avgHr).toBeGreaterThan(149);
    expect(a.summary.maxHr).toBe(152);
    expect(a.track.length).toBeGreaterThan(100);
    expect(a.track[0][0]).toBeCloseTo(48.69, 4);
    expect(a.splits).toHaveLength(3);
    expect(a.splits[0].durationS).toBeCloseTo(330, -1);
    expect(a.hrSamples.length).toBe(a.track.length);
    expect(a.summary.best5kS).toBeNull();
  });

  test('FIT sans GPS : importé sans tracé, avec distance, FC et tours', async () => {
    const a = await parseActivityFile('tapis.fit', buildFit({ points: steadyRun({ km: 2.2, gps: false }) }));
    expect(a.track).toEqual([]);
    expect(a.summary.distanceM).toBeCloseTo(2200, 0);
    expect(a.summary.avgHr).not.toBeNull();
    expect(a.hrSamples.length).toBeGreaterThan(10);
    expect(a.splits).toHaveLength(2);
  });

  test('sport FIT inconnu → other ; randonnée → walking', async () => {
    const pts = steadyRun({ km: 1.2 });
    expect((await parseActivityFile('a.fit', buildFit({ sport: 'rowing', points: pts }))).summary.sport).toBe('other');
    expect((await parseActivityFile('b.fit', buildFit({ sport: 'hiking', points: pts }))).summary.sport).toBe('walking');
  });

  test('meilleur 5 km calculé sur une course de 6 km', async () => {
    const a = await parseActivityFile('6k.fit', buildFit({ points: steadyRun({ km: 6, pace: 300 }) }));
    expect(a.summary.best5kS).toBeCloseTo(1500, -1);
    expect(a.summary.best10kS).toBeNull();
  });

  test('rejette un FIT corrompu', async () => {
    const junk = Uint8Array.from({ length: 64 }, (_, i) => (i * 37) % 256).buffer;
    await expect(parseActivityFile('x.fit', junk)).rejects.toThrow(UnsupportedFileError);
  });
});

describe('parseActivityFile — GPX', () => {
  const gpx = `<?xml version="1.0"?><gpx xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk><type>running</type><trkseg>
  <trkpt lat="48.6900" lon="7.8800"><ele>130</ele><time>2026-11-29T09:00:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>140</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
  <trkpt lat="48.6990" lon="7.8800"><ele>135</ele><time>2026-11-29T09:05:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>150</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
  <trkpt lat="48.7080" lon="7.8800"><ele>132</ele><time>2026-11-29T09:10:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>160</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
  </trkseg></trk></gpx>`;

  test('GPX : distance haversine, durée, D+, FC', async () => {
    const a = await parseActivityFile('sortie.gpx', enc(gpx));
    expect(a.format).toBe('gpx');
    expect(a.summary.sport).toBe('running');
    expect(a.summary.distanceM).toBeCloseTo(2001, -1);
    expect(a.summary.durationS).toBe(600);
    expect(a.summary.ascentM).toBe(5);
    expect(a.summary.avgHr).toBe(150);
    expect(a.summary.maxHr).toBe(160);
    expect(a.track).toHaveLength(3);
    expect(a.splits).toHaveLength(2);
  });

  test('GPX sans point → erreur', async () => {
    await expect(parseActivityFile('vide.gpx', enc('<gpx></gpx>'))).rejects.toThrow(UnsupportedFileError);
  });
});

test('rejette un fichier inconnu', async () => {
  await expect(parseActivityFile('photo.jpg', new ArrayBuffer(8))).rejects.toThrow(UnsupportedFileError);
});

describe('bestEffort', () => {
  test('5 km rapides au milieu d\'une course de 6 km', () => {
    // 0,5 km à 6:00, 5 km à 5:00, 0,5 km à 6:00 ; un point tous les 50 m
    const track = []; let t = 0;
    for (let d = 0; d <= 6000; d += 50) {
      track.push([null, null, t, null, d]);
      t += d < 500 || d >= 5500 ? 18 : 15;
    }
    expect(bestEffort(track, 5000)).toBeCloseTo(1500, 0);
  });
  test('trop court → null', () => {
    expect(bestEffort([[null, null, 0, null, 0], [null, null, 600, null, 2000]], 5000)).toBeNull();
  });
});

describe.skipIf(!hasFixture('avec-gps.fit'))('fixtures Gadgetbridge réelles', () => {
  test('avec-gps.fit se lit avec un tracé', async () => {
    const a = await parseActivityFile('avec-gps.fit', loadFixture('avec-gps.fit'));
    expect(a.track.length).toBeGreaterThan(10);
    expect(a.summary.distanceM).toBeGreaterThan(0);
  });
  test.skipIf(!hasFixture('sans-gps.fit'))('sans-gps.fit se lit sans tracé', async () => {
    const a = await parseActivityFile('sans-gps.fit', loadFixture('sans-gps.fit'));
    expect(a.track).toEqual([]);
  });
});

describe('parseActivityFile — détails de séance (pas, foulée, tapis, altitude)', () => {
  test('pas et foulée moyenne : nombre de foulées FIT ×2, cohérent avec la longueur de pas', async () => {
    // 3,5 km en 1155 s à 170 pas/min ≈ 3273 pas ; le FIT compte en foulées (1 foulée = 2 pas)
    const a = await parseActivityFile('c.fit', buildFit({ points: steadyRun({ km: 3.5 }), session: { totalCycles: 1636, avgStepLength: 1069 } }));
    expect(a.summary.steps).toBe(3272);
    expect(a.summary.strideM).toBeCloseTo(1.07, 2);
  });

  test("si la montre compte déjà des pas dans le champ des foulées, on ne double pas", async () => {
    const a = await parseActivityFile('c.fit', buildFit({ points: steadyRun({ km: 3.5 }), session: { totalCycles: 3272 } }));
    expect(a.summary.steps).toBe(3272);
    expect(a.summary.strideM).toBeCloseTo(3500 / 3272, 2);
  });

  test('sans information de pas : null', async () => {
    const a = await parseActivityFile('c.fit', buildFit({ points: steadyRun({ km: 3.5 }) }));
    expect(a.summary.steps).toBeNull();
    expect(a.summary.strideM).toBeNull();
  });

  test('tapis : sous-sport FIT « treadmill », ou course sans GPS ; extérieur avec GPS', async () => {
    const tapis = await parseActivityFile('t.fit', buildFit({ subSport: 'treadmill', points: steadyRun({ km: 2, gps: false }) }));
    expect(tapis.summary.indoor).toBe(true);
    const sansGps = await parseActivityFile('t.fit', buildFit({ points: steadyRun({ km: 2, gps: false }) }));
    expect(sansGps.summary.indoor).toBe(true);
    const dehors = await parseActivityFile('d.fit', buildFit({ points: steadyRun({ km: 2 }) }));
    expect(dehors.summary.indoor).toBe(false);
    expect(dehors.summary.hasGps).toBe(true);
    expect(sansGps.summary.hasGps).toBe(false);
  });

  test("profil d'altitude [t, distance, altitude] pour le graphe de dénivelé", async () => {
    const a = await parseActivityFile('c.fit', buildFit({ points: steadyRun({ km: 2, alt: true }) }));
    expect(a.altSamples.length).toBeGreaterThan(10);
    const [t0, d0, h0] = a.altSamples[0];
    expect(t0).toBe(0); expect(d0).toBe(0); expect(h0).toBeCloseTo(130, 0);
    expect(a.altSamples.at(-1)[2]).toBeCloseTo(150, 0);
    const sans = await parseActivityFile('c.fit', buildFit({ points: steadyRun({ km: 2 }) }));
    expect(sans.altSamples).toEqual([]);
  });
});

describe('type de course deviné à l\'import', () => {
  test('avec GPS : extérieur, même si la montre a choisi « tapis »', async () => {
    const a = await parseActivityFile('x.fit', buildFit({ subSport: 'treadmill', points: steadyRun({ km: 2 }) }));
    expect(a.summary.indoor).toBe(false);
    expect(a.summary.inclinePct).toBeNull();
  });
  test('≈ 10 min sans GPS à allure lente (> 9:00/km) : pente à 15 %', async () => {
    const a = await parseActivityFile('p.fit', buildFit({ subSport: 'treadmill', points: steadyRun({ km: 1, pace: 600, gps: false }) }));
    expect(a.summary).toMatchObject({ indoor: true, inclinePct: 15 });
  });
  test('tapis normal (rapide ou long) : pas de pente', async () => {
    const rapide = await parseActivityFile('t.fit', buildFit({ points: steadyRun({ km: 2, pace: 330, gps: false }) }));
    expect(rapide.summary.inclinePct).toBeNull();
    const long = await parseActivityFile('t.fit', buildFit({ points: steadyRun({ km: 4, pace: 600, gps: false }) }));
    expect(long.summary.inclinePct).toBeNull();
  });
});

describe('parseActivityFile — TCX (archives Strava)', () => {
  const tcx = (pts, sport = 'Running') => `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="${sport}"><Id>2026-03-01T08:00:00Z</Id>
    <Lap StartTime="2026-03-01T08:00:00Z"><TotalTimeSeconds>600</TotalTimeSeconds><DistanceMeters>2000</DistanceMeters><Track>${pts.map((p) => `<Trackpoint><Time>${p.time}</Time>${p.lat != null ? `<Position><LatitudeDegrees>${p.lat}</LatitudeDegrees><LongitudeDegrees>7.8</LongitudeDegrees></Position>` : ''}<AltitudeMeters>${p.alt}</AltitudeMeters><DistanceMeters>${p.dist}</DistanceMeters><HeartRateBpm><Value>${p.hr}</Value></HeartRateBpm></Trackpoint>`).join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
  const pts = Array.from({ length: 121 }, (_, i) => ({ time: new Date(Date.parse('2026-03-01T08:00:00Z') + i * 5000).toISOString(), lat: 48.7 + i * 1e-4, dist: i * 16.6667, alt: 140 + i * 0.1, hr: 140 + (i % 10) }));
  test('course avec GPS, FC, altitude', async () => {
    const a = await parseActivityFile('123.tcx', enc(tcx(pts)));
    expect(a.format).toBe('tcx');
    expect(a.summary).toMatchObject({ sport: 'running', startTs: Date.parse('2026-03-01T08:00:00Z'), durationS: 600, hasGps: true, indoor: false });
    expect(a.summary.distanceM).toBeCloseTo(2000, 0);
    expect(a.summary.avgHr).toBeGreaterThan(140);
    expect(a.summary.maxHr).toBe(149);
    expect(a.track.length).toBe(121);
    expect(a.altSamples.length).toBe(121);
    expect(a.splits).toHaveLength(2);
  });
  test('sans position : séance en salle', async () => {
    const a = await parseActivityFile('x.tcx', enc(tcx(pts.map((p) => ({ ...p, lat: null })))));
    expect(a.track).toEqual([]);
    expect(a.summary.indoor).toBe(true);
  });
  test('sport inconnu → other', async () => {
    expect((await parseActivityFile('x.tcx', enc(tcx(pts, 'Biking')))).summary.sport).toBe('cycling');
    expect((await parseActivityFile('x.tcx', enc(tcx(pts, 'Other')))).summary.sport).toBe('other');
  });
});
