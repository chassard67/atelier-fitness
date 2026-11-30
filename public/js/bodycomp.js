// Composition corporelle à partir du poids et de l'impédance (balance Mi Body Composition).
// Formules portées de MiScaleLib.kt d'openScale (GPL-3.0, github.com/oliexdev/openScale),
// mêmes noms et même ordre de calcul pour pouvoir comparer. Calculs en flottants 32 bits
// (Math.fround) comme l'original Kotlin.

const f = Math.fround;

export function miScale({ sex, age, heightCm }) {
  const male = sex === 'M' ? 1 : 0;
  const height = f(heightCm);

  const lbmCoefficient = (weight, impedance) => {
    let lbm = f(f(f(height * 9.058) / 100) * f(height / 100));
    lbm = f(lbm + f(f(weight * 0.32) + 12.226));
    lbm = f(lbm - f(impedance * 0.0068));
    lbm = f(lbm - f(age * 0.0542));
    return lbm;
  };

  const bmi = (weight) => f(weight / f(f(f(height * height) / 100) / 100));

  const bodyFat = (weight, impedance) => {
    let lbmSub = 0.8;
    if (!male && age <= 49) lbmSub = 9.25;
    else if (!male && age > 49) lbmSub = 7.25;

    const coeffLbm = lbmCoefficient(weight, impedance);
    let coeff = 1.0;
    if (male && weight < 61) coeff = 0.98;
    else if (!male && weight > 60) { coeff = 0.96; if (height > 160) coeff = f(coeff * 1.03); }
    else if (!male && weight < 50) { coeff = 1.02; if (height > 160) coeff = f(coeff * 1.03); }

    let fat = f(f(1 - f(f(f(coeffLbm - lbmSub) * f(coeff)) / weight)) * 100);
    if (fat > 63) fat = 75;
    return fat;
  };

  const boneMass = (weight, impedance) => {
    const base = male ? 0.18016894 : 0.245691014;
    let bone = f(f(base - f(lbmCoefficient(weight, impedance) * 0.05158)) * -1);
    bone = bone > 2.2 ? f(bone + 0.1) : f(bone - 0.1);
    if (!male && bone > 5.1) bone = 8;
    else if (male && bone > 5.2) bone = 8;
    return bone;
  };

  const lbm = (weight, impedance) => {
    let v = f(f(weight - f(f(bodyFat(weight, impedance) * 0.01) * weight)) - boneMass(weight, impedance));
    if (!male && v >= 84) v = 120;
    else if (male && v >= 93.5) v = 120;
    return v;
  };

  // Masse musculaire squelettique en % du poids (Janssen et al.), bornée 10–60 %.
  const musclePct = (weight, impedance) => {
    if (weight <= 0) return 0;
    let smmKg;
    if (impedance > 0) {
      const h2OverR = f(f(height * height) / impedance);
      smmKg = f(f(f(f(0.401 * h2OverR) + f(3.825 * male)) - f(0.071 * age)) + 5.102);
    } else {
      smmKg = f(lbm(weight, impedance) * (male ? 0.52 : 0.46));
    }
    const pct = f(f(smmKg / weight) * 100);
    return Math.min(60, Math.max(10, pct));
  };

  const water = (weight, impedance) => {
    const w = f(f(100 - bodyFat(weight, impedance)) * 0.7);
    return f((w < 50 ? 1.02 : 0.98) * w);
  };

  const visceralFat = (weight) => {
    if (!male) {
      if (weight > f(f(13 - f(height * 0.5)) * -1)) {
        const subsub = f(f(f(height * 1.45) + f(f(height * 0.1158) * height)) - 120);
        const sub = f(f(weight * 500) / subsub);
        return f(f(sub - 6) + f(age * 0.07));
      }
      const sub = f(f(0.691 + f(height * -0.0024)) + f(height * -0.0024));
      return f(f(f(f(f(height * 0.027) - f(sub * weight)) * -1) + f(age * 0.07)) - age);
    }
    if (height < f(weight * 1.6)) {
      const sub = f(f(f(height * 0.4) - f(height * f(height * 0.0826))) * -1);
      return f(f(f(f(weight * 305) / f(sub + 48)) - 2.9) + f(age * 0.15));
    }
    const sub = f(0.765 + f(height * -0.0015));
    return f(f(f(f(f(height * 0.143) - f(weight * sub)) * -1) + f(age * 0.15)) - 5);
  };

  return { bmi, bodyFat, boneMass, lbm, musclePct, water, visceralFat };
}

const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

// Métabolisme de base : Mifflin-St Jeor (MiScaleLib n'en fournit pas).
const bmr = ({ weightKg, heightCm, age, sex }) =>
  Math.round(10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'M' ? 5 : -161));

export function computeBodyComposition({ weightKg, impedance, heightCm, age, sex }) {
  const lib = miScale({ sex, age, heightCm });
  const result = { bmi: round(lib.bmi(weightKg), 2) };
  if (impedance == null) return result;

  return {
    ...result,
    fatPct: round(lib.bodyFat(weightKg, impedance)),
    waterPct: round(lib.water(weightKg, impedance)),
    muscleKg: round((lib.musclePct(weightKg, impedance) * weightKg) / 100),
    boneKg: round(lib.boneMass(weightKg, impedance), 2),
    lbmKg: round(lib.lbm(weightKg, impedance)),
    visceralFat: round(Math.min(59, Math.max(1, lib.visceralFat(weightKg)))),
    bmrKcal: bmr({ weightKg, heightCm, age, sex }),
  };
}
