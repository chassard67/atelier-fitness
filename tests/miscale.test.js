import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMiScaleAdvert } from '../public/js/miscale.js';
import { hasFixture, fixture, hex } from './helpers.js';

// Construit une annonce de 13 octets au format XMTZC02HM.
function bytes({ ctrl0 = 0x02, ctrl1 = 0b0010_0010, year = 2026, month = 12, day = 1,
  h = 7, mi = 30, s = 0, impedance = 480, raw = 15680 } = {}) {
  return Uint8Array.from([ctrl0, ctrl1, year & 0xff, year >> 8, month, day, h, mi, s,
    impedance & 0xff, impedance >> 8, raw & 0xff, raw >> 8]);
}
const NOW = new Date(2026, 11, 1, 7, 31, 0); // 1er déc. 2026 07:31 heure locale

describe('parseMiScaleAdvert', () => {
  test('décode une pesée stabilisée avec impédance', () => {
    const r = parseMiScaleAdvert(bytes(), NOW);
    expect(r.weightKg).toBeCloseTo(78.4, 2);
    expect(r.stabilized).toBe(true);
    expect(r.removed).toBe(false);
    expect(r.impedance).toBe(480);
    expect(r.ts).toBe(new Date(2026, 11, 1, 7, 30, 0).getTime());
    expect(r.clockFromPhone).toBe(false);
  });

  test('pesée sans impédance → impedance null', () => {
    const r = parseMiScaleAdvert(bytes({ ctrl1: 0b0010_0000, impedance: 0 }), NOW);
    expect(r.impedance).toBeNull();
    expect(r.stabilized).toBe(true);
  });

  test('impédance hors plage (≥ 3000) → null', () => {
    expect(parseMiScaleAdvert(bytes({ impedance: 65534 }), NOW).impedance).toBeNull();
  });

  test('poids en cours de stabilisation → stabilized false', () => {
    expect(parseMiScaleAdvert(bytes({ ctrl1: 0x00 }), NOW).stabilized).toBe(false);
  });

  test('pesée terminée (bit 7) → removed true', () => {
    expect(parseMiScaleAdvert(bytes({ ctrl1: 0b1010_0010 }), NOW).removed).toBe(true);
  });

  test('date invalide → heure du téléphone', () => {
    const r = parseMiScaleAdvert(bytes({ ctrl1: 0b0110_0010, year: 2000 }), NOW);
    expect(r.ts).toBe(NOW.getTime());
    expect(r.clockFromPhone).toBe(true);
  });

  test('écart > 10 min avec le téléphone → heure du téléphone', () => {
    const r = parseMiScaleAdvert(bytes({ h: 5 }), NOW);
    expect(r.ts).toBe(NOW.getTime());
    expect(r.clockFromPhone).toBe(true);
  });

  test('unité livres convertie en kg', () => {
    const r = parseMiScaleAdvert(bytes({ ctrl0: 0x03, raw: 17600 }), NOW);
    expect(r.weightKg).toBeCloseTo(79.83, 2);
  });

  test('annonce trop courte → erreur', () => {
    expect(() => parseMiScaleAdvert(new Uint8Array(5), NOW)).toThrow();
  });

  test.skipIf(!hasFixture('scale-adverts.txt'))('fixtures réelles : au moins une pesée stable avec impédance', () => {
    const rows = readFileSync(fixture('scale-adverts.txt'), 'utf8').trim().split('\n')
      .map((l) => l.split('\t')).map(([iso, h]) => parseMiScaleAdvert(hex(h), new Date(iso)));
    const good = rows.filter((r) => r.stabilized && r.impedance);
    expect(good.length).toBeGreaterThan(0);
    for (const r of good) { expect(r.weightKg).toBeGreaterThan(20); expect(r.weightKg).toBeLessThan(200); }
  });
});
