import { describe, test, expect } from 'vitest';
import { zipSync, gzipSync, strToU8 } from 'fflate';
import { importStravaArchive, activitiesIndex, sportFromStravaType, hintsFromName, parseCsv } from '../public/js/stravaArchive.js';
import { buildFit, steadyRun } from './fitBuilder.js';

const fit = (start, opts = {}) => new Uint8Array(buildFit({ start: new Date(start), points: steadyRun({ km: 2, ...opts }) }));
const csv = [
  'Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Filename',
  '1,"Mar 1, 2026, 8:00:00 AM","Course, du midi",Run,600,2.0,activities/1.fit.gz',
  '2,"Dec 3, 2025, 8:00:00 AM",Ancienne,Run,600,2.0,activities/2.fit',
  '3,"Nov 3, 2026, 8:00:00 AM","Pente 12⁰, 10 min",Run,600,1.0,activities/3.fit.gz',
  '4,"Nov 4, 2026, 8:00:00 AM",Balade,Walk,600,1.0,activities/4.fit',
].join('\n');

function archive() {
  return new Blob([zipSync({
    'activities.csv': strToU8(csv),
    'activities/1.fit.gz': gzipSync(fit('2026-03-01T08:00:00Z')),
    'activities/2.fit': fit('2025-12-03T08:00:00Z'),
    'activities/3.fit.gz': gzipSync(fit('2026-11-03T08:00:00Z', { gps: false, pace: 600, km: 1 })),
    'activities/4.fit': fit('2026-11-04T08:00:00Z'),
    'activities/5.fit': strToU8('pas un fit'),
    'media/photo.jpg': new Uint8Array(3000),
  })]);
}

describe('archive Strava', () => {
  test('CSV : champs entre guillemets et virgules', () => {
    expect(parseCsv('a,b\n"x, y","z ""q"""\n')).toEqual([['a', 'b'], ['x, y', 'z "q"']]);
    expect(activitiesIndex(csv).get('activities/3.fit.gz')).toEqual({ name: 'Pente 12⁰, 10 min', type: 'Run' });
  });

  test('types et indices de nom', () => {
    expect(sportFromStravaType('Run')).toBe('running');
    expect(sportFromStravaType('Course à pied')).toBe('running');
    expect(sportFromStravaType('Randonnée')).toBe('walking');
    expect(sportFromStravaType('Ride')).toBe('cycling');
    expect(hintsFromName('Pente 15⁰, 10 min')).toEqual({ runType: 'incline', inclinePct: 15 });
    expect(hintsFromName('pente sur tapis')).toEqual({ runType: 'incline', inclinePct: 15 });
    expect(hintsFromName('Tapis 30 min')).toEqual({ runType: 'treadmill' });
    expect(hintsFromName('Course du midi')).toEqual({});
  });

  test("import : depuis le 1er janvier 2026, .gz décompressés, type Strava et pente d'après le nom, erreurs listées", async () => {
    const sent = [];
    const upload = async (p) => { sent.push(p); return sent.length === 1 ? 'duplicate' : 'created'; };
    const progress = [];
    const r = await importStravaArchive(archive(), { since: Date.parse('2026-01-01T00:00:00Z'), upload, onProgress: (s) => progress.push(s) });
    expect(r).toMatchObject({ seen: 5, created: 2, duplicates: 1, older: 1 });
    expect(r.errors.map((e) => e.name)).toEqual(['activities/5.fit']);
    expect(sent.map((p) => p.summary.startTs)).toEqual([Date.parse('2026-03-01T08:00:00Z'), Date.parse('2026-11-03T08:00:00Z'), Date.parse('2026-11-04T08:00:00Z')]);
    expect(sent[1].summary).toMatchObject({ indoor: true, inclinePct: 12 });
    expect(sent[2].summary.sport).toBe('walking');
    expect(progress.at(-1).total).toBe(4);
  });
});
