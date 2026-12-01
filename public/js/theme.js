// Thème jour / nuit : « auto » suit le réglage du téléphone, sinon choix forcé (mémorisé sur l'appareil).
export const THEME_COLORS = { light: '#F2F4F1', dark: '#0B0D10' };
const KEY = 'theme';
const CHOICES = ['auto', 'light', 'dark'];

function browserEnv() {
  return {
    storage: window.localStorage,
    root: document.documentElement,
    meta: document.querySelector('meta[name="theme-color"]'),
    matchMedia: (q) => window.matchMedia(q),
  };
}

export function getThemePref(storage = browserEnv().storage) {
  try {
    const v = storage.getItem(KEY);
    return CHOICES.includes(v) ? v : 'auto';
  } catch { return 'auto'; }
}

export function applyTheme(pref, env = browserEnv()) {
  if (pref === 'light' || pref === 'dark') env.root.setAttribute('data-theme', pref);
  else env.root.removeAttribute('data-theme');
  const dark = pref === 'dark' || (pref !== 'light' && env.matchMedia('(prefers-color-scheme: dark)').matches);
  if (env.meta) env.meta.content = dark ? THEME_COLORS.dark : THEME_COLORS.light;
}

export function setThemePref(pref, env = browserEnv()) {
  const v = CHOICES.includes(pref) ? pref : 'auto';
  try { env.storage.setItem(KEY, v); } catch { /* stockage indisponible : le choix ne sera pas retenu */ }
  applyTheme(v, env);
}

// En mode auto, la barre système suit aussi les changements jour/nuit du téléphone.
export function watchSystemTheme() {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme(getThemePref()));
}
