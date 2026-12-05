ALTER TABLE trips ADD COLUMN home_currency TEXT;

CREATE TABLE travelers (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX idx_travelers_trip ON travelers(trip_id, position);

-- One row per expense; items/adjustments are JSON so the whole expense is saved atomically.
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  currency TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL,
  adjustments TEXT NOT NULL DEFAULT '[]',
  rate REAL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_expenses_trip ON expenses(trip_id, date);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  date TEXT NOT NULL,
  rate REAL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_payments_trip ON payments(trip_id);
