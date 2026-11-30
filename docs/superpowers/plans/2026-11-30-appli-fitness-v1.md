# Appli fitness — plan de développement v1 (socle, balance, séances, tableau de bord)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une PWA hébergée sur Cloudflare qui lit la balance Mi Body Composition (XMTZC02HM) en Bluetooth, reçoit les séances partagées depuis Gadgetbridge, les stocke, et affiche dernières courses, objectifs et historique.

**Architecture :** un seul Worker Cloudflare sert à la fois les fichiers statiques (`public/`, Workers Static Assets) et l'API `/api/*`, protégé par Cloudflare Access. Les fichiers (FIT/GPX) et les annonces Bluetooth sont décodés **dans le navigateur** par des modules ES testés en Node ; le Worker ne fait que valider, dédoublonner et stocker (D1 pour les données, R2 pour les fichiers bruts et les tracés).

**Tech Stack :** Cloudflare Workers + Static Assets, D1, R2, Access ; `wrangler` ; `jose` (vérification du jeton Access) ; front en HTML + modules ES sans framework ni build ; `fit-file-parser` (lecture FIT), Leaflet + OpenStreetMap (carte), Chart.js (graphiques), vendorisés dans `public/vendor/` ; tests avec Vitest (modules front en environnement Node, Worker avec `@cloudflare/vitest-pool-workers`).

**Spec :** `docs/superpowers/specs/2026-11-30-appli-fitness-design.md`

**Hors de ce plan (plans suivants) :**
- **Plan 2 — Strava** : OAuth, envoi auto des séances partagées, filet anti-doublon ±2 min, mise à jour du poids, états envoyé/erreur/ignoré + « Réessayer ».
- **Plan 3 — Historique** : import Zepp (CSV), export Strava, base Gadgetbridge (pas, FC au repos, sommeil), import par lots depuis PC avec reprise, tracés simplifiés.
Ce plan prépare leurs points d'accroche (colonnes `source`, `strava_status`, table `daily`), sans les implémenter.

## Global Constraints

- Hébergement 100 % Cloudflare, offre gratuite (R2 10 Go, D1 5 Go).
- Téléphone Android, Chrome, PWA installée.
- Balance : API Web Bluetooth Scanning, nécessite `chrome://flags/#enable-experimental-web-platform-features` ; saisie manuelle toujours possible.
- Cloudflare Access devant l'appli **et** l'API ; seul l'e-mail de Nicolas est autorisé.
- Pas de framework front, pas d'étape de build : `public/index.html` + modules ES servis tels quels. *(Choix de Claude : on s'écarte du « fichier HTML unique » habituel pour que les mêmes modules soient testables en Node. À valider par Nicolas.)*
- Interface en français ; unités : km, min/km, kg, bpm.
- Dédoublonnage : séance = même `sport` et `start_ts` à ± 60 s ; pesée = même `ts`.
- Pesée valide = « stabilisé » + impédance ; sinon poids seul, marqué `impedance = NULL`.
- Pesée à plus de 5 kg de la précédente → confirmation demandée avant enregistrement.
- Impédance brute toujours conservée à côté des valeurs calculées.
- Fichiers bruts des séances partagées conservés dans R2.
- Tous les sports sont stockés ; l'interface met la course en avant.

## Review Focus

1. **Fichier partagé non reconnu** (ZIP, image, FIT corrompu) → message clair à l'écran Import, rien n'est envoyé au Worker. *(Tâche 4 : test `rejette un fichier inconnu`.)*
2. **Partage sans réseau** (en forêt, en avion) → le fichier reste en attente dans le téléphone et est envoyé à la prochaine ouverture avec réseau. *(Tâche 7 : test `garde le fichier en attente si l'API échoue`.)*
3. **Pesée sans impédance** (chaussettes, pieds secs) → poids seul enregistré et affiché « composition indisponible », pas de masse grasse à 0. *(Tâche 2 et Tâche 8.)*
4. **Horloge de la balance fausse** (après un changement de piles, date en 2000) → si la date est marquée invalide ou s'écarte de plus de 10 min de l'heure du téléphone, on prend l'heure du téléphone. *(Tâche 2 : test `date invalide → heure du téléphone`.)*
5. **Séance sans GPS** (tapis, salle) → importée sans carte, avec la distance et la FC de la montre, et comptée dans les totaux. *(Tâche 4 : test sur la fixture `sans-gps.fit`.)*

