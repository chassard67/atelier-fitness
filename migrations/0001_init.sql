CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  sport TEXT NOT NULL,
  start_ts INTEGER NOT NULL,
  duration_s REAL NOT NULL,
  distance_m REAL NOT NULL,
  ascent_m REAL,
  avg_hr INTEGER,
  max_hr INTEGER,
  best5k_s REAL,
  best10k_s REAL,
  best21k_s REAL,
  splits_json TEXT,
  raw_key TEXT,
  track_key TEXT,
  source TEXT NOT NULL CHECK (source IN ('share', 'history')),
  strava_status TEXT,
  strava_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX activities_start ON activities (start_ts);

CREATE TABLE weights (
  ts INTEGER PRIMARY KEY,
  weight_kg REAL NOT NULL,
  impedance INTEGER,
  bmi REAL,
  fat_pct REAL,
  water_pct REAL,
  muscle_kg REAL,
  bone_kg REAL,
  visceral_fat REAL,
  bmr_kcal REAL,
  source TEXT NOT NULL CHECK (source IN ('scale', 'manual', 'history')),
  created_at INTEGER NOT NULL
);

CREATE TABLE daily (
  date TEXT PRIMARY KEY,
  steps INTEGER,
  rhr INTEGER,
  sleep_min INTEGER
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
