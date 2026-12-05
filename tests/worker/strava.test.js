import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { deps, autoSend, syncWeight } from '../../worker/strava.js';

const BASE = 'https://fitness.test';
const T = Date.parse('2026-12-05T12:00:00Z');
const realFetch = deps.fetch;
const realSleep = deps.sleep;

async function call(method, path, { body, json } = {}) {
  const headers = new Headers({ 'x-test-user': 'nicolas@example.com' });
  if (json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(json); }
  return exports.default.fetch(new Request(BASE + path, { method, headers, body, redirect: 'manual' }));
}

async function newActivity({ raw = true } = {}) {
  const fd = new FormData();
  fd.set('summary', JSON.stringify({ sport: 'running', startTs: T, durationS: 2800, distanceM: 8620 }));
  if (raw) fd.set('raw', new File(['FITDATA'], 'course.fit'));
  return (await (await call('POST', '/api/activities', { body: fd })).json()).id;
}

// Faux Strava : chaque appel est noté, les réponses suivent les règles données par le test.
let calls; let routes;
function fakeStrava(r) {
  routes = r;
  deps.fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, search: u.search, body: init.body, auth: init.headers?.authorization });
    for (const [k, fn] of Object.entries(routes)) {
      const [m, p] = k.split(' ');
      if ((init.method ?? 'GET') === m && u.pathname === p) {
        const out = await fn(u, init);
        return out?.withStatus ? Response.json(out.body, { status: out.withStatus }) : Response.json(out);
      }
    }
    return Response.json({ message: 'non prévu' }, { status: 500 });
  };
}

async function connected({ expiresAt = Math.floor(Date.now() / 1000) + 3600 } = {}) {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('_strava', ?)")
    .bind(JSON.stringify({ accessToken: 'AT', refreshToken: 'RT', expiresAt, athlete: { id: 7, name: 'Nicolas C' } })).run();
}
const activityRow = (id) => env.DB.prepare('SELECT strava_status, strava_id FROM activities WHERE id = ?').bind(id).first();

beforeEach(() => {
  calls = [];
  env.STRAVA_CLIENT_ID = '12345';
  env.STRAVA_CLIENT_SECRET = 'secret';
  deps.sleep = async () => {};
  fakeStrava({});
});
afterEach(() => { deps.fetch = realFetch; deps.sleep = realSleep; });

describe('connexion', () => {
  test("état : configuré mais pas connecté ; les jetons n'apparaissent jamais dans les réglages", async () => {
    expect(await (await call('GET', '/api/strava')).json()).toMatchObject({ configured: true, connected: false, auto: true });
    await connected();
    expect(await (await call('GET', '/api/strava')).json()).toMatchObject({ connected: true, athlete: { name: 'Nicolas C' } });
    const settings = await (await call('GET', '/api/settings')).json();
    expect(JSON.stringify(settings)).not.toMatch(/AT|RT|_strava/);
    expect((await call('PUT', '/api/settings', { json: { _strava: { accessToken: 'pirate' } } })).status).toBe(400);
  });

  test('connecter redirige vers Strava avec les bons droits, puis le retour enregistre les jetons', async () => {
    const r = await call('GET', '/api/strava/connect');
    expect(r.status).toBe(302);
    const auth = new URL(r.headers.get('location'));
    expect(auth.origin + auth.pathname).toBe('https://www.strava.com/oauth/authorize');
    expect(auth.searchParams.get('scope')).toContain('activity:write');
    expect(auth.searchParams.get('redirect_uri')).toBe(`${BASE}/api/strava/callback`);
    const state = auth.searchParams.get('state');

    fakeStrava({ 'POST /oauth/token': () => ({ access_token: 'AT', refresh_token: 'RT', expires_at: 2e9, athlete: { id: 7, firstname: 'Nicolas', lastname: 'C' } }) });
    const back = await call('GET', `/api/strava/callback?state=${state}&code=abc&scope=read,activity:write,activity:read_all,profile:write`);
    expect(back.headers.get('location')).toBe(`${BASE}/#reglages?strava=ok`);
    expect(String(calls[0].body)).toContain('code=abc');
    expect(await (await call('GET', '/api/strava')).json()).toMatchObject({ connected: true, athlete: { name: 'Nicolas C' } });
  });

  test("retour avec un state inconnu ou sans droit d'écriture : rien n'est enregistré", async () => {
    await call('GET', '/api/strava/connect');
    expect((await call('GET', '/api/strava/callback?state=faux&code=abc&scope=activity:write')).headers.get('location')).toMatch(/strava=erreur/);
    const auth = new URL((await call('GET', '/api/strava/connect')).headers.get('location'));
    const r = await call('GET', `/api/strava/callback?state=${auth.searchParams.get('state')}&code=abc&scope=read`);
    expect(r.headers.get('location')).toMatch(/strava=droits/);
    expect((await (await call('GET', '/api/strava')).json()).connected).toBe(false);
  });
});

