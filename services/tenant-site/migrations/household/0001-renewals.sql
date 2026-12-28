-- HOUSEHOLD_DB only. Each change is a new calendar revision, including
-- an owner confirmation of the existing date or a final stop decision.
CREATE TABLE IF NOT EXISTS household_renewals (
  owner_id TEXT NOT NULL,
  entry_id TEXT NOT NULL CHECK (length(entry_id)=32 AND entry_id NOT GLOB '*[^0-9a-f]*'),
  revision INTEGER NOT NULL CHECK (revision>=1),
  action TEXT NOT NULL CHECK (action IN ('add','update','confirm','stop')),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  next_date TEXT NOT NULL CHECK (length(next_date)=10 AND substr(next_date,1,4)<>'0000'
    AND date(next_date,'+0 days') IS NOT NULL AND date(next_date,'+0 days')=next_date),
  recorded_at INTEGER NOT NULL,
  CHECK ((revision=1)=(action='add')),
  PRIMARY KEY (owner_id,entry_id,revision)
);
CREATE INDEX IF NOT EXISTS household_renewal_history ON household_renewals(owner_id,recorded_at DESC);
