CREATE TABLE trips (
  id TEXT PRIMARY KEY,
  edit_token TEXT NOT NULL UNIQUE,
  view_token TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  start_date TEXT,
  days INTEGER NOT NULL DEFAULT 3,
  rev INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE places (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  day INTEGER,              -- NULL = unscheduled "ideas" list, otherwise 1..trips.days
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lng REAL NOT NULL,        -- always WGS-84
  time TEXT,                -- "HH:MM"
  notes TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_places_trip ON places(trip_id, day, position);
