-- Studio generations per UTC day, for the daily spend cap in worker/studio.ts.
CREATE TABLE IF NOT EXISTS studio_usage (
  day TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);
