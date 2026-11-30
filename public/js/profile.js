// Âge à une date donnée à partir de la date de naissance (AAAA-MM-JJ).
export function ageAt(birthDate, when = new Date()) {
  const b = new Date(`${birthDate}T00:00:00`);
  let age = when.getFullYear() - b.getFullYear();
  const m = when.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && when.getDate() < b.getDate())) age--;
  return age;
}

export const profileComplete = (s) => Boolean(s?.profile?.heightCm && s.profile.birthDate && s.profile.sex);

export const fcMaxOf = (s, when = new Date()) => s?.fcMax ?? (s?.profile?.birthDate ? 220 - ageAt(s.profile.birthDate, when) : 190);