---

## Structure des fichiers

```
appli-fitness/
├─ wrangler.toml              # Worker + assets + D1 + R2
├─ package.json               # scripts: test, test:worker, dev, deploy
├─ vitest.config.js           # tests des modules front (Node)
├─ migrations/0001_init.sql   # schéma D1
├─ worker/
│  ├─ index.js                # routage /api/* ; le reste → assets
│  ├─ auth.js                 # vérification jeton Cloudflare Access
│  ├─ activities.js           # handlers séances
│  ├─ weights.js              # handlers pesées
│  ├─ settings.js             # handlers réglages
│  └─ vitest.config.js        # tests Worker (pool workers)
├─ public/
│  ├─ index.html              # coquille + écrans
│  ├─ manifest.webmanifest    # PWA + share_target
│  ├─ sw.js                   # service worker (réception du partage, cache)
│  ├─ scale-test.html         # page de test balance (tâche 1, gardée pour diagnostic)
│  ├─ js/
│  │  ├─ miscale.js           # décodage annonce BLE balance
│  │  ├─ bodycomp.js          # calcul composition corporelle
│  │  ├─ activity.js          # décodage FIT/GPX → résumé, tracé, tours, records
│  │  ├─ stats.js             # totaux, objectifs, records, séries
│  │  ├─ api.js               # client /api + file d'attente hors ligne
│  │  ├─ scale.js             # scan Bluetooth (navigateur uniquement)
│  │  └─ ui/                  # un module par écran : courses.js, objectifs.js,
│  │                          #   historique.js, peser.js, import.js, reglages.js
│  └─ vendor/                 # fit-file-parser, leaflet, chart.js (ESM)
└─ tests/
   ├─ fixtures/               # annonces balance (hex), avec-gps.fit, sans-gps.fit, *.gpx
   ├─ miscale.test.js
   ├─ bodycomp.test.js
   ├─ activity.test.js
   ├─ stats.test.js
   ├─ api.test.js
   └─ worker/*.test.js
```

---

### Task 1 : Socle du projet + tests sur le vrai matériel

C'est la porte d'entrée du chantier : si la balance n'est pas captée sur le téléphone de Nicolas, on s'arrête et on revient à la conception (repli openScale).

**Files :**
- Create : `package.json`, `wrangler.toml`, `worker/index.js` (renvoie 404 JSON sur `/api/*`, le reste aux assets), `public/scale-test.html`, `tests/fixtures/README.md`

**Interfaces :**
- Produces : projet déployable par `npm run deploy` ; fixtures dans `tests/fixtures/` :
  - `scale-adverts.txt` : une ligne par annonce, `<horodatage téléphone ISO>\t<hex des données de service 0x181B>` ;
  - `avec-gps.fit`, `sans-gps.fit` (et `avec-gps.gpx` si Gadgetbridge le propose), partagés depuis Gadgetbridge pour la GTS.

- [ ] **Step 1 : créer `package.json`** (type `module`, scripts `test` = `vitest run`, `test:worker` = `vitest run -c worker/vitest.config.js`, `dev` = `wrangler dev`, `deploy` = `wrangler deploy`) et `wrangler.toml` (`name = "appli-fitness"`, `main = "worker/index.js"`, `[assets] directory = "public"`, `not_found_handling = "single-page-application"`, `run_worker_first = ["/api/*"]`).
- [ ] **Step 2 : écrire `public/scale-test.html`** : bouton « Scanner » → `navigator.bluetooth.requestLEScan({ filters: [{ services: [0x181b] }] })` ; à chaque événement `advertisementreceived`, afficher et accumuler `<ISO>\t<hex>` des `serviceData` de `0000181b-0000-1000-8000-00805f9b34fb` ; bouton « Copier tout ». Si `requestLEScan` est absent, afficher : « Active chrome://flags/#enable-experimental-web-platform-features puis relance Chrome. » Si aucune annonce n'arrive en 30 s avec le filtre service, proposer un second bouton qui scanne avec `filters: [{ name: 'MIBCS' }]`.
- [ ] **Step 3 : déployer** (`npx wrangler login` par Nicolas, puis `npm run deploy`). Résultat attendu : `https://appli-fitness.<compte>.workers.dev/scale-test.html` s'ouvre.
- [ ] **Step 4 : test balance par Nicolas** : activer le flag, ouvrir la page, scanner, se peser deux fois (une pieds nus, une en chaussettes), copier les lignes dans `tests/fixtures/scale-adverts.txt` en notant pour chaque pesée le poids affiché par la balance.
  Résultat attendu : au moins une ligne dont l'octet 1 a le bit 5 et le bit 1 à 1 (stabilisé + impédance). **Si aucune annonce n'arrive avec aucun des deux filtres : arrêter et revenir à Nicolas.**
