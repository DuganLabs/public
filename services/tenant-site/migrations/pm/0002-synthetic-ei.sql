-- Isolated rehearsal only. Imports replace pm_task, so anchor work to the
-- immutable import event instead of editing the Git projection.
CREATE TABLE pm_ei_task (
  tenant_id INTEGER NOT NULL,
  task_key TEXT NOT NULL,
  import_version INTEGER NOT NULL,
  queued_at INTEGER NOT NULL CHECK (queued_at >= 0),
  fence INTEGER NOT NULL DEFAULT 0 CHECK (fence >= 0),
  worker TEXT,
  claim_version INTEGER,
  claimed_at INTEGER,
  lease_until INTEGER,
  completed_at INTEGER,
  receipt TEXT,
  PRIMARY KEY (tenant_id, task_key),
  FOREIGN KEY (tenant_id, import_version) REFERENCES pm_task_event(tenant_id, new_version),
  FOREIGN KEY (tenant_id, claim_version) REFERENCES pm_task_event(tenant_id, new_version),
  CHECK ((fence = 0 AND worker IS NULL AND claim_version IS NULL AND claimed_at IS NULL AND lease_until IS NULL)
      OR (fence > 0 AND worker IS NOT NULL AND claim_version IS NOT NULL AND claimed_at IS NOT NULL
          AND lease_until IS NOT NULL AND claimed_at >= queued_at AND lease_until > claimed_at)),
  CHECK ((completed_at IS NULL AND receipt IS NULL)
      OR (fence > 0 AND completed_at IS NOT NULL AND completed_at >= claimed_at
          AND completed_at < lease_until AND receipt IS NOT NULL AND receipt = 'retain-baseline'))
);

-- A completed task is its own immutable receipt. Ignore redelivery even
-- under INSERT OR REPLACE, which can otherwise bypass a delete trigger.
CREATE TRIGGER pm_ei_deduplicate BEFORE INSERT ON pm_ei_task
WHEN EXISTS (SELECT 1 FROM pm_ei_task WHERE tenant_id = NEW.tenant_id AND task_key = NEW.task_key)
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER pm_ei_freeze BEFORE UPDATE ON pm_ei_task
WHEN OLD.completed_at IS NOT NULL OR NEW.tenant_id != OLD.tenant_id OR NEW.task_key != OLD.task_key
BEGIN SELECT RAISE(ABORT, 'immutable EI receipt or task key'); END;
-- Deleting even an unfinished lease would let redelivery reset its fence.
CREATE TRIGGER pm_ei_keep_task BEFORE DELETE ON pm_ei_task
BEGIN SELECT RAISE(ABORT, 'immutable EI task history'); END;
