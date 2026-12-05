import { test, expect } from 'vitest';
import { decideWeighing } from '../public/js/weighing.js';

const up = (over = {}) => r({ weightKg: 50, ...over }); // lecture instable : Nicolas monte
const r = (over = {}) => ({ weightKg: 78.4, impedance: null, stabilized: false, removed: false, ts: 0, clockFromPhone: false, receivedAt: 1000, ...over });

test('aucune lecture → waiting', () => {
  expect(decideWeighing([], 78, 1000).state).toBe('waiting');
});

test('lectures non stabilisées → live avec la dernière', () => {
  const d = decideWeighing([r({ weightKg: 60 }), r({ weightKg: 77.9 })], 78, 2000);
  expect(d).toEqual({ state: 'live', reading: expect.objectContaining({ weightKg: 77.9 }) });
});

test('stabilisé avec impédance → ready', () => {
  const d = decideWeighing([r(), r({ stabilized: true }), r({ stabilized: true, impedance: 480 })], 78, 2000);
  expect(d.state).toBe('ready');
  expect(d.reading.impedance).toBe(480);
});

test('stabilisé avec impédance et bit « terminé » → ready quand même', () => {
  expect(decideWeighing([up(), r({ stabilized: true, removed: true, impedance: 470 })], 78, 2000).state).toBe('ready');
});

test('stabilisé sans impédance depuis moins de 5 s → live', () => {
  expect(decideWeighing([up(), r({ stabilized: true, receivedAt: 1000 })], 78, 4000).state).toBe('live');
});

test('stabilisé sans impédance pendant 5 s → ready, impedance null', () => {
  const d = decideWeighing([up(), r({ stabilized: true, receivedAt: 1000 })], 78, 6000);
  expect(d.state).toBe('ready');
  expect(d.reading.impedance).toBeNull();
});

test('écart de 6 kg avec la dernière pesée → needsConfirm', () => {
  const d = decideWeighing([up(), r({ stabilized: true, impedance: 480, weightKg: 72 })], 78, 2000);
  expect(d.state).toBe('needsConfirm');
  expect(d.reading.weightKg).toBe(72);
});

test('écart de 4,9 kg → ready', () => {
  expect(decideWeighing([up(), r({ stabilized: true, impedance: 480, weightKg: 73.1 })], 78, 2000).state).toBe('ready');
});

test('première pesée (pas de précédente) → jamais needsConfirm', () => {
  expect(decideWeighing([up(), r({ stabilized: true, impedance: 480, weightKg: 30 })], null, 2000).state).toBe('ready');
});

import { ageAt, fcMaxOf } from '../public/js/profile.js';
test('ageAt : anniversaire pas encore passé', () => {
  expect(ageAt('1980-12-15', new Date('2026-12-01'))).toBe(45);
  expect(ageAt('1980-12-01', new Date('2026-12-01'))).toBe(46);
});
test('fcMax par défaut = 220 − âge, sinon valeur saisie', () => {
  expect(fcMaxOf({ profile: { birthDate: '1980-12-01' } }, new Date('2026-12-01'))).toBe(174);
  expect(fcMaxOf({ fcMax: 185, profile: { birthDate: '1980-12-01' } })).toBe(185);
});

test('ancienne pesée encore diffusée au démarrage du scan → ignorée', () => {
  // La balance rediffuse le résultat précédent (stable + impédance) avant que Nicolas monte dessus.
  const d = decideWeighing([r({ stabilized: true, impedance: 470, weightKg: 77 })], 78, 2000);
  expect(d.state).toBe('waiting');
});

test('pesée fraîche : lecture instable puis stable avec impédance → ready', () => {
  const d = decideWeighing([
    r({ stabilized: true, impedance: 470, weightKg: 77 }), // ancien résultat
    r({ weightKg: 40 }), r({ weightKg: 78.1 }),            // Nicolas monte
    r({ stabilized: true, impedance: 481, weightKg: 78.2 }),
  ], 78, 2000);
  expect(d.state).toBe('ready');
  expect(d.reading.impedance).toBe(481);
});

test("fcMax : sans valeur saisie, la plus haute FC vraiment atteinte en séance l'emporte sur 220 − âge", () => {
  const s = { profile: { birthDate: '1980-12-01' } };
  const when = new Date('2026-12-01');
  expect(fcMaxOf(s, when, [{ maxHr: 180 }, { maxHr: 171 }])).toBe(180);
  expect(fcMaxOf(s, when, [{ maxHr: 160 }])).toBe(174); // jamais en dessous de la formule
  expect(fcMaxOf(s, when, [{ maxHr: 240 }, { maxHr: 182 }])).toBe(182); // valeur aberrante du capteur ignorée
  expect(fcMaxOf({ ...s, fcMax: 178 }, when, [{ maxHr: 190 }])).toBe(178); // la valeur saisie prime
});
