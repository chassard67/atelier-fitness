# Mise en service — Atelier Fitness

Le code est sur GitHub (`chassard67/atelier-fitness`). Chaque envoi sur la branche `main` lance les tests puis, s'ils passent, met l'appli en ligne sur Cloudflare (Worker `atelier-fitness`). La base D1 `atelier-fitness` et le stockage R2 `atelier-fitness` existent déjà, avec leurs tables.

## 1. Relier GitHub à Cloudflare (une seule fois)

1. **Jeton Cloudflare** : tableau de bord Cloudflare → ton profil → **API Tokens** → **Create Token** → modèle **Edit Cloudflare Workers**. Ajoute la permission **Account → D1 → Edit**. Limite-le à ton compte. Copie le jeton (il ne s'affiche qu'une fois).
2. **Identifiant de compte** : page d'accueil du tableau de bord → menu ⋯ à côté du nom du compte → **Copy account ID** (ou colonne de droite de la page Workers & Pages).
3. **Secrets GitHub** : `github.com/chassard67/atelier-fitness` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** :
   - `CLOUDFLARE_API_TOKEN` = le jeton ;
   - `CLOUDFLARE_ACCOUNT_ID` = l'identifiant de compte.
4. **Premier déploiement** : onglet **Actions** → « Tests et déploiement Cloudflare » → **Run workflow**. À la fin, l'adresse est `https://atelier-fitness.<ton-sous-domaine>.workers.dev`.

À ce stade, l'API refuse tout accès (401) tant que l'étape 3 n'est pas faite : tes données ne sont jamais exposées.

## 2. Travailler en local (facultatif)

```bash
git clone https://github.com/chassard67/atelier-fitness && cd atelier-fitness
npm install
npm test && npm run test:worker
echo "ACCESS_DISABLED=dev" > .dev.vars      # accès libre en local uniquement
npx wrangler d1 migrations apply atelier-fitness --local
npm run dev                                   # http://localhost:8787
```

## 3. Protéger l'appli avec Cloudflare Access

1. Tableau de bord Cloudflare → **Workers & Pages** → `atelier-fitness` → **Settings** → **Domains & Routes** → ligne `workers.dev` → active **Cloudflare Access**.
2. **Zero Trust** → **Access** → **Applications** → l'appli créée → **Policies** : une seule règle « Allow », *Include* → *Emails* → ton adresse. Méthode de connexion : **One-time PIN** (code par e-mail).
3. Note l'**Application Audience (AUD) Tag** de l'appli, et ton **nom d'équipe** (Zero Trust → Settings → Custom Pages, ou l'adresse `<équipe>.cloudflareaccess.com`).
4. Dans `wrangler.toml` (directement sur GitHub, crayon ✏️), remplace les deux `A_REMPLIR` (`ACCESS_TEAM` = nom d'équipe, `ACCESS_AUD` = AUD) et valide : le déploiement repart tout seul.
5. Les adresses de prévisualisation sont déjà désactivées (`preview_urls = false`).

Vérification : dans une fenêtre de navigation privée, ouvre `https://atelier-fitness.<ton-sous-domaine>.workers.dev/api/activities` → tu dois tomber sur la page de connexion Cloudflare Access.

## 4. Sur le téléphone (Chrome Android)

1. **Activer la lecture Bluetooth** : ouvre `chrome://flags/#enable-experimental-web-platform-features`, passe sur **Enabled**, touche **Relaunch**.
2. **Test balance** (étape décisive) : ouvre `https://atelier-fitness.<ton-sous-domaine>.workers.dev/scale-test.html`, touche **Scanner**, pèse-toi pieds nus puis en chaussettes, touche **Copier tout** et envoie-moi le texte avec le poids affiché par la balance à chaque fois. Si rien n'apparaît, essaie **Scanner par nom**.
3. **Installer l'appli** : ouvre l'adresse de l'appli, connecte-toi (code reçu par e-mail), menu ⋮ → **Installer l'application**. L'icône « Atelier Fitness » apparaît.
4. **Réglages** : taille, date de naissance, sexe, objectifs → Enregistrer.
5. **Partager une séance** : Gadgetbridge → Activités sportives → une séance → Partager → **fichier FIT** → **Atelier Fitness** → écran Import → **Importer**. Fais-le pour une sortie avec GPS et une séance sans GPS, et envoie-moi aussi ces deux fichiers (avec distance, durée et FC moyenne affichées par Gadgetbridge).
6. **Peser** : onglet Peser → **Peser** → monte sur la balance → Enregistrer.

## Si quelque chose ne marche pas

| Problème | Que faire |
|---|---|
| « Lecture Bluetooth indisponible » | Le flag Chrome n'est pas actif : refais 4.1 et relance Chrome. |
| Balance non détectée | Bluetooth et localisation du téléphone activés ? Réessaie « recherche par nom ». Sinon utilise la saisie manuelle et préviens-moi. |
| « Composition indisponible » | Pèse-toi pieds nus et secs. |
| « Session expirée » | Recharge la page pour te reconnecter à Access. |
| « Atelier Fitness » absent du menu Partager | L'appli n'est pas installée (4.3), ou ouvre-la une fois puis réessaie. |
| Partage sans réseau | Le fichier reste dans l'écran Import, il partira quand tu touches Importer avec du réseau. |

## Strava

**Aujourd'hui (gratuit)** : sur la fiche d'une séance, **Envoyer sur Strava** télécharge le fichier d'origine et ouvre `strava.com/upload/select` ; on choisit le fichier, on enregistre, puis **C'est fait** marque la séance « Strava ✓ ».

**Envoi automatique (si abonnement Strava)** : depuis juin 2026, l'API Strava est réservée aux abonnés. Le pont est déjà codé (`worker/strava.js`) et s'active ainsi :
1. Avec l'abonnement actif, `strava.com/settings/api` → créer l'application : site `https://atelier-fitness.chassard.workers.dev`, domaine de rappel `atelier-fitness.chassard.workers.dev`.
2. Ajouter `STRAVA_CLIENT_ID = "<Client ID>"` dans `[vars]` de `wrangler.toml`.
3. Cloudflare → Workers & Pages → `atelier-fitness` → Settings → Variables and Secrets → **Add** → type **Secret**, nom `STRAVA_CLIENT_SECRET`, valeur = Client Secret.
4. Dans l'appli : Réglages → Strava → **Connecter Strava**. Les nouvelles séances partent alors seules (option désactivable), et le poids Strava suit les pesées.