- [ ] **Step 5 : séances par Nicolas** : dans Gadgetbridge, ouvrir une sortie avec GPS puis une séance sans GPS → Partager → « fichier FIT » (et GPX si proposé), envoyer les fichiers, les déposer dans `tests/fixtures/`. Noter dans `tests/fixtures/README.md` ce que Gadgetbridge affiche pour chacune (distance, durée, FC moyenne).
- [ ] **Step 6 : commit**

```bash
git add . && git commit -m "chore: socle Worker + page de test balance + fixtures matériel"
```

---

### Task 2 : Décodage des annonces de la balance

**Files :**
- Create : `public/js/miscale.js`, `tests/miscale.test.js`, `vitest.config.js` (environnement `node`, `include: ['tests/*.test.js']`)

**Interfaces :**
- Consumes : `tests/fixtures/scale-adverts.txt` (tâche 1)
- Produces :
  `parseMiScaleAdvert(bytes: Uint8Array, phoneNow: Date) → { weightKg: number, impedance: number|null, stabilized: boolean, removed: boolean, ts: number /* ms epoch */, clockFromPhone: boolean }`

Format (13 octets, à confirmer avec les fixtures) : `b[0]` contrôle 0 (bit 0 = livres), `b[1]` contrôle 1 (bit 7 = pesée terminée/retirée, bit 6 = date invalide, bit 5 = stabilisé, bit 1 = impédance présente), `b[2..3]` année LE, `b[4]` mois, `b[5]` jour, `b[6]` h, `b[7]` min, `b[8]` s, `b[9..10]` impédance LE, `b[11..12]` poids LE. Poids : `/200` en kg, `/100` puis × 0,45359237 si livres. Impédance retenue seulement si bit 1 et `0 < valeur < 3000`. L'heure de la balance est lue comme heure locale du téléphone.

- [ ] **Step 1 : tests qui échouent**

```js
// tests/miscale.test.js
test('décode une pesée stabilisée avec impédance (fixture)', () => {
  // ligne choisie dans scale-adverts.txt où Nicolas a noté le poids affiché
  const r = parseMiScaleAdvert(hex(L1), new Date(ISO1));
  expect(r.weightKg).toBeCloseTo(POIDS_NOTE_1, 1);
  expect(r.stabilized).toBe(true);
  expect(r.impedance).toBeGreaterThan(0);
});
test('pesée sans impédance → impedance null', () => { /* ligne chaussettes */ expect(r.impedance).toBeNull(); });
test('poids en cours de stabilisation → stabilized false', () => { /* octet1 = 0x00 */ });
test('date invalide → heure du téléphone', () => {
  const now = new Date('2026-12-01T07:30:00');
  const r = parseMiScaleAdvert(bytes({ ctrl1: 0b0110_0010, year: 2000 }), now);
  expect(r.ts).toBe(now.getTime()); expect(r.clockFromPhone).toBe(true);
});
test('écart > 10 min avec le téléphone → heure du téléphone', () => { /* année ok, heure décalée de 2 h */ });
test('unité livres convertie en kg', () => { /* ctrl0 bit0, poids brut 17600 → 79,83 kg */ });
```
(`hex()` et `bytes()` sont des petits utilitaires du fichier de test.)

- [ ] **Step 2 : `npx vitest run tests/miscale.test.js`** → FAIL (`parseMiScaleAdvert` introuvable).
- [ ] **Step 3 : implémenter `parseMiScaleAdvert`** dans `public/js/miscale.js` selon le format ci-dessus. Si une fixture contredit le format, la fixture fait foi : corriger le format et noter l'écart en commentaire.
- [ ] **Step 4 : `npx vitest run tests/miscale.test.js`** → PASS.
- [ ] **Step 5 : commit** `feat: décodage des annonces Mi Body Composition`

