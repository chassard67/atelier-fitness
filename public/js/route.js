// Mini-tracé GPS pour les vignettes : points [lat, lon] → chemin SVG (nord en haut, proportions conservées).
export function routePath(points, w, h, pad = 8) {
  if (!points?.length) return '';
  const step = Math.max(1, Math.ceil(points.length / 200));
  const pts = points.filter((_, i) => i % step === 0);
  const lats = pts.map((p) => p[0]);
  const lons = pts.map((p) => p[1]);
  const minLat = Math.min(...lats); const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons); const maxLon = Math.max(...lons);
  const kx = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180)); // longitude resserrée selon la latitude
  const spanX = (maxLon - minLon) * kx || 1e-9;
  const spanY = (maxLat - minLat) || 1e-9;
  const scale = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY);
  const offX = (w - spanX * scale) / 2;
  const offY = (h - spanY * scale) / 2;
  return pts.map(([lat, lon], i) => {
    const x = offX + (lon - minLon) * kx * scale;
    const y = offY + (maxLat - lat) * scale;
    return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join('');
}
