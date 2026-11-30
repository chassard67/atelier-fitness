// Décodage des annonces Bluetooth de la balance Mi Body Composition Scale (XMTZC02HM).
// Données de service 0x181B, 13 octets :
//   b[0]   contrôle 0 (bit 0 = livres)
//   b[1]   contrôle 1 (bit 7 = pesée terminée, bit 6 = date invalide,
//                      bit 5 = stabilisé, bit 1 = impédance présente)
//   b[2-3] année (LE), b[4] mois, b[5] jour, b[6] h, b[7] min, b[8] s
//   b[9-10] impédance (LE), b[11-12] poids brut (LE)
// À confirmer avec tests/fixtures/scale-adverts.txt : la fixture fait foi.

const LB_TO_KG = 0.45359237;
const MAX_CLOCK_DRIFT_MS = 10 * 60 * 1000;

const bit = (byte, n) => (byte & (1 << n)) !== 0;

export function parseMiScaleAdvert(bytes, phoneNow) {
  if (!bytes || bytes.length < 13) {
    throw new Error(`Annonce balance trop courte (${bytes?.length ?? 0} octets)`);
  }
  const [c0, c1] = bytes;
  const u16 = (i) => bytes[i] | (bytes[i + 1] << 8);

  const raw = u16(11);
  const weightKg = bit(c0, 0) ? (raw / 100) * LB_TO_KG : raw / 200;

  const imp = u16(9);
  const impedance = bit(c1, 1) && imp > 0 && imp < 3000 ? imp : null;

  const scaleTs = new Date(u16(2), bytes[4] - 1, bytes[5], bytes[6], bytes[7], bytes[8]).getTime();
  const phoneTs = phoneNow.getTime();
  const clockFromPhone = bit(c1, 6) || !Number.isFinite(scaleTs)
    || Math.abs(scaleTs - phoneTs) > MAX_CLOCK_DRIFT_MS;

  return {
    weightKg: Math.round(weightKg * 100) / 100,
    impedance,
    stabilized: bit(c1, 5),
    removed: bit(c1, 7),
    ts: clockFromPhone ? phoneTs : scaleTs,
    clockFromPhone,
  };
}
