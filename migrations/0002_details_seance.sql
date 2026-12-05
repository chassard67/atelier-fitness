-- Détails de séance : GPS présent, pas, longueur de pas, tapis/salle, corrections manuelles.
ALTER TABLE activities ADD COLUMN has_gps INTEGER;
ALTER TABLE activities ADD COLUMN steps INTEGER;
ALTER TABLE activities ADD COLUMN stride_m REAL;
ALTER TABLE activities ADD COLUMN indoor INTEGER;
ALTER TABLE activities ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;
