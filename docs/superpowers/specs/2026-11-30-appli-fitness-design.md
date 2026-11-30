# Appli fitness perso — document de conception

*30 novembre 2026 · Nicolas · v2 (balance lue en direct)*

## 1. Intention

Nicolas veut se passer de l'appli Zepp (montre Amazfit GTS d'origine) et de l'appli Xiaomi (balance Mi Body Composition Scale, 1re version, modèle XMTZC02HM), tout en gardant ses données chez lui et en continuant d'alimenter Strava. Il veut un tableau de bord perso : ses dernières courses, ses objectifs, et un historique long (km cumulés, évolution du poids…). Il ne veut **pas multiplier les applis** sur son téléphone.

- **La montre** reste gérée par **Gadgetbridge** (appli Android libre) : c'est lui qui parle à la GTS. L'appli perso reçoit les séances qu'il exporte.
- **La balance** est lue **directement par l'appli perso**, en Bluetooth, depuis Chrome sur Android. Pas d'openScale. (Gadgetbridge ne prend pas en charge ce modèle et ne garde de toute façon que le poids.)

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Recevoir une séance depuis Gadgetbridge par le menu **Partager** d'Android, en quelques gestes après chaque sortie.
- **Peser depuis l'appli** : bouton « Peser », on monte sur la balance, l'appli capte poids + impédance et calcule la composition corporelle.
- Envoyer chaque nouvelle séance sur Strava, et y mettre à jour le poids.
- Afficher : dernières courses, objectifs, historique (voir §6).
- Importer une fois l'historique existant (Zepp + Strava) pour avoir une continuité sans trou.

**Non-objectifs**
- Pas de connexion Bluetooth à la montre dans l'appli (Gadgetbridge s'en charge).
- Pas de synchro automatique en arrière-plan (choix de Nicolas : partage manuel pour les séances).
- Pas d'iOS, pas de multi-utilisateur, pas de plans d'entraînement, pas d'envoi de parcours vers la montre.

