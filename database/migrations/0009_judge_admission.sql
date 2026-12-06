-- Admission is shared across all match rooms in this Worker environment.
CREATE TABLE judge_admissions (
  id TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  released INTEGER NOT NULL DEFAULT 0 CHECK (released IN (0, 1))
);
CREATE INDEX judge_admissions_started ON judge_admissions(started_at);
