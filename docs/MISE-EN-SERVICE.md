# Mise en service — Mon sport

Toutes les étapes se font depuis ton PC (Linux Mint), sauf la partie 4, à faire sur le téléphone.

## 1. Préparer le projet (une seule fois)

```bash
node --version            # il faut Node 20 ou plus
cd ~/appli-fitness        # dossier dézippé
npm install
npx wrangler login        # ouvre le navigateur : autorise l'accès à ton compte Cloudflare
```

## 2. Créer la base, le stockage et mettre en ligne

```bash
npx wrangler d1 create appli-fitness
```
Copie l'`database_id` affiché dans `wrangler.toml` (ligne `database_id = "0000…"`), puis :

```bash
npx wrangler r2 bucket create appli-fitness
npx wrangler d1 migrations apply appli-fitness --remote
npm run deploy
```
Le terminal affiche l'adresse de l'appli : `https://appli-fitness.<ton-compte>.workers.dev`.

À ce stade, l'API refuse tout accès (401) tant que l'étape 3 n'est pas faite : tes données ne sont jamais exposées.

## 3. Protéger l'appli avec Cloudflare Access

1. Tableau de bord Cloudflare → **Workers & Pages** → `appli-fitness` → **Settings** → **Domains & Routes** → ligne `workers.dev` → active **Cloudflare Access**.
2. **Zero Trust** → **Access** → **Applications** → l'appli créée → **Policies** : une seule règle « Allow », *Include* → *Emails* → ton adresse. Méthode de connexion : **One-time PIN** (code par e-mail).
3. Note l'**Application Audience (AUD) Tag** de l'appli, et ton **nom d'équipe** (Zero Trust → Settings → Custom Pages, ou l'adresse `<équipe>.cloudflareaccess.com`).
4. Dans `wrangler.toml`, remplace les deux `A_REMPLIR` (`ACCESS_TEAM` = nom d'équipe, `ACCESS_AUD` = AUD), puis `npm run deploy`.
5. Désactive les **Preview URLs** du Worker (même écran Domains & Routes) pour qu'aucune autre adresse ne contourne Access.

Vérification : dans une fenêtre de navigation privée, ouvre `https://appli-fitness.<ton-compte>.workers.dev/api/activities` → tu dois tomber sur la page de connexion Cloudflare Access.

## 4. Sur le téléphone (Chrome Android)

1. **Activer la lecture Bluetooth** : ouvre `chrome://flags/#enable-experimental-web-platform-features`, passe sur **Enabled**, touche **Relaunch**.
2. **Test balance** (étape décisive) : ouvre `https://appli-fitness.<ton-compte>.workers.dev/scale-test.html`, touche **Scanner**, pèse-toi pieds nus puis en chaussettes, touche **Copier tout** et envoie-moi le texte avec le poids affiché par la balance à chaque fois. Si rien n'apparaît, essaie **Scanner par nom**.
3. **Installer l'appli** : ouvre l'adresse de l'appli, connecte-toi (code reçu par e-mail), menu ⋮ → **Installer l'application**. L'icône « Mon sport » apparaît.
4. **Réglages** : taille, date de naissance, sexe, objectifs → Enregistrer.
5. **Partager une séance** : Gadgetbridge → Activités sportives → une séance → Partager → **fichier FIT** → **Mon sport** → écran Import → **Importer**. Fais-le pour une sortie avec GPS et une séance sans GPS, et envoie-moi aussi ces deux fichiers (avec distance, durée et FC moyenne affichées par Gadgetbridge).
6. **Peser** : onglet Peser → **Peser** → monte sur la balance → Enregistrer.

## Si quelque chose ne marche pas

| Problème | Que faire |
|---|---|
| « Lecture Bluetooth indisponible » | Le flag Chrome n'est pas actif : refais 4.1 et relance Chrome. |
| Balance non détectée | Bluetooth et localisation du téléphone activés ? Réessaie « recherche par nom ». Sinon utilise la saisie manuelle et préviens-moi. |
| « Composition indisponible » | Pèse-toi pieds nus et secs. |
| « Session expirée » | Recharge la page pour te reconnecter à Access. |
| « Mon sport » absent du menu Partager | L'appli n'est pas installée (4.3), ou ouvre-la une fois puis réessaie. |
| Partage sans réseau | Le fichier reste dans l'écran Import, il partira quand tu touches Importer avec du réseau. |
