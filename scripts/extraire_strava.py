#!/usr/bin/env python3
"""Extrait d'une archive Strava uniquement ce qu'il faut pour Atelier Fitness.

Garde activities.csv et les fichiers d'activité (toutes les années, ou une seule si on la précise),
dans un petit zip à importer dans l'appli (Import → Historique Strava).

Usage :  python3 extraire_strava.py export_12345678.zip            (toutes les années)
         python3 extraire_strava.py export_12345678.zip 2025        (une seule année)
Aucune dépendance : Python 3.8 ou plus suffit (Windows, Mac, Linux).
"""
import csv
import io
import re
import sys
import zipfile
from pathlib import Path


def colonne(entetes, motif):
    for i, h in enumerate(entetes):
        if re.search(motif, h.strip(), re.I):
            return i
    return -1


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    source = Path(sys.argv[1])
    annee = sys.argv[2] if len(sys.argv) > 2 else None  # None = tout garder
    cible = source.with_name(f"strava-{annee or 'tout'}.zip")

    with zipfile.ZipFile(source) as z:
        nom_csv = next((n for n in z.namelist() if re.search(r"(^|/)activities\.csv$", n, re.I)), None)
        if not nom_csv:
            sys.exit("activities.csv introuvable dans l'archive : est-ce bien l'export Strava ?")
        texte = z.read(nom_csv).decode("utf-8-sig")
        lignes = list(csv.reader(io.StringIO(texte)))
        entetes, donnees = lignes[0], lignes[1:]
        i_date = colonne(entetes, r"^(activity date|date de l.activit)")
        i_fichier = colonne(entetes, r"^(filename|nom du fichier|fichier)$")
        if i_date < 0 or i_fichier < 0:
            sys.exit(f"Colonnes date / fichier introuvables. En-têtes lus : {entetes[:12]}")

        gardees = [l for l in donnees if len(l) > i_date and (annee is None or annee in l[i_date])]
        fichiers = {l[i_fichier].strip() for l in gardees if len(l) > i_fichier and l[i_fichier].strip()}
        presents = set(z.namelist())

        with zipfile.ZipFile(cible, "w", zipfile.ZIP_DEFLATED) as out:
            tampon = io.StringIO()
            csv.writer(tampon).writerows([entetes] + gardees)
            out.writestr("activities.csv", tampon.getvalue())
            copies = 0
            for f in sorted(fichiers):
                if f in presents:
                    out.writestr(f, z.read(f))
                    copies += 1

    manquants = len(fichiers) - copies
    print(f"{len(gardees)} activités {'au total' if annee is None else 'de ' + annee} trouvées, {copies} fichiers copiés"
          + (f" ({manquants} sans fichier : saisies manuelles sur Strava, ignorées)" if manquants else "") + ".")
    print(f"→ {cible} ({cible.stat().st_size / 1e6:.1f} Mo) : à importer dans Atelier Fitness.")


if __name__ == "__main__":
    main()
