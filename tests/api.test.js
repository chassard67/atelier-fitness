import 'fake-indexeddb/auto';
import { describe, test, expect, beforeEach } from 'vitest';
import { addPending, listPending, removePending, flushPending, ApiError } from '../public/js/api.js';
import { UnsupportedFileError } from '../public/js/activity.js';

const f = (name, content = 'x') => new File([content], name);
const parsed = { summary: { sport: 'running', startTs: 1, durationS: 60, distanceM: 200 }, splits: [], track: [], hrSamples: [] };
const okParse = async () => parsed;

beforeEach(async () => { for (const p of await listPending()) await removePending(p.id); });

test('addPending puis listPending conserve nom et contenu', async () => {
  await addPending(f('a.fit', 'abc'));
  const [p] = await listPending();
  expect(p.name).toBe('a.fit');
  expect(new TextDecoder().decode(p.bytes)).toBe('abc');
  expect(typeof p.receivedAt).toBe('number');
});

describe('flushPending', () => {
  test('garde le fichier en attente si l\'API échoue', async () => {
    await addPending(f('a.fit'));
    const r = await flushPending(okParse, async () => { throw new TypeError('Failed to fetch'); });
    expect(r.failed).toBe(1);
    expect(await listPending()).toHaveLength(1);
  });

  test('session Access expirée (401) → gardé', async () => {
    await addPending(f('a.fit'));
    const r = await flushPending(okParse, async () => { throw new ApiError(401, 'unauthorized'); });
    expect(r.failed).toBe(1);
    expect(await listPending()).toHaveLength(1);
  });

  test('retire un fichier rejeté et le compte', async () => {
    await addPending(f('photo.jpg'));
    const r = await flushPending(async () => { throw new UnsupportedFileError('non reconnu'); }, async () => ({}));
    expect(r.rejected).toBe(1);
    expect(r.messages[0]).toMatch(/photo\.jpg.*non reconnu/);
    expect(await listPending()).toHaveLength(0);
  });

  test('refus du serveur (400) → retiré, compté rejeté', async () => {
    await addPending(f('a.fit'));
    const r = await flushPending(okParse, async () => { throw new ApiError(400, 'résumé invalide'); });
    expect(r.rejected).toBe(1);
    expect(await listPending()).toHaveLength(0);
  });

  test('doublon → retiré, compté', async () => {
    await addPending(f('a.fit'));
    const r = await flushPending(okParse, async () => ({ status: 'duplicate', id: 'x' }));
    expect(r).toMatchObject({ duplicates: 1, sent: 0 });
    expect(await listPending()).toHaveLength(0);
  });

  test('succès → retiré, compté envoyé ; le fichier brut est transmis', async () => {
    await addPending(f('a.fit', 'RAW'));
    let rawSeen;
    const r = await flushPending(okParse, async (p, raw) => { rawSeen = await raw.text(); return { status: 'created', id: 'y' }; });
    expect(r.sent).toBe(1);
    expect(rawSeen).toBe('RAW');
    expect(await listPending()).toHaveLength(0);
  });
});

describe('reprise automatique', () => {
  test('onlyRetries ignore les fichiers jamais tentés', async () => {
    await addPending(f('nouveau.fit'));
    const r = await flushPending(okParse, async () => ({ status: 'created' }), { onlyRetries: true });
    expect(r.sent).toBe(0);
    expect(await listPending()).toHaveLength(1);
  });

  test('onlyRetries renvoie un fichier dont l\'envoi a déjà échoué', async () => {
    await addPending(f('a.fit'));
    await flushPending(okParse, async () => { throw new TypeError('Failed to fetch'); });
    const r = await flushPending(okParse, async () => ({ status: 'created' }), { onlyRetries: true });
    expect(r.sent).toBe(1);
    expect(await listPending()).toHaveLength(0);
  });
});

test('deux flushPending simultanés n\'envoient le fichier qu\'une fois', async () => {
  await addPending(f('a.fit'));
  let uploads = 0;
  const slowUpload = async () => { uploads++; await new Promise((res) => setTimeout(res, 20)); return { status: 'created' }; };
  await Promise.all([flushPending(okParse, slowUpload), flushPending(okParse, slowUpload)]);
  expect(uploads).toBe(1);
});
