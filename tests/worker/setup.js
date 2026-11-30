import { beforeEach } from 'vitest';
import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

beforeEach(async () => {
  await env.DB.batch(['activities', 'weights', 'daily', 'settings'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  const { objects } = await env.FILES.list();
  if (objects.length) await env.FILES.delete(objects.map((o) => o.key));
});
