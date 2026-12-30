-- Isolated PM mirror migration: no production binding or authority switch.
-- Legacy Git stays authoritative until a later reviewed fence/cutover migration.
CREATE TABLE pm_authority (
  tenant_id INTEGER PRIMARY KEY REFERENCES tenants(id),
  mode TEXT NOT NULL DEFAULT 'legacy' CHECK (mode='legacy'),
  epoch INTEGER NOT NULL CHECK (epoch=1),
  version INTEGER NOT NULL CHECK (version>=1),
  import_sha TEXT NOT NULL CHECK (length(import_sha)=40),
  import_digest TEXT NOT NULL CHECK (length(import_digest)=64),
  apps_json TEXT NOT NULL CHECK (json_valid(apps_json) AND json_type(apps_json)='array')
);
CREATE TABLE pm_task (
  tenant_id INTEGER NOT NULL REFERENCES pm_authority(tenant_id),
  app TEXT NOT NULL,
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version>=1),
  definition_json TEXT NOT NULL CHECK (json_valid(definition_json) AND json_type(definition_json)='object'),
  PRIMARY KEY (tenant_id,app,id)
);
CREATE TABLE pm_task_event (
  tenant_id INTEGER NOT NULL REFERENCES tenants(id),
  event_id TEXT NOT NULL CHECK (length(event_id)=64),
  epoch INTEGER NOT NULL CHECK (epoch=1),
  expected_version INTEGER NOT NULL CHECK (expected_version>=0),
  new_version INTEGER NOT NULL CHECK (new_version=expected_version+1),
  actor TEXT NOT NULL CHECK (length(actor) BETWEEN 1 AND 200),
  event_type TEXT NOT NULL CHECK (event_type='import'),
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  source_sha TEXT NOT NULL CHECK (length(source_sha)=40),
  provenance_digest TEXT NOT NULL CHECK (length(provenance_digest)=64),
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json) AND json_type(snapshot_json)='array'),
  PRIMARY KEY (tenant_id,event_id),
  UNIQUE (tenant_id,source_sha),
  UNIQUE (tenant_id,new_version)
);
-- Events are append-only; the same transaction updates the mirror projection.
CREATE TRIGGER pm_event_no_update BEFORE UPDATE ON pm_task_event
BEGIN SELECT RAISE(ABORT,'pm events are immutable'); END;
CREATE TRIGGER pm_event_no_delete BEFORE DELETE ON pm_task_event
BEGIN SELECT RAISE(ABORT,'pm events are immutable'); END;
CREATE TRIGGER pm_event_import_guard BEFORE INSERT ON pm_task_event
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM tenants WHERE id=NEW.tenant_id AND slug='duganlabs'
  ) THEN RAISE(ABORT,'pm import scope') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM pm_task_event
    WHERE tenant_id=NEW.tenant_id AND (event_id=NEW.event_id OR source_sha=NEW.source_sha OR new_version=NEW.new_version))
    THEN RAISE(ABORT,'pm event already exists') END;
  SELECT CASE WHEN COALESCE((SELECT version FROM pm_authority WHERE tenant_id=NEW.tenant_id AND mode='legacy' AND epoch=NEW.epoch),0)!=NEW.expected_version
    THEN RAISE(ABORT,'pm import version conflict') END;
END;
CREATE TRIGGER pm_event_project AFTER INSERT ON pm_task_event
BEGIN
  INSERT INTO pm_authority(tenant_id,mode,epoch,version,import_sha,import_digest,apps_json)
    VALUES(NEW.tenant_id,'legacy',NEW.epoch,NEW.new_version,NEW.source_sha,NEW.provenance_digest,
      (SELECT json_group_array(json_extract(value,'$.app')) FROM json_each(NEW.snapshot_json)))
    ON CONFLICT(tenant_id) DO UPDATE SET version=excluded.version,import_sha=excluded.import_sha,
      import_digest=excluded.import_digest,apps_json=excluded.apps_json;
  DELETE FROM pm_task WHERE tenant_id=NEW.tenant_id;
  INSERT INTO pm_task(tenant_id,app,id,version,definition_json)
    SELECT NEW.tenant_id,json_extract(a.value,'$.app'),json_extract(t.value,'$.id'),NEW.new_version,t.value
      FROM json_each(NEW.snapshot_json) a, json_each(a.value,'$.tasks') t;
END;
