// Pont Strava : connexion OAuth, envoi des séances (fichier d'origine) et mise à jour du poids.
// Les jetons restent côté Worker (réglage « _strava », jamais renvoyé au navigateur).
import { json, notFound } from './http.js';

const STRAVA = 'https://www.strava.com';
const API = `${STRAVA}/api/v3`;
const SCOPES = 'read,activity:read_all,activity:write,profile:write';
const DUP_WINDOW_S = 120;
const TOKENS_KEY = '_strava';
const STATE_KEY = '_strava_state';

export const deps = { fetch: (...a) => fetch(...a), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

async function readSetting(env, key) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? JSON.parse(row.value) : null;
}
async function writeSetting(env, key, value) {
  if (value == null) return env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
  return env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, JSON.stringify(value)).run();
}

const configured = (env) => Boolean(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET);
const redirectUri = (request) => `${new URL(request.url).origin}/api/strava/callback`;

async function tokenRequest(env, params) {
  const res = await deps.fetch(`${STRAVA}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }),
  });
  if (!res.ok) throw new Error(`Strava a refusé le jeton (${res.status})`);
  return res.json();
}

// Jeton d'accès valide (renouvelé automatiquement s'il expire dans moins d'une minute).
async function accessToken(env) {
  const t = await readSetting(env, TOKENS_KEY);
  if (!t) return null;
  if (t.expiresAt * 1000 > Date.now() + 60_000) return t.accessToken;
  const r = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: t.refreshToken });
  await writeSetting(env, TOKENS_KEY, { ...t, accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: r.expires_at });
  return r.access_token;
}

async function stravaApi(env, path, init = {}) {
  const token = await accessToken(env);
  if (!token) throw new Error('Strava non connecté');
  const res = await deps.fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

export async function status(env) {
  const t = await readSetting(env, TOKENS_KEY);
  const auto = await readSetting(env, 'stravaAuto');
  return json({ configured: configured(env), connected: Boolean(t), athlete: t?.athlete ?? null, auto: auto !== false });
}

export async function connect(request, env) {
  if (!configured(env)) return json({ error: 'strava_not_configured' }, 503);
  const state = crypto.randomUUID();
  await writeSetting(env, STATE_KEY, { state, at: Date.now() });
  const u = new URL(`${STRAVA}/oauth/authorize`);
  u.search = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID, redirect_uri: redirectUri(request), response_type: 'code',
    approval_prompt: 'auto', scope: SCOPES, state,
  });
  return Response.redirect(u.toString(), 302);
}

export async function callback(request, env) {
  const url = new URL(request.url);
  const back = (result) => Response.redirect(`${url.origin}/#reglages?strava=${result}`, 302);
  const saved = await readSetting(env, STATE_KEY);
  await writeSetting(env, STATE_KEY, null);
  if (!saved || saved.state !== url.searchParams.get('state') || Date.now() - saved.at > 15 * 60_000) return back('erreur');
  if (url.searchParams.get('error')) return back('refus');
  const granted = (url.searchParams.get('scope') ?? '').split(',');
  if (!granted.includes('activity:write')) return back('droits');
  try {
    const r = await tokenRequest(env, { grant_type: 'authorization_code', code: url.searchParams.get('code') ?? '' });
    const a = r.athlete ?? {};
    await writeSetting(env, TOKENS_KEY, {
      accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: r.expires_at,
      athlete: { id: a.id ?? null, name: [a.firstname, a.lastname].filter(Boolean).join(' ') || null },
      scopes: granted,
    });
    return back('ok');
  } catch {
    return back('erreur');
  }
}

export async function disconnect(env) {
  const t = await readSetting(env, TOKENS_KEY);
  if (t) {
    await deps.fetch(`${STRAVA}/oauth/deauthorize`, { method: 'POST', body: new URLSearchParams({ access_token: t.accessToken }) }).catch(() => {});
    await writeSetting(env, TOKENS_KEY, null);
  }
  return status(env);
}

async function setActivityStatus(env, id, st, stravaId = null, error = null) {
  await env.DB.prepare('UPDATE activities SET strava_status = ?, strava_id = ? WHERE id = ?')
    .bind(error ? `${st}:${error}`.slice(0, 300) : st, stravaId, id).run();
}

const dupIdFromError = (msg) => /duplicate of .*?(\d{5,})/i.exec(msg ?? '')?.[1] ?? null;

// Suit un envoi en cours chez Strava (traitement asynchrone du fichier).
async function followUpload(env, id, uploadId) {
  for (let i = 0; i < 5; i++) {
    const r = await stravaApi(env, `/uploads/${uploadId}`);
    const u = r.body;
    if (u.activity_id) { await setActivityStatus(env, id, 'sent', String(u.activity_id)); return; }
    if (u.error) {
      const dup = dupIdFromError(u.error);
      if (dup) await setActivityStatus(env, id, 'duplicate', dup);
      else await setActivityStatus(env, id, 'error', null, u.error);
      return;
    }
    if (i < 4) await deps.sleep(1500);
  }
  await setActivityStatus(env, id, 'pending', `upload:${uploadId}`);
}

// Envoie une séance sur Strava. Ne lève pas d'exception : l'état est noté sur la séance.
export async function sendActivity(env, id) {
  const row = await env.DB.prepare('SELECT * FROM activities WHERE id = ?').bind(id).first();
  if (!row) return;
  try {
    if (['sent', 'duplicate', 'manual'].includes(row.strava_status)) return; // déjà sur Strava
    if (row.strava_status === 'pending' && row.strava_id?.startsWith('upload:')) {
      await followUpload(env, id, row.strava_id.slice(7));
      return;
    }
    if (!row.raw_key) { await setActivityStatus(env, id, 'error', null, "pas de fichier d'origine à envoyer"); return; }

    // Filet anti-doublon : une activité Strava démarre-t-elle déjà à cette heure (± 2 min) ?
    const start = Math.floor(row.start_ts / 1000);
    const near = await stravaApi(env, `/athlete/activities?after=${start - DUP_WINDOW_S}&before=${start + DUP_WINDOW_S}&per_page=5`);
    if (!near.ok) throw new Error(`lecture des activités Strava impossible (${near.status})`);
    if (Array.isArray(near.body) && near.body.length) { await setActivityStatus(env, id, 'duplicate', String(near.body[0].id)); return; }

    const obj = await env.FILES.get(row.raw_key);
    if (!obj) { await setActivityStatus(env, id, 'error', null, 'fichier introuvable'); return; }
    const ext = row.raw_key.endsWith('.gpx') ? 'gpx' : 'fit';
    const fd = new FormData();
    fd.set('file', new File([await obj.arrayBuffer()], `seance.${ext}`));
    fd.set('data_type', ext);
    fd.set('external_id', `atelier-fitness-${id}`);
    const up = await stravaApi(env, '/uploads', { method: 'POST', body: fd });
    if (!up.ok || !up.body.id) {
      const dup = dupIdFromError(up.body.error);
      if (dup) await setActivityStatus(env, id, 'duplicate', dup);
      else await setActivityStatus(env, id, 'error', null, up.body.error ?? up.body.message ?? `envoi refusé (${up.status})`);
      return;
    }
    await followUpload(env, id, up.body.id);
  } catch (e) {
    await setActivityStatus(env, id, 'error', null, e.message);
  }
}

export async function sendActivityRoute(env, id) {
  const exists = await env.DB.prepare('SELECT 1 FROM activities WHERE id = ?').bind(id).first();
  if (!exists) return notFound();
  if (!(await readSetting(env, TOKENS_KEY))) return json({ error: 'strava_not_connected' }, 409);
  await sendActivity(env, id);
  const row = await env.DB.prepare('SELECT strava_status, strava_id FROM activities WHERE id = ?').bind(id).first();
  return json({ stravaStatus: row.strava_status, stravaId: row.strava_id });
}

// Après une nouvelle séance partagée : envoi automatique si Strava est connecté et l'option active.
export async function autoSend(env, id) {
  if (!(await readSetting(env, TOKENS_KEY))) return;
  if ((await readSetting(env, 'stravaAuto')) === false) return;
  await sendActivity(env, id);
}

// Après une nouvelle pesée : met à jour le poids du profil Strava si c'est la plus récente.
export async function syncWeight(env, ts, weightKg) {
  if (!(await readSetting(env, TOKENS_KEY))) return;
  const latest = await env.DB.prepare('SELECT MAX(ts) AS ts FROM weights').first();
  if (latest?.ts !== ts) return;
  await stravaApi(env, `/athlete?weight=${encodeURIComponent(weightKg)}`, { method: 'PUT' }).catch(() => {});
}

// --- Envoi manuel (sans API) : téléchargement du fichier d'origine, puis marquage « envoyée à la main ».
const FILE_LABEL = { running: 'course', cycling: 'velo', walking: 'marche', other: 'seance' };

export async function downloadRaw(env, id) {
  const row = await env.DB.prepare('SELECT sport, start_ts, raw_key FROM activities WHERE id = ?').bind(id).first();
  const obj = row?.raw_key ? await env.FILES.get(row.raw_key) : null;
  if (!obj) return notFound();
  const ext = row.raw_key.endsWith('.gpx') ? 'gpx' : 'fit';
  const name = `${new Date(row.start_ts).toISOString().slice(0, 10)}-${FILE_LABEL[row.sport] ?? 'seance'}.${ext}`;
  return new Response(obj.body, {
    headers: { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${name}"` },
  });
}

export async function markManual(env, id) {
  const res = await env.DB.prepare("UPDATE activities SET strava_status = 'manual', strava_id = NULL WHERE id = ?").bind(id).run();
  if (!res.meta.changes) return notFound();
  return json({ stravaStatus: 'manual', stravaId: null });
}
