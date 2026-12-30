-- Isolated PM schema only. The original epoch describes the import format.
-- The sole writer grant is phase + generation on the same authority row.
ALTER TABLE pm_authority ADD COLUMN phase TEXT NOT NULL DEFAULT 'git' CHECK (phase IN ('git','frozen','d1','export'));
ALTER TABLE pm_authority ADD COLUMN generation INTEGER NOT NULL DEFAULT 1 CHECK (generation BETWEEN 1 AND 9007199254740991);
ALTER TABLE pm_authority ADD COLUMN git_sha TEXT;
ALTER TABLE pm_authority ADD COLUMN git_digest TEXT;
ALTER TABLE pm_authority ADD COLUMN revision INTEGER NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE pm_authority ADD COLUMN edit_digest TEXT;
ALTER TABLE pm_task_event ADD COLUMN writer_generation INTEGER NOT NULL DEFAULT 1;
ALTER TABLE pm_ei_task ADD COLUMN queued_generation INTEGER;
ALTER TABLE pm_ei_task ADD COLUMN claim_generation INTEGER;
ALTER TABLE pm_ei_task ADD COLUMN lease_revision INTEGER NOT NULL DEFAULT 0;

-- A pre-handoff importer has generation 1 only. It cannot resume after
-- rollback, even if the same content and Git revision reappear.
CREATE TRIGGER pm_queue_import BEFORE INSERT ON pm_task_event
WHEN NOT EXISTS (
  SELECT 1 FROM pm_authority a WHERE a.tenant_id=NEW.tenant_id AND a.generation=NEW.writer_generation
    AND ((a.phase='git' AND a.generation=1) OR
      (a.phase='frozen' AND a.git_sha=NEW.source_sha AND a.git_digest=NEW.provenance_digest))
) AND (NEW.writer_generation<>1 OR EXISTS (SELECT 1 FROM pm_authority WHERE tenant_id=NEW.tenant_id))
BEGIN SELECT RAISE(ABORT,'PM import fenced'); END;
CREATE TRIGGER pm_queue_new_snapshot AFTER UPDATE OF version ON pm_authority
WHEN NEW.version<>OLD.version
BEGIN UPDATE pm_authority SET edit_digest=NULL WHERE tenant_id=NEW.tenant_id; END;

-- An edit and its projection commit together. Revisions never reset on import.
CREATE TABLE pm_card_edit (
  tenant_id INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  generation INTEGER NOT NULL,
  version INTEGER NOT NULL,
  actor TEXT NOT NULL CHECK (length(actor) BETWEEN 1 AND 200),
  app TEXT NOT NULL,
  id TEXT NOT NULL,
  definition_json TEXT NOT NULL CHECK (json_valid(definition_json) AND json_extract(definition_json,'$.id') IS id),
  prior_digest TEXT NOT NULL CHECK (length(prior_digest)=64),
  digest TEXT NOT NULL CHECK (length(digest)=64 AND digest<>prior_digest),
  PRIMARY KEY (tenant_id,revision),
  FOREIGN KEY (tenant_id,version) REFERENCES pm_task_event(tenant_id,new_version)
);
CREATE TRIGGER pm_card_edit_guard BEFORE INSERT ON pm_card_edit
WHEN NOT EXISTS (
  SELECT 1 FROM pm_authority a JOIN tenants t ON t.id=a.tenant_id
    JOIN pm_task p ON p.tenant_id=a.tenant_id AND p.version=a.version
    WHERE a.tenant_id=NEW.tenant_id AND t.slug='duganlabs' AND a.phase='d1'
      AND a.generation=NEW.generation AND a.version=NEW.version AND a.revision+1=NEW.revision
      AND COALESCE(a.edit_digest,a.import_digest)=NEW.prior_digest AND p.app=NEW.app AND p.id=NEW.id
)
BEGIN SELECT RAISE(ABORT,'PM edit fenced'); END;
CREATE TRIGGER pm_card_edit_project AFTER INSERT ON pm_card_edit
BEGIN
  UPDATE pm_task SET definition_json=NEW.definition_json
    WHERE tenant_id=NEW.tenant_id AND app=NEW.app AND id=NEW.id;
  UPDATE pm_authority SET revision=NEW.revision,edit_digest=NEW.digest WHERE tenant_id=NEW.tenant_id;
END;
CREATE TRIGGER pm_card_edit_no_update BEFORE UPDATE ON pm_card_edit
BEGIN SELECT RAISE(ABORT,'immutable PM edit'); END;
CREATE TRIGGER pm_card_edit_no_delete BEFORE DELETE ON pm_card_edit
BEGIN SELECT RAISE(ABORT,'immutable PM edit'); END;

-- Require a new revision on every write. An older UPDATE that omits the
-- generation columns would otherwise inherit the previous claim's values.
CREATE TRIGGER pm_queue_observe BEFORE INSERT ON pm_ei_task
WHEN NOT EXISTS (SELECT 1 FROM pm_authority WHERE tenant_id=NEW.tenant_id
  AND phase='d1' AND generation=NEW.queued_generation AND version=NEW.import_version)
BEGIN SELECT RAISE(ABORT,'PM observe fenced'); END;
CREATE TRIGGER pm_queue_lease BEFORE UPDATE ON pm_ei_task
WHEN OLD.completed_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM pm_authority WHERE tenant_id=NEW.tenant_id AND phase='d1'
    AND generation=NEW.claim_generation AND version=NEW.claim_version AND NEW.lease_revision=OLD.lease_revision+1
    AND ((NEW.completed_at IS NULL AND NEW.fence=OLD.fence+1
        AND (OLD.lease_until IS NULL OR NEW.claimed_at>=OLD.lease_until))
      OR (NEW.completed_at IS NOT NULL AND OLD.claim_generation=generation
        AND OLD.claim_version=version AND NEW.worker=OLD.worker AND NEW.fence=OLD.fence
        AND NEW.claimed_at=OLD.claimed_at AND NEW.lease_until=OLD.lease_until))
)
BEGIN SELECT RAISE(ABORT,'PM lease fenced'); END;
