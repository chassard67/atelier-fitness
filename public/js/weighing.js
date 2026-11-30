// Décide quand une pesée est terminée à partir des annonces reçues de la balance.
const NO_IMPEDANCE_WAIT_MS = 5000;
const CONFIRM_DELTA_KG = 5;

// readings : lectures de parseMiScaleAdvert enrichies de receivedAt (ms, heure du téléphone).
export function decideWeighing(readings, lastWeightKg, now) {
  if (!readings.length) return { state: 'waiting', reading: null };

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
