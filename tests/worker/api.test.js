import { describe, test, expect } from 'vitest';
import { env, exports } from 'cloudflare:workers';

const BASE = 'https://fitness.test';
const T = Date.parse('2026-11-29T09:00:00Z');

async function call(method, path, { body, json, noAuth } = {}) {
  const headers = new Headers();
  if (!noAuth) headers.set('x-test-user', 'nicolas@example.com');
  if (json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(json); }
  return exports.default.fetch(new Request(BASE + path, { method, headers, body }));
}

function postActivity(summary = {}, { raw = 'FITDATA', name = 'course.fit' } = {}) {
  const fd = new FormData();
  fd.set('summary', JSON.stringify({
    sport: 'running', startTs: T, durationS: 3252, distanceM: 10200, ascentM: 85,
    avgHr: 152, maxHr: 171, best5kS: 1580, best10kS: 3190, best21kS: null, ...summary,
  }));
  fd.set('splits', JSON.stringify([{ km: 1, durationS: 320, avgHr: 145 }]));
  fd.set('track', JSON.stringify({ points: [[48.69, 7.88, 0, 140, 0]], hrSamples: [[0, 140]] }));
  fd.set('raw', new File([raw], name));
  return call('POST', '/api/activities', { body: fd });
}

const weight = (over = {}) => ({ ts: T, weightKg: 78.4, impedance: 480, bmi: 24.7, fatPct: 22.1,
  waterPct: 54, muscleKg: 32, boneKg: 3.1, visceralFat: 12, bmrKcal: 1700, source: 'scale', ...over });

describe('authentification', () => {
  test('sans jeton Access → 401', async () => {
    expect((await call('GET', '/api/activities', { noAuth: true })).status).toBe(401);
  });
  test('route inconnue → 404', async () => {
    expect((await call('GET', '/api/nope')).status).toBe(404);
  });
});

describe('séances', () => {
  test('création puis lecture du détail', async () => {
    const r = await postActivity();
    expect(r.status).toBe(201);
    const { id } = await r.json();
    const list = await (await call('GET', '/api/activities')).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, sport: 'running', startTs: T, distanceM: 10200, best5kS: 1580, source: 'share', stravaStatus: null });
    expect(list[0].track).toBeUndefined();
    const detail = await (await call('GET', `/api/activities/${id}`)).json();
    expect(detail.splits).toEqual([{ km: 1, durationS: 320, avgHr: 145 }]);
    expect(detail.track.points).toHaveLength(1);
    expect(detail.track.hrSamples).toEqual([[0, 140]]);
  });

  test('doublon à +40 s même sport', async () => {
    expect((await postActivity()).status).toBe(201);
    const r = await postActivity({ startTs: T + 40_000 });
    expect(r.status).toBe(200);
    expect((await r.json()).status).toBe('duplicate');
  });

  test('même heure mais sport différent → pas doublon', async () => {
    await postActivity();
    expect((await postActivity({ sport: 'cycling' })).status).toBe(201);
  });

  test('à +2 min même sport → nouvelle séance', async () => {
    await postActivity();
    expect((await postActivity({ startTs: T + 120_000 })).status).toBe(201);
  });

  test('le fichier brut et le tracé sont dans R2', async () => {
    const { id } = await (await postActivity({}, { name: 'sortie.gpx', raw: '<gpx/>' })).json();
    expect(await (await env.FILES.get(`raw/${id}.gpx`)).text()).toBe('<gpx/>');
    expect(await env.FILES.get(`tracks/${id}.json`)).not.toBeNull();
  });

  test('summary invalide (distance négative) → 400', async () => {
    expect((await postActivity({ distanceM: -5 })).status).toBe(400);
  });

  test('summary sans sport → 400', async () => {
    expect((await postActivity({ sport: undefined })).status).toBe(400);
  });

  test('détail inconnu → 404', async () => {
    expect((await call('GET', '/api/activities/inconnu')).status).toBe(404);
  });
});

describe('pesées', () => {
  test('création puis liste chronologique', async () => {
    expect((await call('POST', '/api/weights', { json: weight({ ts: T + 1000 }) })).status).toBe(201);
    expect((await call('POST', '/api/weights', { json: weight() })).status).toBe(201);
    const list = await (await call('GET', '/api/weights')).json();
    expect(list.map((w) => w.ts)).toEqual([T, T + 1000]);
    expect(list[0]).toMatchObject({ weightKg: 78.4, impedance: 480, fatPct: 22.1, source: 'scale' });
  });

  test('pesée en doublon (même ts) → duplicate', async () => {
    await call('POST', '/api/weights', { json: weight() });
    const r = await call('POST', '/api/weights', { json: weight({ weightKg: 79 }) });
    expect(r.status).toBe(200);
    expect((await r.json()).status).toBe('duplicate');
  });

  test('pesée sans impédance acceptée, impedance NULL', async () => {
    const w = { ts: T, weightKg: 78.4, impedance: null, bmi: 24.7, source: 'manual' };
    expect((await call('POST', '/api/weights', { json: w })).status).toBe(201);
    const [got] = await (await call('GET', '/api/weights')).json();
    expect(got.impedance).toBeNull();
    expect(got.fatPct).toBeNull();
  });

  test('poids absurde → 400', async () => {
    expect((await call('POST', '/api/weights', { json: weight({ weightKg: 0 }) })).status).toBe(400);
  });
});

describe('réglages', () => {
  test('settings fusionnés', async () => {
    await call('PUT', '/api/settings', { json: { fcMax: 185 } });
    await call('PUT', '/api/settings', { json: { goals: { monthKm: 100 } } });
    expect(await (await call('GET', '/api/settings')).json()).toEqual({ fcMax: 185, goals: { monthKm: 100 } });
  });
});

describe('concurrence', () => {
  test('deux envois simultanés de la même séance → une seule création', async () => {
    const res = await Promise.all(Array.from({ length: 4 }, () => postActivity()));
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    const list = await (await call('GET', '/api/activities')).json();
    expect(list).toHaveLength(1);
  });

  test('un doublon ne laisse aucun fichier orphelin dans R2', async () => {
    await postActivity();
    await postActivity({ startTs: T + 10_000 });
    const { objects } = await env.FILES.list();
    expect(objects).toHaveLength(2); // raw + track de la première séance seulement
  });
});
