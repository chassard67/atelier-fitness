import { createRemoteJWKSet, jwtVerify } from 'jose';

export class AuthError extends Error {}

let jwks;
let jwksTeam;

// Vérifie le jeton posé par Cloudflare Access devant l'appli.
// En test (ACCESS_DISABLED === 'test'), l'en-tête x-test-user remplace le jeton.
// En développement local (`wrangler dev` lit .dev.vars, jamais déployé), ACCESS_DISABLED === 'dev' ouvre l'accès.
export async function verifyAccess(request, env) {
  if (env.ACCESS_DISABLED === 'dev') return { email: 'dev@local' };
  if (env.ACCESS_DISABLED === 'test') {
    const email = request.headers.get('x-test-user');
    if (!email) throw new AuthError('missing test user');
    return { email };
  }
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) throw new AuthError('missing Access token');
  if (!jwks || jwksTeam !== env.ACCESS_TEAM) {
    jwks = createRemoteJWKSet(new URL(`https://${env.ACCESS_TEAM}.cloudflareaccess.com/cdn-cgi/access/certs`));
    jwksTeam = env.ACCESS_TEAM;
  }
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `https://${env.ACCESS_TEAM}.cloudflareaccess.com`,
      audience: env.ACCESS_AUD,
    });
    return { email: payload.email };
  } catch {
    throw new AuthError('invalid Access token');
  }
}
