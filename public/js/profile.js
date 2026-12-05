// Âge à une date donnée à partir de la date de naissance (AAAA-MM-JJ).
export function ageAt(birthDate, when = new Date()) {
  const b = new Date(`${birthDate}T00:00:00`);
  let age = when.getFullYear() - b.getFullYear();
  const m = when.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && when.getDate() < b.getDate())) age--;
  return age;
}

export const profileComplete = (s) => Boolean(s?.profile?.heightCm && s.profile.birthDate && s.profile.sex);

// FC max : valeur saisie dans Réglages, sinon la plus haute entre 220 − âge et la FC max réellement atteinte
// en séance (les valeurs au-delà de 220, souvent des erreurs du capteur, sont ignorées).
export const fcMaxOf = (s, when = new Date(), activities = []) => {
  if (s?.fcMax) return s.fcMax;
  const formula = s?.profile?.birthDate ? 220 - ageAt(s.profile.birthDate, when) : 190;
  const seen = Math.max(0, ...activities.map((a) => a?.maxHr ?? 0).filter((h) => h <= 220));
  return Math.max(formula, seen);
};
