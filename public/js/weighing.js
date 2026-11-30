// Décide quand une pesée est terminée à partir des annonces reçues de la balance.
const NO_IMPEDANCE_WAIT_MS = 5000;
const CONFIRM_DELTA_KG = 5;

// readings : lectures de parseMiScaleAdvert enrichies de receivedAt (ms, heure du téléphone).
// Une pesée n'est retenue qu'après une lecture instable : la balance rediffuse un moment
// le résultat précédent, qu'il ne faut pas prendre pour la pesée en cours.
export function decideWeighing(allReadings, lastWeightKg, now) {
  const start = allReadings.findIndex((x) => !x.stabilized);
  if (start === -1) return { state: 'waiting', reading: null };
  const readings = allReadings.slice(start);

  let final = readings.find((x) => x.stabilized && x.impedance != null);
  if (!final) {
    const firstStable = readings.find((x) => x.stabilized);
    if (firstStable && now - firstStable.receivedAt >= NO_IMPEDANCE_WAIT_MS) {
      const lastStable = readings.filter((x) => x.stabilized).at(-1);
      final = { ...lastStable, impedance: null };
    }
  }
  if (!final) return { state: 'live', reading: readings.at(-1) };

  const suspicious = lastWeightKg != null && Math.abs(final.weightKg - lastWeightKg) > CONFIRM_DELTA_KG;
  return { state: suspicious ? 'needsConfirm' : 'ready', reading: final };
}
