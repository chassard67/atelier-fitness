import { describe, test, expect } from 'vitest';
import { env, exports } from 'cloudflare:workers';

const BASE = 'https://fitness.test';
const T = Date.parse('2026-12-05T12:00:00Z');

async function call(method, path, { body, json } = {}) {
  const headers = new Headers({ 'x-test-user': 'nicolas@example.com' });
  if (json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(json); }
  return exports.default.fetch(new Request(BASE + path, { method, headers, body }));
}

async function post(summary = {}, track = { points: [[48.69, 7.88, 0, 140, 0]], hrSamples: [[0, 140]], altSamples: [[0, 0, 130]] }) {
  const fd = new FormData();
  fd.set('summary', JSON.stringify({ sport: 'running', startTs: T, durationS: 1800, distanceM: 5000, ...summary }));
  fd.set('splits', JSON.stringify([]));
  fd.set('track', JSON.stringify(track));
  return (await (await call('POST', '/api/activities', { body: fd })).json()).id;
}

describe('détails de séance', () => {
  test('pas, foulée, tapis et GPS enregistrés et renvoyés ; profil d\'altitude dans le tracé', async () => {
    const id = await post({ steps: 5200, strideM: 0.96, indoor: false, hasGps: true });
    const [a] = await (await call('GET', '/api/activities')).json();
    expect(a).toMatchObject({ id, steps: 5200, strideM: 0.96, indoor: false, hasGps: true, edited: false });
    const d = await (await call('GET', `/api/activities/${id}`)).json();
    expect(d.track.altSamples).toEqual([[0, 0, 130]]);
  });

  test('champs absents (anciens imports) → null', async () => {
    await post({}, { points: [], hrSamples: [] });
    const [a] = await (await call('GET', '/api/activities')).json();
    expect(a).toMatchObject({ steps: null, strideM: null, indoor: null });
  });

  test('séances déjà en base sans info GPS : déduite du tracé à la lecture de la liste', async () => {
    const id = await post({}, { points: [[48.69, 7.88, 0, 140, 0]], hrSamples: [] });
    await env.DB.prepare('UPDATE activities SET has_gps = NULL WHERE id = ?').bind(id).run();
    const [a] = await (await call('GET', '/api/activities')).json();
    expect(a.hasGps).toBe(true);
    const row = await env.DB.prepare('SELECT has_gps FROM activities WHERE id = ?').bind(id).first();
    expect(row.has_gps).toBe(1);
  });

  test('course sans GPS et sans type connu → tapis par défaut ; extérieur déclaré conservé', async () => {
    const id = await post({}, { points: [], hrSamples: [] });
    let a = (await (await call('GET', '/api/activities')).json()).find((x) => x.id === id);
    expect(a.runType).toBe('treadmill');
    const id2 = await post({ indoor: false, startTs: T + 1e7 }, { points: [], hrSamples: [] });
    a = (await (await call('GET', '/api/activities')).json()).find((x) => x.id === id2);
    expect(a.runType).toBe('outdoor');
  });

  test('valeurs invalides refusées', async () => {
    const fd = new FormData();
    fd.set('summary', JSON.stringify({ sport: 'running', startTs: T, durationS: 1800, distanceM: 5000, steps: -3 }));
    expect((await call('POST', '/api/activities', { body: fd })).status).toBe(400);
  });
});

