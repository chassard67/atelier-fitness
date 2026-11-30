import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));

test('le manifeste est demandé avec les identifiants (sinon Cloudflare Access le bloque)', () => {
  expect(html).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials">/);
});

test('nom de l\'appli = Atelier Fitness, icônes 192 et 512, partage de fichiers', () => {
  expect(manifest.name).toBe('Atelier Fitness');
  expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512']);
  expect(manifest.share_target.action).toBe('/share');
});