---

### Task 3 : Calcul de la composition corporelle

**Files :**
- Create : `public/js/bodycomp.js`, `tests/bodycomp.test.js`

**Interfaces :**
- Produces :
  `computeBodyComposition({ weightKg, impedance, heightCm, age, sex /* 'M'|'F' */ }) → { bmi, fatPct, waterPct, muscleKg, boneKg, visceralFat, bmrKcal, lbmKg }`
  Si `impedance` est `null` : `{ bmi }` seul, les autres champs absents.

Approche : porter `MiScaleLib.java` d'openScale (`github.com/oliexdev/openScale`, dossier `core/bluetooth/lib`) : `getBMI`, `getLBM`, `getBodyFat`, `getWater`, `getMuscle`, `getBoneMass`, `getVisceralFat`, `getBMR`. Garder les noms et l'ordre des calculs pour pouvoir comparer.

- [ ] **Step 1 : tests qui échouent** : reprendre les vecteurs de `MiScaleLibTest` d'openScale (mêmes entrées, mêmes sorties, tolérance 0,01), plus :

```js
test('sans impédance → IMC seul', () => {
  expect(computeBodyComposition({ weightKg: 80, impedance: null, heightCm: 180, age: 40, sex: 'M' }))
    .toEqual({ bmi: expect.closeTo(24.69, 2) });
});
test('valeurs plausibles sur la pesée de Nicolas', () => {
  const r = computeBodyComposition({ weightKg: POIDS_NOTE_1, impedance: IMP_1, heightCm: TAILLE, age: AGE, sex: 'M' });
  expect(r.fatPct).toBeGreaterThan(5); expect(r.fatPct).toBeLessThan(50);
});
```
(Si `MiScaleLibTest` n'existe plus, générer les vecteurs en exécutant la classe Java d'openScale sur 3 profils et les coller dans le test.)

- [ ] **Step 2 : lancer** → FAIL.
- [ ] **Step 3 : implémenter `computeBodyComposition`.**
- [ ] **Step 4 : lancer** → PASS.
- [ ] **Step 5 : commit** `feat: composition corporelle (port MiScaleLib openScale)`

---

### Task 4 : Décodage des séances (FIT / GPX)

**Files :**
- Create : `public/js/activity.js`, `tests/activity.test.js`, `public/vendor/fit-file-parser.js` (build ESM vendorisé)

**Interfaces :**
- Consumes : fixtures `avec-gps.fit`, `sans-gps.fit`, `*.gpx` (tâche 1)
- Produces :
  ```
  parseActivityFile(fileName: string, data: ArrayBuffer) → Promise<ParsedActivity>
  ParsedActivity = {
    summary: { sport: 'running'|'cycling'|'walking'|'other', startTs: number, durationS: number,
               distanceM: number, ascentM: number|null, avgHr: number|null, maxHr: number|null,
               best5kS: number|null, best10kS: number|null, best21kS: number|null },
    track: Array<[lat, lon, tSec, hr|null, distM]>,   // vide si pas de GPS
    splits: Array<{ km: number, durationS: number, avgHr: number|null }>,
    format: 'fit'|'gpx'
  }
  ```
  Erreur : lève `UnsupportedFileError` (exportée) avec un message en français.