**Anti-objectifs** (échec même si « ça marche »)
- Des **doublons sur Strava** (surtout en réimportant l'historique, déjà présent sur Strava).
- Des données de santé **accessibles publiquement**.
- Perdre ou écraser de l'historique lors d'un réimport.
- Enregistrer une pesée **instable ou fausse** (poids en cours de stabilisation, pesée d'un objet, quelqu'un d'autre de la famille).

## 3. Contraintes

- Hébergement **100 % Cloudflare** (offre gratuite visée) : Pages, Workers, D1, R2, Access.
- Téléphone **Android**, navigateur **Chrome** ; l'appli est une PWA installée (nécessaire pour le partage Android → appli).
- **Balance** : la XMTZC02HM n'a pas besoin d'appairage ; à chaque pesée, elle diffuse en Bluetooth (annonces BLE, service « Body Composition » 0x181B) le poids, l'indicateur « stabilisé », l'impédance et l'horodatage. Les lire depuis une page web demande l'**API Web Bluetooth Scanning**, encore **expérimentale** dans Chrome : il faut activer `chrome://flags/#enable-experimental-web-platform-features` sur le téléphone. Cette API peut évoluer ; une **saisie manuelle** de pesée reste toujours possible en secours.
- L'appli doit être **ouverte pendant la pesée**.
- La composition corporelle (masse grasse, eau, muscle, os, graisse viscérale, métabolisme…) se calcule à partir du poids, de l'impédance et du profil (taille, âge, sexe), avec les formules publiques utilisées par openScale et les projets libres autour de la Mi Scale.
- Gadgetbridge propose « Partager le fichier FIT » dans le détail d'une séance (et le GPX pour les séances avec GPS).
- Pas, FC au repos et sommeil ne sont **pas** dans les fichiers FIT des séances : ils ne sont que dans la base de Gadgetbridge (export base de données / ZIP), à importer de temps en temps.
- Style habituel de Nicolas : appli web en un seul fichier HTML/JS, sans framework lourd.

## 4. Approches envisagées

**Envoi des séances du téléphone vers Cloudflare**

| | Approche | Pour | Contre |
|---|---|---|---|
| A | Synchro auto du dossier d'export vers R2 (Round Sync / FolderSync), traitement par un Worker | Entièrement automatique | Une appli de plus et de la config sur le téléphone |
| **B** ✅ | **Partage manuel depuis Gadgetbridge vers l'appli (PWA), + bouton Importer** | Le plus simple, aucune appli en plus | Un geste après chaque séance ; si oubli, ni l'appli ni Strava à jour |
| C | Relais par le serveur Debian (Syncthing) | Données chez soi | Pièce inconnue de Nicolas, contraire au « tout Cloudflare » |

**Choix de Nicolas : B.**

**Balance**

| | Approche | Pour | Contre |
|---|---|---|---|
| 1 | openScale + export CSV vers l'appli | Lecture Bluetooth éprouvée, calculs déjà faits | Une deuxième appli, export manuel à chaque fois |
| 2 | Gadgetbridge | Une seule appli Android | Ce modèle n'est pas pris en charge ; poids seul de toute façon |
| **3** ✅ | **Lecture directe dans l'appli (Web Bluetooth Scanning)** | Aucune appli en plus, pesée enregistrée immédiatement | API expérimentale à activer dans Chrome ; appli ouverte pendant la pesée |

**Choix de Nicolas : 3.**

Évolution possible plus tard (hors v1) : faire en sorte que Gadgetbridge envoie les séances directement au Worker en imitant un serveur qu'il sait déjà alimenter (ex. « Envoyer vers Endurain »), pour supprimer l'étape de partage.

## 5. Architecture (décidée)

```
Téléphone Android (Chrome, PWA installée)
 ├─ Gadgetbridge ──Partager FIT/GPX──────► PWA (Cloudflare Pages)
 ├─ Balance XMTZC02HM ─annonces BLE──────► PWA (bouton « Peser »)
 └─ (ponctuel) export base GB / Zepp / Strava ─► PWA (bouton Importer, ou depuis le PC)
                                              │
                               Cloudflare Access (connexion e-mail)
                                              │
                                    Worker /api ──► D1 (données)
                                         │      └─► R2 (fichiers bruts)
                                         └─► API Strava (envoi séance, poids)
```

- **PWA** (Pages) : une page HTML unique + manifeste (`share_target` en POST multipart, fichiers `.fit .gpx .csv .zip .db`) + service worker qui reçoit le partage, garde le fichier et ouvre l'appli sur l'écran d'import.
- **Lecture des fichiers dans le navigateur** (FIT, GPX, CSV, SQLite via sql.js). L'appli montre un aperçu (« Course 10,2 km le 29/11 — Importer ? ») puis envoie au Worker les données normalisées **et** le fichier brut.
- **Pesée** : l'appli lance un scan BLE filtré sur la balance, affiche le poids en direct, attend le drapeau « stabilisé » **et** la présence de l'impédance, calcule la composition, montre le résultat, puis enregistre (avec possibilité d'annuler).
- **Worker** : API fine. Enregistre dans D1, range le fichier brut dans R2, gère OAuth Strava (secret et jetons côté Worker uniquement), envoie à Strava.
- **Cloudflare Access** devant l'appli et l'API : seul l'e-mail de Nicolas peut entrer (code à usage unique).

## 6. Écrans (validés par Nicolas)

1. **Dernières courses** : date, distance, durée, allure moyenne, FC moyenne/max, dénivelé ; détail avec carte du parcours, temps au km, zones de FC.
2. **Objectifs** : km du mois, km de l'année, poids cible, avec barre de progression. Modifiables dans l'appli.
3. **Historique** : km totaux (et par mois/année), courbe poids + masse grasse, records (5 km, 10 km, semi, sortie la plus longue), calendrier des séances (régularité), évolution de l'allure, FC au repos, sommeil, pas par jour.
4. **Peser** : poids en direct pendant la pesée, puis résultat (poids, IMC, masse grasse, eau, muscle, os, graisse viscérale, métabolisme de base) et écart avec la dernière pesée.
5. **Import** : zone de réception du partage + bouton Importer (choix de fichiers), journal des imports.
6. **Réglages** : profil (taille, date de naissance, sexe) pour les calculs, adresse Bluetooth de la balance, envoi Strava auto oui/non, connexion Strava.

## 7. Règles importantes

- **Dédoublonnage** : une séance est identifiée par son heure de début (± 1 min) et son type ; une pesée par son horodatage. Réimporter le même fichier ne crée rien de nouveau.
- **Pesée valide** : seulement si la balance indique « stabilisé » et donne une impédance ; sinon on enregistre le poids seul, signalé comme tel. Une pesée très éloignée de la précédente (plus de 5 kg) demande une confirmation, pour écarter un autre membre de la famille ou un objet.
- **Strava** :
  - Une séance arrivée par **Partager** est envoyée à Strava automatiquement (réglage activable/désactivable), avec suivi de l'état (envoyé / erreur / ignoré) et bouton « Réessayer ».
  - Tout ce qui arrive par **import d'historique** (Zepp, Strava, base Gadgetbridge) n'est **jamais** envoyé à Strava.
  - Le poids : quand une pesée plus récente que la dernière connue est enregistrée, le poids du profil Strava est mis à jour.
- **Historique initial** : export Strava (fichiers d'origine des séances) pour les tracés détaillés ; export Zepp (CSV) pour pas, sommeil, FC, poids et résumés des séances absentes de Strava.

## 8. Choix faits par Claude (à vérifier par Nicolas)

- **Première étape du chantier = vérifier les deux points à risque sur le vrai matériel** :
  1. une page de test qui capte la balance (poids, stabilisé, impédance) sur le téléphone de Nicolas ;
  2. deux vrais fichiers partagés depuis Gadgetbridge pour la GTS (une sortie avec GPS, une séance sans GPS).
- **Formats de séance** : l'appli accepte le FIT (préféré : FC, tours, séances sans GPS) **et** le GPX en secours.
- **Filet anti-doublon Strava** : avant chaque envoi, le Worker vérifie sur Strava qu'aucune activité ne démarre déjà à la même heure (± 2 min). Si c'est le cas, la séance est marquée « déjà sur Strava » et rien n'est envoyé.
- **Date de bascule** : la liaison Zepp → Strava est coupée (désinstallation de Zepp) avant la mise en service de l'envoi automatique.
- **Impédance conservée** : on stocke l'impédance brute en plus des valeurs calculées, pour pouvoir recalculer l'historique si on change de formule ou de profil.
- **Import d'historique volumineux** : fait depuis un PC (navigateur), fichier par fichier en lots, avec reprise possible. Pour rester dans l'offre gratuite (R2 10 Go, D1 5 Go), les fichiers bruts de l'historique ne sont pas gardés dans R2 : seules les données normalisées et des tracés simplifiés sont stockés. Les fichiers bruts des nouvelles séances partagées sont gardés.
- **Deux exports décrivent la même séance** : on garde la version la plus détaillée (Strava/FIT plutôt que le résumé CSV Zepp).

## 9. Laissé au constructeur

- Bibliothèques (graphiques, carte — par ex. Leaflet + OpenStreetMap, lecture FIT).
- Schéma exact des tables D1 et format de stockage des tracés.
- Format exact des annonces BLE de la balance et choix des formules de composition corporelle.
- Colonnes exactes des CSV Zepp (à relever sur un vrai fichier fourni par Nicolas).
- Tous les types de sport sont stockés ; l'interface met la course en avant.
