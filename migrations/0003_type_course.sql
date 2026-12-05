-- Type de course : pente sur tapis (en %), en plus de tapis / extérieur.
ALTER TABLE activities ADD COLUMN incline_pct REAL;

-- Avec GPS, c'est forcément une course en extérieur.
UPDATE activities SET indoor = 0 WHERE has_gps = 1;

-- Séances sans GPS d'environ 10 min à allure lente (> 9:00/km) : de la pente sur tapis (15 % par défaut).
UPDATE activities SET indoor = 1, incline_pct = 15, ascent_m = ROUND(distance_m * 0.15)
WHERE sport = 'running' AND has_gps = 0 AND duration_s BETWEEN 300 AND 1200
  AND distance_m > 0 AND duration_s / (distance_m / 1000.0) > 540;

-- Les séances antérieures à l'envoi vers Strava y sont déjà : on les marque comme envoyées.
UPDATE activities SET strava_status = 'manual' WHERE strava_status IS NULL;
