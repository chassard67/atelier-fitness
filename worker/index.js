import { verifyAccess, AuthError } from './auth.js';
import { json, notFound } from './http.js';
import { createActivity, listActivities, getActivity, patchActivity } from './activities.js';
import { createWeight, listWeights } from './weights.js';
import { getSettings, putSettings } from './settings.js';
import * as strava from './strava.js';

// Lance une tâche après la réponse (envoi Strava) sans faire attendre le téléphone.
const later = (ctx, p) => (ctx?.waitUntil ? ctx.waitUntil(p) : p);

async function api(request, env, path, ctx) {
  const m = request.method;
  if (path === '/api/activities' && m === 'POST') {
    const res = await createActivity(request, env);
    // Envoi auto vers Strava : jamais pour l'historique (déjà sur Strava, statut « manual »), sendActivity l'ignore.
    if (res.status === 201) later(ctx, res.clone().json().then(({ id }) => strava.autoSend(env, id)));
    return res;
  }
  const toStrava = /^\/api\/activities\/([\w-]+)\/strava$/.exec(path);
  if (toStrava && m === 'POST') return strava.sendActivityRoute(env, toStrava[1]);
  const manual = /^\/api\/activities\/([\w-]+)\/strava\/manual$/.exec(path);
  if (manual && m === 'POST') return strava.markManual(env, manual[1]);
  const raw = /^\/api\/activities\/([\w-]+)\/raw$/.exec(path);
  if (raw && m === 'GET') return strava.downloadRaw(env, raw[1]);
  if (path === '/api/strava' && m === 'GET') return strava.status(env);
  if (path === '/api/strava/connect' && m === 'GET') return strava.connect(request, env);
  if (path === '/api/strava/callback' && m === 'GET') return strava.callback(request, env);
  if (path === '/api/strava/disconnect' && m === 'POST') return strava.disconnect(env);
  if (path === '/api/activities' && m === 'GET') return listActivities(env);
  const one = /^\/api\/activities\/([\w-]+)$/.exec(path);
  if (one && m === 'GET') return getActivity(env, one[1]);
  if (one && m === 'PATCH') return patchActivity(request, env, one[1]);
  if (path === '/api/weights' && m === 'POST') {
    const body = await request.clone().json().catch(() => null);
    const res = await createWeight(request, env);
    if (res.status === 201) later(ctx, strava.syncWeight(env, body.ts, body.weightKg));
    return res;
  }
  if (path === '/api/weights' && m === 'GET') return listWeights(env);
  if (path === '/api/settings' && m === 'GET') return getSettings(env);
  if (path === '/api/settings' && m === 'PUT') return putSettings(request, env);
  return notFound();
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      await verifyAccess(request, env);
    } catch (e) {
      if (e instanceof AuthError) return json({ error: 'unauthorized' }, 401);
      throw e;
    }
    return api(request, env, pathname, ctx);
  },
};