Approche : FIT via `fit-file-parser` (session → résumé, records → tracé) ; GPX : parcours des `<trkpt>` (lat, lon, `<time>`, extension `hr`), distance cumulée par haversine. `best5kS`/`best10kS`/`best21kS` : fenêtre glissante sur `distM` du tracé (ou des records FIT sans GPS s'ils portent une distance), `null` si la séance est plus courte. Sport FIT/GPX → l'une des quatre valeurs.

- [ ] **Step 1 : tests qui échouent**

```js
test('FIT avec GPS : résumé conforme à Gadgetbridge', async () => {
  const a = await parseActivityFile('avec-gps.fit', load('avec-gps.fit'));
  expect(a.summary.distanceM / 1000).toBeCloseTo(DIST_GB_KM, 1);   // valeurs notées au README des fixtures
  expect(a.summary.avgHr).toBe(FC_GB);
  expect(a.track.length).toBeGreaterThan(10);
  expect(a.splits.length).toBe(Math.floor(DIST_GB_KM));
});
test('FIT sans GPS : importé sans tracé, avec distance et FC', async () => {
  const a = await parseActivityFile('sans-gps.fit', load('sans-gps.fit'));
  expect(a.track).toEqual([]); expect(a.summary.distanceM).toBeGreaterThan(0);
});
test('meilleur 5 km sur tracé synthétique', () => {
  // tracé 6 km à 6:00/km, avec 5 km au milieu à 5:00/km → 1500 s
  expect(bestEffort(synthTrack, 5000)).toBeCloseTo(1500, 0);
});
test('rejette un fichier inconnu', async () => {
  await expect(parseActivityFile('photo.jpg', new ArrayBuffer(8))).rejects.toThrow(UnsupportedFileError);
});
test('rejette un FIT corrompu', async () => { /* 64 octets aléatoires nommés x.fit */ });
```
(`bestEffort(track, distanceM) → number|null` est exportée pour ce test.)

- [ ] **Step 2 : lancer** → FAIL.
- [ ] **Step 3 : implémenter `parseActivityFile` et `bestEffort`.**
- [ ] **Step 4 : lancer** → PASS.
- [ ] **Step 5 : commit** `feat: décodage FIT/GPX, tours au km, meilleurs efforts`

---

### Task 5 : Worker — base D1, authentification Access, API

**Files :**
- Create : `migrations/0001_init.sql`, `worker/auth.js`, `worker/activities.js`, `worker/weights.js`, `worker/settings.js`, `worker/vitest.config.js`, `tests/worker/api.test.js`
- Modify : `worker/index.js`, `wrangler.toml` (bindings `DB` → D1 `appli-fitness`, `FILES` → R2 `appli-fitness`, vars `ACCESS_TEAM`, `ACCESS_AUD`)

**Interfaces :**
- Schéma :
  ```sql
  activities(id TEXT PK, sport TEXT, start_ts INTEGER, duration_s REAL, distance_m REAL, ascent_m REAL,
             avg_hr INTEGER, max_hr INTEGER, best5k_s REAL, best10k_s REAL, best21k_s REAL,
             splits_json TEXT, raw_key TEXT, track_key TEXT,
             source TEXT CHECK(source IN ('share','history')),
             strava_status TEXT, strava_id TEXT, created_at INTEGER)
  weights(ts INTEGER PK, weight_kg REAL, impedance INTEGER, bmi REAL, fat_pct REAL, water_pct REAL,
          muscle_kg REAL, bone_kg REAL, visceral_fat REAL, bmr_kcal REAL,
          source TEXT CHECK(source IN ('scale','manual','history')), created_at INTEGER)
  daily(date TEXT PK, steps INTEGER, rhr INTEGER, sleep_min INTEGER)   -- rempli par le plan 3
  settings(key TEXT PK, value TEXT)                                     -- JSON
  ```
- Routes (toutes JSON, toutes protégées) :
  - `POST /api/activities` (multipart : `summary` JSON, `splits` JSON, `track` JSON, `raw` fichier) → `201 {id}` ou `200 {status:'duplicate', id}` ; tracé dans R2 `tracks/<id>.json`, brut dans `raw/<id>.<fit|gpx>` ; `source='share'`, `strava_status=NULL`.
  - `GET /api/activities` → liste des résumés, du plus récent au plus ancien (sans tracé).
  - `GET /api/activities/:id` → résumé + `splits` + `track`.
  - `POST /api/weights` (JSON `{ ts, weightKg, impedance, …composition, source }`) → `201` ou `200 {status:'duplicate'}`.
  - `GET /api/weights` → toutes les pesées, ordre chronologique.
  - `GET /api/settings`, `PUT /api/settings` (objet JSON fusionné) — clés : `profile {heightCm, birthDate, sex}`, `fcMax`, `goals {monthKm, yearKm, targetWeightKg}`.
- `verifyAccess(request, env) → Promise<{ email }>` (lève → 401) : vérifie `Cf-Access-Jwt-Assertion` avec `jose` contre `https://<ACCESS_TEAM>.cloudflareaccess.com/cdn-cgi/access/certs` et `aud = ACCESS_AUD`. En test, `env.ACCESS_DISABLED === 'test'` court-circuite.

- [ ] **Step 1 : tests qui échouent** (`tests/worker/api.test.js`, pool workers, D1/R2 locaux, migrations appliquées)

```js
test('sans jeton Access → 401', async () => { expect((await call('GET', '/api/activities', { noAuth: true })).status).toBe(401); });
test('création puis doublon à +40 s même sport', async () => {
  expect((await postActivity({ sport: 'running', startTs: T })).status).toBe(201);
  const r = await postActivity({ sport: 'running', startTs: T + 40_000 });
  expect(r.status).toBe(200); expect((await r.json()).status).toBe('duplicate');
});
test('même heure mais sport différent → pas doublon', async () => { /* cycling à T → 201 */ });
test('le fichier brut et le tracé sont dans R2', async () => { /* env.FILES.get(`raw/${id}.fit`) non nul */ });
test('pesée en doublon (même ts) → duplicate', async () => {});
test('pesée sans impédance acceptée, impedance NULL', async () => {});
test('settings fusionnés', async () => { /* PUT {fcMax:185} puis PUT {goals:{monthKm:100}} → GET a les deux */ });
test('summary invalide (distance négative) → 400', async () => {});
```

- [ ] **Step 2 : `npm run test:worker`** → FAIL.
- [ ] **Step 3 : implémenter** migrations, `verifyAccess`, handlers, routage dans `worker/index.js`.
- [ ] **Step 4 : `npm run test:worker`** → PASS.
- [ ] **Step 5 : créer les ressources réelles** : `npx wrangler d1 create appli-fitness`, `npx wrangler r2 bucket create appli-fitness`, reporter l'id D1 dans `wrangler.toml`, `npx wrangler d1 migrations apply appli-fitness --remote`.
- [ ] **Step 6 : commit** `feat: Worker API séances/pesées/réglages, D1, R2, Access`

---

### Task 6 : Statistiques (module pur)

**Files :**
- Create : `public/js/stats.js`, `tests/stats.test.js`

**Interfaces :**
- Consumes : résumés de `GET /api/activities` (forme D1 en camelCase : `{ id, sport, startTs, durationS, distanceM, avgHr, best5kS, best10kS, best21kS }`), pesées de `GET /api/weights`.
- Produces :
  - `totals(activities, { sport? }) → { allKm, byYear: {[yyyy]: km}, byMonth: {['yyyy-mm']: km} }`
  - `goalProgress(activities, goals, now: Date) → { month: {doneKm, targetKm, pct}, year: {…} }`
  - `records(activities) → { best5k, best10k, best21k, longest }` (chacun `{ activityId, value, date } | null`)
  - `paceSeries(activities) → Array<{ date, paceSecPerKm }>` (courses ≥ 3 km seulement)
  - `weightSeries(weights, windowDays = 7) → Array<{ ts, weightKg, avgKg, fatPct|null }>`
  - `calendar(activities, year) → Map<'yyyy-mm-dd', km>`
  - `hrZones(track, fcMax) → [s_z1 … s_z5]` (zones à 50/60/70/80/90 % de `fcMax`)
  - `formatPace(secPerKm) → 'm:ss/km'`, `formatDuration(s) → 'h:mm:ss'`

- [ ] **Step 1 : tests qui échouent** — un jeu de 6 séances synthétiques sur 2 ans couvrant : totaux par mois/année ; objectif mois à 62/100 km → `pct` 62 ; record 5 km = la plus petite `best5kS` ; `longest` = plus grande distance ; `paceSeries` exclut une course de 2 km et un vélo ; `weightSeries` moyenne glissante sur 7 jours ; `hrZones` sur un tracé de 5 points ; `formatPace(319) === "5:19/km"`.
- [ ] **Step 2 : lancer** → FAIL.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer** → PASS.
- [ ] **Step 5 : commit** `feat: calculs de statistiques`

---

### Task 7 : PWA, réception du partage, écran Import, client API

**Files :**
- Create : `public/index.html`, `public/manifest.webmanifest`, `public/sw.js`, `public/js/api.js`, `public/js/ui/import.js`, `tests/api.test.js`

**Interfaces :**
- Consumes : `parseActivityFile` (tâche 4), routes `/api/*` (tâche 5)
- Produces :
  - Manifeste : `display: standalone`, `start_url: "/"`, `share_target: { action: "/share", method: "POST", enctype: "multipart/form-data", params: { files: [{ name: "file", accept: [".fit", ".gpx", "application/octet-stream", "application/gpx+xml"] }] } }`.
  - `sw.js` : sur `POST /share`, range chaque fichier dans IndexedDB `pending` (`{ id, name, bytes, receivedAt }`) puis répond `303 Location: /#import`.
  - `api.js` : `addPending(file: File)`, `listPending() → Promise<Array<{id,name,bytes,receivedAt}>>`, `removePending(id)` (IndexedDB `pending`, partagés avec `sw.js`), `uploadActivity(parsed, rawFile)`, `saveWeight(w)`, `getActivities()`, `getActivity(id)`, `getWeights()`, `getSettings()`, `putSettings(patch)` ; et `flushPending(parse = parseActivityFile, upload = uploadActivity) → Promise<{ sent, duplicates, failed, rejected }>` qui traite la file `pending` : rejeté (fichier inconnu) → retiré + message ; échec réseau → **gardé** ; succès ou doublon → retiré.
  - Écran Import : aperçu de chaque fichier en attente (« Course 10,2 km le 29/11 — 54:12 »), bouton « Importer », bouton « Choisir des fichiers » (même chemin que le partage), journal des 20 derniers imports.
  - `index.html` : navigation par onglets `#courses`, `#objectifs`, `#historique`, `#peser`, `#import`, `#reglages` ; chaque onglet charge `ui/<nom>.js` (fonction `render(container)`).

- [ ] **Step 1 : tests qui échouent** (`tests/api.test.js`, `fake-indexeddb` en dev)

```js
test('garde le fichier en attente si l\'API échoue', async () => {
  await addPending(f('a.fit'));
  const r = await flushPending(okParse, async () => { throw new TypeError('Failed to fetch'); });
  expect(r.failed).toBe(1); expect(await listPending()).toHaveLength(1);
});
test('retire un fichier rejeté et le compte', async () => { /* parse lève UnsupportedFileError → rejected 1, file vide */ });
test('doublon → retiré, compté', async () => {});
```
- [ ] **Step 2 : lancer** → FAIL.
- [ ] **Step 3 : implémenter** `api.js`, `sw.js`, manifeste, `index.html`, `ui/import.js`. `flushPending` est aussi appelé à l'ouverture de l'appli et sur l'événement `online`.
- [ ] **Step 4 : lancer** → PASS.
- [ ] **Step 5 : vérif sur téléphone** (après `npm run deploy`) : installer la PWA ; dans Gadgetbridge, partager `avec-gps.fit` → l'appli s'ouvre sur Import, montre l'aperçu, « Importer » → la séance apparaît dans `GET /api/activities`. Repartager le même fichier → « déjà importée ».
- [ ] **Step 6 : commit** `feat: PWA, réception du partage Gadgetbridge, import`

---

### Task 8 : Écrans Peser et Réglages

**Files :**
- Create : `public/js/scale.js`, `public/js/ui/peser.js`, `public/js/ui/reglages.js`, `tests/peser.test.js`

**Interfaces :**
- Consumes : `parseMiScaleAdvert` (t. 2), `computeBodyComposition` (t. 3), `saveWeight`, `getWeights`, `getSettings`, `putSettings` (t. 7)
- Produces :
  - `scale.js` : `startScaleScan(onReading: (reading) => void) → Promise<{ stop() }>` (même filtres que la tâche 1, celui qui a marché en premier) ; lève `ScanUnavailableError` si `requestLEScan` est absent.
  - `ui/peser.js` : logique pure exportée `decideWeighing(readings, lastWeight, now) → { state: 'waiting'|'live'|'ready'|'needsConfirm', reading }` :
    - `ready` à la première lecture `stabilized && !removed` avec impédance ; si 5 s passent après une lecture stabilisée sans impédance → `ready` avec `impedance: null` ;
    - `needsConfirm` si `|weightKg − lastWeight| > 5`.
  - Écran : bouton « Peser » → poids en direct → résultat (poids, IMC, masse grasse, eau, muscle, os, graisse viscérale, métabolisme, écart avec la dernière pesée) → « Enregistrer » / « Annuler ». Sans impédance : « Composition indisponible (pieds secs ou chaussettes ?) ». Si `ScanUnavailableError` : explication du flag Chrome + saisie manuelle.
  - Saisie manuelle : poids (et impédance optionnelle) → `source: 'manual'`.
  - Réglages : taille, date de naissance, sexe, FC max (par défaut 220 − âge), objectifs (km/mois, km/an, poids cible). Tant que le profil est vide, Peser renvoie vers Réglages.

- [ ] **Step 1 : tests qui échouent** (`decideWeighing`)

```js
test('stabilisé avec impédance → ready', () => {});
test('stabilisé sans impédance pendant 5 s → ready, impedance null', () => {});
test('lectures non stabilisées → live', () => {});
test('écart de 6 kg avec la dernière pesée → needsConfirm', () => {});
test('première pesée (pas de précédente) → jamais needsConfirm', () => {});
```
- [ ] **Step 2 : lancer** → FAIL.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 : lancer** → PASS.
- [ ] **Step 5 : vérif sur téléphone** : remplir Réglages, se peser → résultat affiché et enregistré ; se peser en chaussettes → « composition indisponible » ; faire peser un enfant → demande de confirmation.
- [ ] **Step 6 : commit** `feat: pesée Bluetooth, saisie manuelle, réglages`

---

### Task 9 : Écrans Courses, Objectifs, Historique

**Files :**
- Create : `public/js/ui/courses.js`, `public/js/ui/objectifs.js`, `public/js/ui/historique.js`, `public/vendor/leaflet/…`, `public/vendor/chart.umd.js`

**Interfaces :**
- Consumes : fonctions de `stats.js` (t. 6), `getActivities`, `getActivity`, `getWeights`, `getSettings` (t. 7)
- Produces (écrans, selon §6 de la spec) :
  - **Courses** : liste (date, sport, distance, durée, allure, FC moy/max, D+), course en tête ; détail : carte Leaflet/OSM du tracé (masquée si vide), tableau des temps au km (`splits`), zones de FC (`hrZones`).
  - **Objectifs** : barres km du mois / de l'année, poids actuel → cible.
  - **Historique** : km totaux + par année/mois ; courbe poids + moyenne 7 j + masse grasse (Chart.js) ; records 5 km/10 km/semi/plus longue sortie (cliquables vers la séance) ; calendrier de l'année ; évolution de l'allure. Pas, FC au repos et sommeil : encart « disponible après l'import Gadgetbridge (plan 3) ».

Pas de test automatisé pour l'affichage (la logique est dans `stats.js`, déjà testée).

- [ ] **Step 1 : implémenter les trois écrans.**
- [ ] **Step 2 : vérif locale** : `npm run dev` avec 2 séances et 3 pesées de test → chaque écran s'affiche sans erreur console, la carte apparaît pour la séance avec GPS et pas pour l'autre.
- [ ] **Step 3 : vérif téléphone** après `npm run deploy` : affichage lisible en portrait.
- [ ] **Step 4 : commit** `feat: écrans courses, objectifs, historique`

---

### Task 10 : Mise en production protégée

**Files :**
- Create : `docs/MISE-EN-SERVICE.md` (mode d'emploi court pour Nicolas)
- Modify : `wrangler.toml` (`ACCESS_TEAM`, `ACCESS_AUD` réels ; domaine perso si Nicolas en veut un)

- [ ] **Step 1 : configurer Cloudflare Access** (Zero Trust → Applications → Self-hosted) sur le nom d'hôte de l'appli, politique « e-mail = celui de Nicolas », connexion par code à usage unique ; reporter l'AUD dans `wrangler.toml` ; `npm run deploy`.
- [ ] **Step 2 : vérifier** : depuis une fenêtre privée, `GET /api/activities` → page de connexion Access ; `curl` direct sur `*.workers.dev/api/activities` → 401 (désactiver le sous-domaine `workers.dev` si Access n'y est pas appliqué).
- [ ] **Step 3 : parcours complet sur le téléphone** : connexion → partage d'une vraie séance → pesée → les trois écrans à jour.
- [ ] **Step 4 : rédiger `docs/MISE-EN-SERVICE.md`** : activer le flag Chrome, installer la PWA, partager depuis Gadgetbridge, peser, que faire si la balance n'est pas vue.
- [ ] **Step 5 : `npm test && npm run test:worker`** → tout PASS ; commit `chore: mise en production protégée par Access`.
