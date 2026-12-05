import { json, badRequest } from './http.js';

export async function getSettings(env) {
  // Les clés en « _ » (jetons Strava…) restent côté serveur.
  const { results } = await env.DB.prepare("SELECT key, value FROM settings WHERE key NOT LIKE '\\_%' ESCAPE '\\'").all();
  return json(Object.fromEntries(results.map((r) => [r.key, JSON.parse(r.value)])));
}

export async function putSettings(request, env) {
  let patch;
  try { patch = await request.json(); } catch { return badRequest('JSON attendu'); }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return badRequest('objet attendu');
  const stmt = env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const entries = Object.entries(patch);
  if (entries.some(([k]) => k.startsWith('_'))) return badRequest('réglage réservé');
  if (entries.length) await env.DB.batch(entries.map(([k, v]) => stmt.bind(k, JSON.stringify(v))));
  return getSettings(env);
}
