// Icônes de l'appli. Silhouettes d'activité, chrono, compteur, cœur, montagne et repère : Tabler Icons
// (licence MIT, voir /vendor/LICENSE-tabler-icons.txt). Rond orange « sur Strava » : dessin maison.
const svg = (inner, { size = 24, cls = '', vb = '0 0 24 24', label } = {}) =>
  `<svg class="${cls}" width="${size}" height="${size}" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${label ? `role="img" aria-label="${label}"><title>${label}</title>` : 'aria-hidden="true">'}${inner}</svg>`;

const RUN = '<path d="M11.007 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M4 17l5 1l.75 -1.5"/><path d="M15 21v-4l-4 -3l1 -6"/><path d="M7 12v-3l5 -1l3 3l3 1"/>';
const TREAD = '<path d="M9 4a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M3 14l4 1l.5 -.5"/><path d="M12 18v-3l-3 -2.923l.75 -5.077"/><path d="M6 10v-2l4 -1l2.5 2.5l2.5 .5"/><path d="M21 22a1 1 0 0 0 -1 -1h-16a1 1 0 0 0 -1 1"/><path d="M18 21l1 -11l2 -1"/>';
const TREK = '<path d="M10 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M7 21l2 -4"/><path d="M13 21v-4l-3 -3l1 -6l3 4l3 2"/><path d="M10 14l-1.827 -1.218a2 2 0 0 1 -.831 -2.15l.28 -1.117a2 2 0 0 1 1.939 -1.515h1.439l4 1l3 -2"/><path d="M17 12v9"/><path d="M16 20h2"/>';
const TREAD_BASE = '<path d="M21 22a1 1 0 0 0 -1 -1h-16a1 1 0 0 0 -1 1"/><path d="M18 21l1 -11l2 -1"/>';
const WALK = '<path d="M11 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M7 21l3 -4"/><path d="M16 21l-2 -4l-3 -3l1 -6"/><path d="M6 12l2 -3l4 -1l3 3l3 1"/>';
// Soleil (dessin maison) ajouté au coureur pour la course en extérieur.
const SUN = '<g class="sun" stroke-width="1.5"><circle cx="4" cy="4" r="2.4"/><path d="M7.70 4.00L8.60 4.00"/><path d="M6.62 6.62L7.25 7.25"/><path d="M4.00 7.70L4.00 8.60"/><path d="M1.38 6.62L0.75 7.25"/><path d="M0.30 4.00L-0.60 4.00"/><path d="M1.38 1.38L0.75 0.75"/><path d="M4.00 0.30L4.00 -0.60"/><path d="M6.62 1.38L7.25 0.75"/></g>';
const BIKE = '<path d="M2 18a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M16 18a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M12 19v-4l-3 -3l5 -4l2 3h3"/><path d="M13.007 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/>';
const ACTIVITY = '<path d="M3 12h4l3 8l4 -16l3 8h4"/>';

// Icône du type d'activité (pastille de gauche).
export function typeIcon(a) {
  if (a.sport === 'running') {
    // Pente : on y marche → silhouette qui marche, droite, sur un tapis incliné.
    if (a.runType === 'incline') return svg(`<g transform="rotate(-22 3 22)">${TREAD_BASE}</g><g transform="translate(-1 2.2) scale(.76)">${WALK}</g>`, { vb: '-3 -2 28 28' });
    if (a.runType === 'treadmill') return svg(TREAD);
    if (a.runType === 'outdoor') return svg(`<g transform="translate(3 3) scale(.82)">${RUN}</g>${SUN}`);
    return svg(RUN);
  }
  if (a.sport === 'walking') return svg(TREK);
  if (a.sport === 'cycling') return svg(BIKE);
  return svg(ACTIVITY);
}

export const ICON = {
  time: svg('<path d="M5 13a7 7 0 1 0 14 0a7 7 0 0 0 -14 0"/><path d="M14.5 10.5l-2.5 2.5"/><path d="M17 8l1 -1"/><path d="M14 3h-4"/>', { size: 15, cls: 'mi' }),
  pace: svg('<path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M13.41 10.59l2.59 -2.59"/><path d="M7 12a5 5 0 0 1 5 -5"/>', { size: 15, cls: 'mi' }),
  dplus: svg('<path d="M2 21h15l-5.8 -12.3a2 2 0 0 0 -3.6 0z"/><path d="M19.5 3v6M16.5 6h6"/>', { size: 15, cls: 'mi' }),
  heart: '<svg class="mi heart" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.979 3.074a6 6 0 0 1 4.988 1.425l.037 .033l.034 -.03a6 6 0 0 1 4.733 -1.44l.246 .036a6 6 0 0 1 3.364 10.008l-.18 .185l-.048 .041l-7.45 7.379a1 1 0 0 1 -1.313 .082l-.094 -.082l-7.493 -7.422a6 6 0 0 1 3.176 -10.215z"/></svg>',
  gps: svg('<path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0"/>', { size: 19, cls: 'gps-ico', label: 'Extérieur (GPS)' }),
  strava: '<svg class="strava-ico" width="19" height="19" viewBox="0 0 24 24" role="img" aria-label="Sur Strava"><title>Sur Strava</title><circle cx="12" cy="12" r="11"/><path d="M12 17V8M8 11.5 12 7.5l4 4"/></svg>',
  stravaOff: '<svg class="strava-ico off" width="19" height="19" viewBox="0 0 24 24" role="img" aria-label="Pas encore sur Strava"><title>Pas encore sur Strava</title><circle cx="12" cy="12" r="10"/><path d="M12 17V8M8 11.5 12 7.5l4 4"/></svg>',
};
