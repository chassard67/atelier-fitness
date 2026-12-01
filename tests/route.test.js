import { test, expect } from 'vitest';
import { routePath } from '../public/js/route.js';

const coords = (d) => [...d.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0]));

test('le tracé tient dans la vignette, marges comprises', () => {
  const pts = [[48.70, 7.80], [48.71, 7.82], [48.72, 7.81], [48.705, 7.79]];
  const d = routePath(pts, 96, 72, 8);
  expect(d.startsWith('M')).toBe(true);
  const nums = coords(d);
  const xs = nums.filter((_, i) => i % 2 === 0);
  const ys = nums.filter((_, i) => i % 2 === 1);
  expect(Math.min(...xs)).toBeGreaterThanOrEqual(8);
  expect(Math.max(...xs)).toBeLessThanOrEqual(88);
  expect(Math.min(...ys)).toBeGreaterThanOrEqual(8);
  expect(Math.max(...ys)).toBeLessThanOrEqual(64);
});

test('le nord est en haut : une latitude plus grande donne un y plus petit', () => {
  const d = routePath([[48.70, 7.80], [48.72, 7.80]], 96, 72, 8);
  const [, y1, , y2] = coords(d);
  expect(y2).toBeLessThan(y1);
});

test('les longs tracés sont allégés (au plus ~200 points)', () => {
  const pts = Array.from({ length: 5000 }, (_, i) => [48.7 + i * 1e-5, 7.8 + Math.sin(i / 50) * 1e-3]);
  expect(coords(routePath(pts, 96, 72, 8)).length / 2).toBeLessThanOrEqual(201);
});

test('sans GPS : chaîne vide', () => {
  expect(routePath([], 96, 72, 8)).toBe('');
  expect(routePath(undefined, 96, 72, 8)).toBe('');
});
