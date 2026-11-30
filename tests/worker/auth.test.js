import { test, expect } from 'vitest';
import { verifyAccess, AuthError } from '../../worker/auth.js';

const req = (headers = {}) => new Request('https://x.test/api/activities', { headers });

test('mode dev local (wrangler dev + .dev.vars) → accès sans jeton', async () => {
  expect(await verifyAccess(req(), { ACCESS_DISABLED: 'dev' })).toEqual({ email: 'dev@local' });
});

test('prod sans jeton → AuthError', async () => {
  await expect(verifyAccess(req(), { ACCESS_TEAM: 't', ACCESS_AUD: 'a' })).rejects.toBeInstanceOf(AuthError);
});

test('valeur inattendue de ACCESS_DISABLED → traitée comme prod', async () => {
  await expect(verifyAccess(req(), { ACCESS_DISABLED: 'yes', ACCESS_TEAM: 't', ACCESS_AUD: 'a' })).rejects.toBeInstanceOf(AuthError);
});
