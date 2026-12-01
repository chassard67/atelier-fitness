import { test, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { getThemePref, setThemePref, applyTheme, THEME_COLORS } from '../public/js/theme.js';

function fakeEnv({ dark = false } = {}) {
  const store = new Map();
  const attrs = new Map();
  const meta = { content: '' };
  return {
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    root: { setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k), attrs },
    meta,
    matchMedia: () => ({ matches: dark }),
  };
}

let env;
beforeEach(() => { env = fakeEnv(); });

test('par défaut le thème suit le téléphone', () => {
  expect(getThemePref(env.storage)).toBe('auto');
});

test('une valeur inconnue en mémoire revient à auto', () => {
  env.storage.setItem('theme', 'violet');
  expect(getThemePref(env.storage)).toBe('auto');
});

test('jour et nuit forcés posent data-theme ; auto le retire', () => {
  setThemePref('dark', env);
  expect(env.root.attrs.get('data-theme')).toBe('dark');
  expect(getThemePref(env.storage)).toBe('dark');
  setThemePref('light', env);
  expect(env.root.attrs.get('data-theme')).toBe('light');
  setThemePref('auto', env);
  expect(env.root.attrs.has('data-theme')).toBe(false);
});

test('la couleur de la barre système suit le thème effectif', () => {
  applyTheme('auto', { ...env, matchMedia: () => ({ matches: true }) });
  expect(env.meta.content).toBe(THEME_COLORS.dark);
  applyTheme('auto', env);
  expect(env.meta.content).toBe(THEME_COLORS.light);
  applyTheme('dark', env);
  expect(env.meta.content).toBe(THEME_COLORS.dark);
});

test('la page applique le thème choisi avant le premier affichage (pas de flash)', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  expect(head).toMatch(/localStorage\.getItem\('theme'\)/);
  expect(html).toMatch(/prefers-color-scheme: dark/);
});
