import { test, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));

test('le manifeste est demandé avec les identifiants (sinon Cloudflare Access le bloque)', () => {
  expect(html).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials">/);
});

test('nom de l\'appli = Atelier Fitness, icônes 192 et 512 + version adaptative, partage de fichiers', () => {
  expect(manifest.name).toBe('Atelier Fitness');
  expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose ?? 'any'}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  for (const i of manifest.icons) expect(existsSync(new URL(`../public${i.src}`, import.meta.url))).toBe(true);
  expect(manifest.share_target.action).toBe('/share');
});

test('couleurs : écran de lancement Android vert (enchaîne avec l\'animation), barre système sombre (plus de bleu)', () => {
  expect(manifest.background_color).toBe('#C6F432');
  expect(manifest.theme_color).toBe('#0B0D10');
  expect(JSON.stringify(manifest)).not.toMatch(/1f6feb/i);
});

test("écran d'entrée : coureur animé, passable d'un toucher, sans animation si l'utilisateur la refuse", () => {
  expect(html).toMatch(/id="splash"/);
  expect(html).toMatch(/Touche l'écran pour passer/);
  expect(html).toMatch(/@keyframes/);
  expect(html).toMatch(/prefers-reduced-motion/);
  expect(app).toMatch(/splash/);
});

test("animation d'entrée désactivable : lue avant le premier affichage, réglable dans Réglages", () => {
  const head = html.slice(0, html.indexOf('</head>'));
  expect(head).toMatch(/localStorage\.getItem\('splash'\)/);
  expect(html).toMatch(/\.no-splash #splash/);
  const reglages = readFileSync(new URL('../public/js/ui/reglages.js', import.meta.url), 'utf8');
  expect(reglages).toMatch(/splash/);
});
