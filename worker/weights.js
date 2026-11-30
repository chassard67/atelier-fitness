import { json, badRequest, isNum, optNum } from './http.js';

const FIELDS = [
  ['bmi', 'bmi'], ['fatPct', 'fat_pct'], ['waterPct', 'water_pct'], ['muscleKg', 'muscle_kg'],
  ['boneKg', 'bone_kg'], ['visceralFat', 'visceral_fat'], ['bmrKcal', 'bmr_kcal'],
];
const SOURCES = ['scale', 'manual', 'history'];

export async function createWeight(request, env) {
  let w;
  try { w = await request.json(); } catch { return badRequest('JSON attendu'); }
  const ok = w && isNum(w.ts) && isNum(w.weightKg) && w.weightKg >= 10 && w.weightKg <= 300
    && (w.impedance == null || (Number.isInteger(w.impedance) && w.impedance > 0))
    && SOURCES.includes(w.source) && FIELDS.every(([k]) => optNum(w[k]));
  if (!ok) return badRequest('pesée invalide');

  const res = await env.DB.prepare(`INSERT OR IGNORE INTO weights
    (ts, weight_kg, impedance, ${FIELDS.map(([, c]) => c).join(', ')}, source, created_at)
    VALUES (?, ?, ?, ${FIELDS.map(() => '?').join(', ')}, ?, ?)`)
    .bind(w.ts, w.weightKg, w.impedance ?? null, ...FIELDS.map(([k]) => w[k] ?? null), w.source, Date.now())
    .run();
  return res.meta.changes ? json({ ts: w.ts }, 201) : json({ status: 'duplicate', ts: w.ts });
}

export async function listWeights(env) {
  const { results } = await env.DB.prepare('SELECT * FROM weights ORDER BY ts').all();
  return json(results.map((r) => ({
    ts: r.ts, weightKg: r.weight_kg, impedance: r.impedance, source: r.source,
    ...Object.fromEntries(FIELDS.map(([k, c]) => [k, r[c]])),
  })));
}