describe('envoi des séances', () => {
  test("envoi du fichier d'origine puis suivi jusqu'à l'activité créée", async () => {
    const id = await newActivity();
    await connected();
    let polls = 0;
    fakeStrava({
      'GET /api/v3/athlete/activities': () => [],
      'POST /api/v3/uploads': () => ({ body: { id: 99, status: 'Your activity is still being processed.' }, withStatus: 201 }),
      'GET /api/v3/uploads/99': () => (++polls < 2 ? { id: 99 } : { id: 99, activity_id: 555 }),
    });
    const r = await (await call('POST', `/api/activities/${id}/strava`)).json();
    expect(r).toEqual({ stravaStatus: 'sent', stravaId: '555' });
    const up = calls.find((c) => c.path === '/api/v3/uploads');
    expect(up.auth).toBe('Bearer AT');
    expect(up.body.get('data_type')).toBe('fit');
    expect(up.body.get('external_id')).toBe(`atelier-fitness-${id}`);
    expect(await up.body.get('file').text()).toBe('FITDATA');
  });

  test("déjà sur Strava à la même heure : rien n'est envoyé", async () => {
    const id = await newActivity();
    await connected();
    fakeStrava({ 'GET /api/v3/athlete/activities': () => [{ id: 444 }] });
    expect(await (await call('POST', `/api/activities/${id}/strava`)).json()).toEqual({ stravaStatus: 'duplicate', stravaId: '444' });
    expect(calls.some((c) => c.path === '/api/v3/uploads')).toBe(false);
    const q = new URLSearchParams(calls[0].search);
    expect(Number(q.get('before')) - Number(q.get('after'))).toBe(240);
  });

  test('Strava signale un doublon pendant le traitement → marqué doublon', async () => {
    const id = await newActivity();
    await connected();
    fakeStrava({
      'GET /api/v3/athlete/activities': () => [],
      'POST /api/v3/uploads': () => ({ id: 5 }),
      'GET /api/v3/uploads/5': () => ({ id: 5, error: 'seance.fit duplicate of activity 123456789' }),
    });
    expect(await (await call('POST', `/api/activities/${id}/strava`)).json()).toEqual({ stravaStatus: 'duplicate', stravaId: '123456789' });
  });

  test("erreur : l'état garde le message, et Réessayer relance l'envoi", async () => {
    const id = await newActivity();
    await connected();
    fakeStrava({ 'GET /api/v3/athlete/activities': () => [], 'POST /api/v3/uploads': () => ({ body: { error: 'Fichier illisible' }, withStatus: 400 }) });
    expect((await (await call('POST', `/api/activities/${id}/strava`)).json()).stravaStatus).toBe('error:Fichier illisible');
    fakeStrava({ 'GET /api/v3/athlete/activities': () => [], 'POST /api/v3/uploads': () => ({ id: 6 }), 'GET /api/v3/uploads/6': () => ({ activity_id: 777 }) });
    expect((await (await call('POST', `/api/activities/${id}/strava`)).json()).stravaStatus).toBe('sent');
  });

  test("toujours en traitement chez Strava : en attente, puis suivi à l'essai suivant", async () => {
    const id = await newActivity();
    await connected();
    fakeStrava({ 'GET /api/v3/athlete/activities': () => [], 'POST /api/v3/uploads': () => ({ id: 8 }), 'GET /api/v3/uploads/8': () => ({ id: 8 }) });
    expect(await (await call('POST', `/api/activities/${id}/strava`)).json()).toEqual({ stravaStatus: 'pending', stravaId: 'upload:8' });
    calls = [];
    fakeStrava({ 'GET /api/v3/uploads/8': () => ({ activity_id: 888 }) });
    expect(await (await call('POST', `/api/activities/${id}/strava`)).json()).toEqual({ stravaStatus: 'sent', stravaId: '888' });
    expect(calls.some((c) => c.path === '/api/v3/uploads' && c.method === 'POST')).toBe(false);
  });

  test('jeton expiré : renouvelé avant l\'appel', async () => {
    const id = await newActivity();
    await connected({ expiresAt: 1000 });
    fakeStrava({
      'POST /oauth/token': () => ({ access_token: 'AT2', refresh_token: 'RT2', expires_at: 2e9 }),
      'GET /api/v3/athlete/activities': () => [{ id: 1 }],
    });
    await call('POST', `/api/activities/${id}/strava`);
    expect(String(calls[0].body)).toContain('grant_type=refresh_token');
    expect(calls[1].auth).toBe('Bearer AT2');
  });

  test('séance sans fichier d\'origine → erreur claire', async () => {
    const id = await newActivity({ raw: false });
    await connected();
    expect((await (await call('POST', `/api/activities/${id}/strava`)).json()).stravaStatus).toMatch(/^error:pas de fichier/);
  });

  test('Strava non connecté → 409', async () => {
    const id = await newActivity();
    expect((await call('POST', `/api/activities/${id}/strava`)).status).toBe(409);
  });

  test("envoi automatique : seulement si connecté et option active", async () => {
    const id = await newActivity();
    await autoSend(env, id);
    expect(calls).toHaveLength(0);
    await connected();
    await call('PUT', '/api/settings', { json: { stravaAuto: false } });
    await autoSend(env, id);
    expect(calls).toHaveLength(0);
    await call('PUT', '/api/settings', { json: { stravaAuto: true } });
    fakeStrava({ 'GET /api/v3/athlete/activities': () => [{ id: 1 }] });
    await autoSend(env, id);
    expect((await activityRow(id)).strava_status).toBe('duplicate');
  });
});

