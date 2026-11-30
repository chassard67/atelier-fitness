# Fixtures matériel (à fournir par Nicolas)

| Fichier | Contenu | Valeurs relevées |
|---|---|---|
| `scale-adverts.txt` | lignes copiées depuis `scale-test.html` (`<ISO>\t<hex>`) | poids affiché pieds nus : … kg ; en chaussettes : … kg |
| `avec-gps.fit` | sortie avec GPS partagée depuis Gadgetbridge (« fichier FIT ») | distance … km, durée …, FC moy … |
| `sans-gps.fit` | séance sans GPS (tapis / salle) | distance … km, durée …, FC moy … |
| `avec-gps.gpx` | (si Gadgetbridge le propose) même sortie en GPX | |

Tant que ces fichiers manquent, les tests qui les utilisent sont ignorés (`test.skipIf`).
