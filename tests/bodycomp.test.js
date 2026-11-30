import { describe, test, expect } from 'vitest';
import { miScale, computeBodyComposition } from '../public/js/bodycomp.js';

// Vecteurs de régression repris de MiScaleLibTest.kt (openScale).
const VECTORS = [
  { sex: 'M', age: 30, heightCm: 180, weight: 80, imp: 500,
    bmi: 24.691359, bodyFat: 23.315107, bone: 3.1254203, lbm: 58.222496, musclePct: 40.977253, waterPct: 52.605835, visceralFat: 13.359997 },
  { sex: 'F', age: 28, heightCm: 165, weight: 60, imp: 520,
    bmi: 22.038567, bodyFat: 30.361998, bone: 2.4865808, lbm: 39.29622, musclePct: 40.181103, waterPct: 49.72153, visceralFat: -36.555004 },
  { sex: 'M', age: 45, heightCm: 175, weight: 95, imp: 430,
    bmi: 31.020409, bodyFat: 32.41778, bone: 3.2726917, lbm: 60.93042, musclePct: 36.096416, waterPct: 48.2537, visceralFat: 24.462498 },
];

describe('miScale (port MiScaleLib)', () => {
  for (const v of VECTORS) {
    test(`régression ${v.sex} ${v.age} ans ${v.heightCm} cm ${v.weight} kg imp ${v.imp}`, () => {
      const lib = miScale({ sex: v.sex, age: v.age, heightCm: v.heightCm });
      expect(lib.bmi(v.weight)).toBeCloseTo(v.bmi, 3);
      expect(lib.bodyFat(v.weight, v.imp)).toBeCloseTo(v.bodyFat, 2);
      expect(lib.boneMass(v.weight, v.imp)).toBeCloseTo(v.bone, 2);
      expect(lib.lbm(v.weight, v.imp)).toBeCloseTo(v.lbm, 2);
      expect(lib.musclePct(v.weight, v.imp)).toBeCloseTo(v.musclePct, 2);
      expect(lib.water(v.weight, v.imp)).toBeCloseTo(v.waterPct, 2);
      expect(lib.visceralFat(v.weight)).toBeCloseTo(v.visceralFat, 2);
    });
  }
  test('muscle borné à 60 %', () => {
    expect(miScale({ sex: 'M', age: 20, heightCm: 190 }).musclePct(40, 50)).toBeCloseTo(60, 3);
  });
});

describe('computeBodyComposition', () => {
  test('sans impédance → IMC seul', () => {
    expect(computeBodyComposition({ weightKg: 80, impedance: null, heightCm: 180, age: 40, sex: 'M' }))
      .toEqual({ bmi: expect.closeTo(24.69, 2) });
  });

  test('avec impédance → tous les champs, muscle en kg', () => {
    const r = computeBodyComposition({ weightKg: 80, impedance: 500, heightCm: 180, age: 30, sex: 'M' });
    expect(r.fatPct).toBeCloseTo(23.32, 1);
    expect(r.waterPct).toBeCloseTo(52.61, 1);
    expect(r.muscleKg).toBeCloseTo(80 * 0.40977, 1);
    expect(r.boneKg).toBeCloseTo(3.13, 1);
    expect(r.lbmKg).toBeCloseTo(58.22, 1);
    expect(r.visceralFat).toBeCloseTo(13.36, 1);
    // Mifflin-St Jeor homme : 10×80 + 6,25×180 − 5×30 + 5 = 1780
    expect(r.bmrKcal).toBe(1780);
  });

  test('graisse viscérale bornée entre 1 et 59', () => {
    const r = computeBodyComposition({ weightKg: 60, impedance: 520, heightCm: 165, age: 28, sex: 'F' });
    expect(r.visceralFat).toBe(1);
  });

  test('valeurs plausibles sur un profil courant', () => {
    const r = computeBodyComposition({ weightKg: 78.4, impedance: 480, heightCm: 178, age: 45, sex: 'M' });
    expect(r.fatPct).toBeGreaterThan(5); expect(r.fatPct).toBeLessThan(50);
  });
});