describe('correction d\'une séance', () => {
  test('corriger la distance (et l\'allure qui en découle) : marquée « corrigée »', async () => {
    const id = await post();
    const r = await call('PATCH', `/api/activities/${id}`, { json: { distanceM: 5300 } });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ distanceM: 5300, durationS: 1800, edited: true });
  });

  test('type de course : tapis, puis pente à 12 % (D+ = distance × pente), sur une séance sans GPS', async () => {
    const id = await post({ hasGps: false, indoor: true }, { points: [], hrSamples: [] });
    let a = await (await call('PATCH', `/api/activities/${id}`, { json: { durationS: 1750, runType: 'treadmill' } })).json();
    expect(a).toMatchObject({ durationS: 1750, runType: 'treadmill', inclinePct: null, edited: true });
    a = await (await call('PATCH', `/api/activities/${id}`, { json: { runType: 'incline', inclinePct: 12 } })).json();
    expect(a).toMatchObject({ runType: 'incline', inclinePct: 12, ascentM: 600, indoor: true });
    a = await (await call('PATCH', `/api/activities/${id}`, { json: { distanceM: 4000 } })).json();
    expect(a.ascentM).toBe(480); // le D+ suit la distance corrigée
  });

  test('avec GPS : toujours en extérieur, impossible de passer en tapis', async () => {
    const id = await post({ hasGps: true });
    const [a] = await (await call('GET', '/api/activities')).json();
    expect(a.runType).toBe('outdoor');
    expect((await call('PATCH', `/api/activities/${id}`, { json: { runType: 'treadmill' } })).status).toBe(400);
  });

  test('pente invalide → 400', async () => {
    const id = await post({ hasGps: false }, { points: [], hrSamples: [] });
    expect((await call('PATCH', `/api/activities/${id}`, { json: { runType: 'incline', inclinePct: 0 } })).status).toBe(400);
    expect((await call('PATCH', `/api/activities/${id}`, { json: { runType: 'incline' } })).status).toBe(400);
    expect((await call('PATCH', `/api/activities/${id}`, { json: { runType: 'velo' } })).status).toBe(400);
  });

  test("pente détectée à l'import (inclinePct dans le résumé) : D+ calculé", async () => {
    await post({ hasGps: false, indoor: true, inclinePct: 15, distanceM: 1000, durationS: 600 }, { points: [], hrSamples: [] });
    const [a] = await (await call('GET', '/api/activities')).json();
    expect(a).toMatchObject({ runType: 'incline', inclinePct: 15, ascentM: 150 });
  });

  test('sport mal reconnu : marche → course (en extérieur), sans GPS', async () => {
    const id = await post({ sport: 'walking', hasGps: false }, { points: [], hrSamples: [] });
    const a = await (await call('PATCH', `/api/activities/${id}`, { json: { sport: 'running', runType: 'outdoor' } })).json();
    expect(a).toMatchObject({ sport: 'running', runType: 'outdoor', indoor: false, edited: true });
  });

  test('autre → course sans type précisé : tapis par défaut ; puis retour en marche : plus de pente', async () => {
    const id = await post({ sport: 'other', hasGps: false }, { points: [], hrSamples: [] });
    let a = await (await call('PATCH', `/api/activities/${id}`, { json: { sport: 'running' } })).json();
    expect(a).toMatchObject({ sport: 'running', runType: 'treadmill' });
    a = await (await call('PATCH', `/api/activities/${id}`, { json: { runType: 'incline', inclinePct: 10 } })).json();
    expect(a).toMatchObject({ runType: 'incline', ascentM: 500 });
    a = await (await call('PATCH', `/api/activities/${id}`, { json: { sport: 'walking' } })).json();
    expect(a).toMatchObject({ sport: 'walking', runType: null, inclinePct: null, ascentM: null });
  });

  test('type de course seulement pour une course', async () => {
    const id = await post({ sport: 'walking', hasGps: false }, { points: [], hrSamples: [] });
    expect((await call('PATCH', `/api/activities/${id}`, { json: { runType: 'treadmill' } })).status).toBe(400);
  });

  test('valeurs absurdes ou champs non modifiables → 400 ; inconnue → 404', async () => {
    const id = await post();
    expect((await call('PATCH', `/api/activities/${id}`, { json: { distanceM: -1 } })).status).toBe(400);
    expect((await call('PATCH', `/api/activities/${id}`, { json: { durationS: 0 } })).status).toBe(400);
    expect((await call('PATCH', `/api/activities/${id}`, { json: { sport: 'natation' } })).status).toBe(400);
    expect((await call('PATCH', `/api/activities/${id}`, { json: { startTs: 0 } })).status).toBe(400);
    expect((await call('PATCH', '/api/activities/nope', { json: { distanceM: 10 } })).status).toBe(404);
  });
});

describe("import d'historique", () => {
  test('source « history » : marquée déjà sur Strava, sans fichier brut', async () => {
    const fd = new FormData();
    fd.set('summary', JSON.stringify({ sport: 'running', startTs: T - 864e5 * 200, durationS: 1800, distanceM: 5000 }));
    fd.set('track', JSON.stringify({ points: [[48.69, 7.88, 0, 140, 0]], hrSamples: [] }));
    fd.set('source', 'history');
    const r = await call('POST', '/api/activities', { body: fd });
    expect(r.status).toBe(201);
    const [a] = await (await call('GET', '/api/activities')).json();
    expect(a).toMatchObject({ source: 'history', stravaStatus: 'manual', hasRaw: false });
  });
  test('source inconnue → 400', async () => {
    const fd = new FormData();
    fd.set('summary', JSON.stringify({ sport: 'running', startTs: T, durationS: 1800, distanceM: 5000 }));
    fd.set('source', 'pirate');
    expect((await call('POST', '/api/activities', { body: fd })).status).toBe(400);
  });
});
