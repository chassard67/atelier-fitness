// Statistiques calculées dans le navigateur à partir des listes renvoyées par l'API.

const pad = (n) => String(n).padStart(2, '0');
const ymd = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const km = (m) => m / 1000;
const runs = (activities) => activities.filter((a) => a.sport === 'running');

export function totals(activities, { sport } = {}) {
  const list = sport ? activities.filter((a) => a.sport === sport) : activities;
  const byYear = {};
  const byMonth = {};
  let allKm = 0;
  for (const a of list) {
    const d = new Date(a.startTs);
    const y = d.getFullYear();
    const m = `${y}-${pad(d.getMonth() + 1)}`;
    allKm += km(a.distanceM);
    byYear[y] = (byYear[y] ?? 0) + km(a.distanceM);
    byMonth[m] = (byMonth[m] ?? 0) + km(a.distanceM);
  }
  return { allKm, byYear, byMonth };
}

// Objectifs en course à pied (sport mis en avant par l'appli).
export function goalProgress(activities, goals = {}, now = new Date()) {
  const t = totals(activities, { sport: 'running' });
  const progress = (doneKm, targetKm) => ({
    doneKm: Math.round(doneKm * 10) / 10,
    targetKm: targetKm ?? null,
    pct: targetKm ? Math.round((doneKm / targetKm) * 100) : null,
  });
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  return {
    month: progress(t.byMonth[month] ?? 0, goals.monthKm),
    year: progress(t.byYear[now.getFullYear()] ?? 0, goals.yearKm),
  };
}

export function records(activities) {
  const r = runs(activities);
  const best = (key, cmp) => r.filter((a) => a[key] != null)
    .reduce((acc, a) => (!acc || cmp(a[key], acc.value) ? { activityId: a.id, value: a[key], date: a.startTs } : acc), null);
  return {
    best5k: best('best5kS', (a, b) => a < b),
    best10k: best('best10kS', (a, b) => a < b),
    best21k: best('best21kS', (a, b) => a < b),
    longest: best('distanceM', (a, b) => a > b),
  };
}

export function paceSeries(activities) {
  return runs(activities)
    .filter((a) => a.distanceM >= 3000)
    .sort((a, b) => a.startTs - b.startTs)
    .map((a) => ({ date: a.startTs, paceSecPerKm: Math.round(a.durationS / km(a.distanceM)) }));
}

export function weightSeries(weights, windowDays = 7) {
  const win = windowDays * 86_400_000;
  const sorted = [...weights].sort((a, b) => a.ts - b.ts);
  return sorted.map((w, i) => {
    const inWin = sorted.slice(0, i + 1).filter((x) => w.ts - x.ts < win);
    const avg = inWin.reduce((s, x) => s + x.weightKg, 0) / inWin.length;
    return { ts: w.ts, weightKg: w.weightKg, avgKg: Math.round(avg * 100) / 100, fatPct: w.fatPct ?? null };
  });
}

export function calendar(activities, year) {
  const map = new Map();
  for (const a of activities) {
    if (new Date(a.startTs).getFullYear() !== year) continue;
    const k = ymd(a.startTs);
    map.set(k, (map.get(k) ?? 0) + km(a.distanceM));
  }
  return map;
}

const MAX_GAP_S = 60; // au-delà, on considère une pause

// hrSamples : [tSec, hr] ; renvoie les secondes passées dans chaque zone (50/60/70/80/90 % de fcMax).
export function hrZones(hrSamples, fcMax) {
  const zones = [0, 0, 0, 0, 0];
  for (let i = 0; i < hrSamples.length; i++) {
    const [t, hr] = hrSamples[i];
    const next = hrSamples[i + 1];
    const prev = hrSamples[i - 1];
    const dt = next ? next[0] - t : prev ? t - prev[0] : 0;
    if (dt <= 0 || dt > MAX_GAP_S) continue;
    const pct = hr / fcMax;
    if (pct < 0.5) continue;
    zones[Math.min(4, Math.floor((pct - 0.5) * 10))] += dt;
  }
  return zones;
}

export function formatPace(secPerKm) {
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${pad(s % 60)}/km`;
}

export function formatDuration(totalS) {
  const s = Math.round(totalS);
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
