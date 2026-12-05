ALTER TABLE places ADD COLUMN duration INTEGER NOT NULL DEFAULT 60; -- minutes spent there
ALTER TABLE places ADD COLUMN hours TEXT;                            -- OSM opening_hours syntax
ALTER TABLE places ADD COLUMN osm TEXT;                              -- e.g. "node/123"
ALTER TABLE expenses ADD COLUMN payers TEXT;                         -- JSON {travelerId: minor units} when several people paid

CREATE TABLE reservations (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,          -- hotel | flight | train | bus | car | activity | restaurant | other
  title TEXT NOT NULL,
  confirmation TEXT NOT NULL DEFAULT '',
  starts TEXT,                 -- YYYY-MM-DD or YYYY-MM-DDTHH:MM
  ends TEXT,
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_reservations_trip ON reservations(trip_id, starts);

CREATE TABLE checklist_items (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  list TEXT NOT NULL,          -- packing | todo
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_checklist_trip ON checklist_items(trip_id, list, position);
