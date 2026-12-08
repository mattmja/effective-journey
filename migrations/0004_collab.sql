-- Per-day settings, e.g. {"2": {"base": "<placeId>"}}; a day without a base uses the previous day's hotel
ALTER TABLE trips ADD COLUMN day_meta TEXT NOT NULL DEFAULT '{}';

-- Likes on places (who wants to go where)
CREATE TABLE votes (
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  traveler_id TEXT NOT NULL REFERENCES travelers(id) ON DELETE CASCADE,
  PRIMARY KEY (place_id, traveler_id)
);
CREATE INDEX idx_votes_trip ON votes(trip_id);

-- What changed, by whom (server-written)
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  who TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL
);
CREATE INDEX idx_activity_trip ON activity(trip_id, id);

-- Saved copies of the whole trip, taken automatically before edits (at most one per 30 minutes)
CREATE TABLE snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  who TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL
);
CREATE INDEX idx_snapshots_trip ON snapshots(trip_id, id);
