import { describe, test, expect } from 'vitest';
import { kindOf } from '../public/js/ui/icons.js';

describe('catégorie de séance (filtre de la liste)', () => {
  test('course : extérieur, tapis ou pente ; rando, vélo, autre', () => {
    expect(kindOf({ sport: 'running', runType: 'outdoor' })).toBe('outdoor');
    expect(kindOf({ sport: 'running', runType: 'treadmill' })).toBe('treadmill');
    expect(kindOf({ sport: 'running', runType: 'incline' })).toBe('incline');
    expect(kindOf({ sport: 'walking' })).toBe('walking');
    expect(kindOf({ sport: 'cycling' })).toBe('cycling');
    expect(kindOf({ sport: 'swimming' })).toBe('other');
  });
});