describe('poids', () => {
  test('seule la pesée la plus récente met à jour le poids Strava', async () => {
    await connected();
    fakeStrava({ 'PUT /api/v3/athlete': () => ({}) });
    await call('POST', '/api/weights', { json: { ts: T, weightKg: 78.4, source: 'manual' } });
    await call('POST', '/api/weights', { json: { ts: T - 864e5, weightKg: 79, source: 'manual' } });
    await syncWeight(env, T - 864e5, 79);
    await syncWeight(env, T, 78.4);
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts.map((c) => c.search)).toContain('?weight=78.4');
    expect(puts.map((c) => c.search)).not.toContain('?weight=79');
  });
});

describe('envoi manuel (sans API Strava)', () => {
  test("téléchargement du fichier d'origine de la séance, avec un nom parlant", async () => {
    const id = await newActivity();
    const r = await call('GET', `/api/activities/${id}/raw`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="2026-12-05-course.fit"');
    expect(await r.text()).toBe('FITDATA');
    const list = await (await call('GET', '/api/activities')).json();
    expect(list[0].hasRaw).toBe(true);
    const none = await newActivityAt(T + 3600e3, { raw: false });
    expect((await call('GET', `/api/activities/${none}/raw`)).status).toBe(404);
  });

  test('marquer une séance comme envoyée à la main', async () => {
    const id = await newActivity();
    const r = await call('POST', `/api/activities/${id}/strava/manual`);
    expect(await r.json()).toEqual({ stravaStatus: 'manual', stravaId: null });
    expect((await activityRow(id)).strava_status).toBe('manual');
    expect((await call('POST', '/api/activities/inconnu/strava/manual')).status).toBe(404);
  });

  test("état sans identifiants d'API : non configuré", async () => {
    delete env.STRAVA_CLIENT_ID;
    expect((await (await call('GET', '/api/strava')).json()).configured).toBe(false);
  });
});

async function newActivityAt(startTs, { raw = true } = {}) {
  const fd = new FormData();
  fd.set('summary', JSON.stringify({ sport: 'running', startTs, durationS: 600, distanceM: 1000 }));
  if (raw) fd.set('raw', new File(['FITDATA'], 'course.fit'));
  return (await (await call('POST', '/api/activities', { body: fd })).json()).id;
}
