import { verifyAccess, AuthError } from './auth.js';
import { json, notFound } from './http.js';
import { createActivity, listActivities, getActivity } from './activities.js';
import { createWeight, listWeights } from './weights.js';
import { getSettings, putSettings } from './settings.js';

async function api(request, env, path) {
  const m = request.method;
  if (path === '/api/activities' && m === 'POST') return createActivity(request, env);
  if (path === '/api/activities' && m === 'GET') return listActivities(env);
  const one = /^\/api\/activities\/([\w-]+)$/.exec(path);
  if (one && m === 'GET') return getActivity(env, one[1]);
  if (path === '/api/weights' && m === 'POST') return createWeight(request, env);
  if (path === '/api/weights' && m === 'GET') return listWeights(env);
  if (path === '/api/settings' && m === 'GET') return getSettings(env);
  if (path === '/api/settings' && m === 'PUT') return putSettings(request, env);
  return notFound();
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      await verifyAccess(request, env);
    } catch (e) {
      if (e instanceof AuthError) return json({ error: 'unauthorized' }, 401);
      throw e;
    }
    return api(request, env, pathname);
  },
};
