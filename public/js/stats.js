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

// Allure saisie (« 5:24 », « 5'24 », « 5:24/km » ou minutes décimales « 5.5 ») → secondes par km.
export function parsePace(text) {
  const t = String(text ?? '').trim().replace(/\/km$/i, '').replace(/[’'"]/g, ':').replace(',', '.');
  let m = /^(\d{1,2}):(\d{1,2})$/.exec(t);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  m = /^\d{1,2}(\.\d+)?$/.exec(t);
  return m ? Math.round(Number(t) * 60) || null : null;
}

// Durée saisie (« 46:31 » ou « 1:02:03 ») → secondes.
export function parseDuration(text) {
  const parts = String(text ?? '').trim().split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  const [h, m, s] = parts.length === 3 ? parts.map(Number) : [0, ...parts.map(Number)];
  if (m > 59 || s > 59) return null;
  return h * 3600 + m * 60 + s || null;
}

// Plages de FC [min, max] en bpm pour Z1…Z5 (50/60/70/80/90 % de la FC max), cohérentes avec hrZones.
export function zoneRanges(fcMax) {
  return [0.5, 0.6, 0.7, 0.8, 0.9].map((p, i, all) => [Math.ceil(p * fcMax), i < 4 ? Math.ceil(all[i + 1] * fcMax) - 1 : fcMax]);
}

// Petit graphe de rythme : une barre par km, plus haute quand c'est plus rapide, allure écrite dessus.
export function paceBarsSvg(splits, w, h) {
  if (!splits?.length) return '';
  const paces = splits.map((s) => s.durationS);
  const fast = Math.min(...paces); const slow = Math.max(...paces);
  const gap = 4; const label = 14;
  const bw = (w - gap * (splits.length - 1)) / splits.length;
  const bars = splits.map((s, i) => {
    const ratio = slow === fast ? 1 : 0.35 + 0.65 * ((slow - s.durationS) / (slow - fast));
    const bh = Math.round((h - label) * ratio * 10) / 10;
    const x = Math.round(i * (bw + gap) * 10) / 10;
    const txt = formatPace(s.durationS).replace('/km', '');
    return `<g><title>Km ${s.km} : ${txt}/km</title><rect x="${x}" y="${(h - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh}" rx="3"${s.durationS === fast ? ' class="best"' : ''}/>`
      + (bw >= 26 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(h - bh - 4).toFixed(1)}" text-anchor="middle">${txt}</text>` : '') + '</g>';
  });
  return `<svg class="pacebars" viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block" role="img" aria-label="Allure par kilomètre">${bars.join('')}</svg>`;
}

// État d'un objectif sur une période [start, end[ : atteint, manqué (période finie), en cours, ou pas d'objectif.
export function periodGoal({ doneKm, targetKm, start, end, now = new Date() }) {
  const done = Math.round(doneKm * 10) / 10;
  if (!targetKm) return { status: 'none', doneKm: done, targetKm: null, pct: null };
  const pct = Math.round((doneKm / targetKm) * 100);
  const missingKm = Math.max(0, Math.round((targetKm - doneKm) * 10) / 10);
  const base = { doneKm: done, targetKm, pct, missingKm };
  if (doneKm >= targetKm) return { ...base, status: 'reached' };
  if (now >= end) return { ...base, status: 'missed' };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysLeft = Math.max(1, Math.round((end - today) / 864e5));
  return { ...base, status: now < start ? 'future' : 'ongoing', daysLeft };
}

// Régularité d'une année : une case par jour, colonne = semaine (lundi → dimanche de haut en bas).
export function yearGrid(activities, year, { sports = ['running'] } = {}) {
  const byDay = new Map();
  for (const a of activities.filter((x) => sports.includes(x.sport))) {
    if (new Date(a.startTs).getFullYear() !== year) continue;
    const k = ymd(a.startTs);
    byDay.set(k, (byDay.get(k) ?? 0) + km(a.distanceM));
  }
  const start = new Date(year, 0, 1);
  const offset = (start.getDay() + 6) % 7;
  const cells = [];
  const monthCols = [];
  for (let d = new Date(start), i = 0; d.getFullYear() === year; d.setDate(d.getDate() + 1), i++) {
    const pos = i + offset;
    const cell = { date: ymd(d.getTime()), col: Math.floor(pos / 7), row: pos % 7, km: Math.round((byDay.get(ymd(d.getTime())) ?? 0) * 10) / 10 };
    if (d.getDate() === 1) monthCols[d.getMonth()] = cell.col;
    cells.push(cell);
  }
  return { cells, cols: cells.at(-1).col + 1, monthCols };
}

// Calendrier d'un mois : semaines de 7 cases (lundi d'abord), null hors du mois.
export function monthGrid(activities, year, month, { sports = ['running'] } = {}) {
  const byDay = new Map();
  for (const a of activities.filter((x) => sports.includes(x.sport))) {
    const d = new Date(a.startTs);
    if (d.getFullYear() !== year || d.getMonth() !== month) continue;
    const cur = byDay.get(d.getDate()) ?? { km: 0, runs: 0 };
    byDay.set(d.getDate(), { km: cur.km + km(a.distanceM), runs: cur.runs + 1 });
  }
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: (first.getDay() + 6) % 7 }, () => null);
  for (let day = 1; day <= days; day++) {
    const v = byDay.get(day);
    cells.push({ day, km: v ? Math.round(v.km * 10) / 10 : 0, runs: v?.runs ?? 0 });
  }
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

// Sorties de `sessionKm` km qu'il faut encore pour finir l'objectif du mois, avec au plus
// une sortie tous les 2 jours (un jour de repos entre deux). Plusieurs séances le même jour = un jour couru.
// status : done (atteint), ok (de la marge), tight (aucune marge), late (impossible à 5 km par sortie).
export function runPlan({ missingKm, runTimes, end, now = new Date(), sessionKm = 5 }) {
  const DAY = 864e5;
  const dayOf = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const today = dayOf(now);
  const lastDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  const needed = missingKm > 0 ? Math.ceil(Math.round(missingKm * 10) / 10 / sessionKm) : 0;
  const past = runTimes.filter((t) => t <= now.getTime());
  const lastRun = past.length ? dayOf(Math.max(...past)) : null;
  let next = today;
  if (lastRun) {
    const afterRest = new Date(lastRun.getFullYear(), lastRun.getMonth(), lastRun.getDate() + 2);
    if (afterRest > next) next = afterRest;
  }
  const possible = next > lastDay ? 0 : Math.floor(Math.round((lastDay - next) / DAY) / 2) + 1;
  let status = 'ok';
  if (!needed) status = 'done';
  else if (needed > possible) status = 'late';
  else if (needed === possible) status = 'tight';
  const kmPerRun = possible ? Math.round((missingKm / possible) * 10) / 10 : null;
  return { needed, possible, next, status, kmPerRun, sessionKm };
}
