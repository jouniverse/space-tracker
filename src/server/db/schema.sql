CREATE TABLE IF NOT EXISTS satellites (
  norad_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  intl_des TEXT,
  object_type TEXT,
  country TEXT,
  launch_date TEXT,
  launch_site TEXT,
  period REAL,
  inclination REAL,
  apogee REAL,
  perigee REAL,
  comment TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tles (
  norad_id INTEGER PRIMARY KEY,
  line1 TEXT NOT NULL,
  line2 TEXT NOT NULL,
  epoch TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_satellites_name ON satellites(name);
CREATE INDEX IF NOT EXISTS idx_satellites_object_type ON satellites(object_type);
CREATE INDEX IF NOT EXISTS idx_satellites_country ON satellites(country);
CREATE INDEX IF NOT EXISTS idx_tles_epoch ON tles(epoch);

-- OSCAR (WMO) satellite instrument data — optional, can be dropped without affecting core app
CREATE TABLE IF NOT EXISTS oscar_satellites (
  oscar_id INTEGER PRIMARY KEY,
  acronym TEXT NOT NULL,
  fullname TEXT,
  description TEXT,
  space_agency TEXT,
  status TEXT,
  orbit TEXT,
  launch_date TEXT,
  instruments_json TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_oscar_acronym ON oscar_satellites(acronym);
