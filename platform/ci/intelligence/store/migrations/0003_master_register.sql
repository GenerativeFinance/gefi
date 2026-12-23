-- GEFI-INT-04.03 (#1622): Master Register import, staging and historical identity crosswalk.
-- Forward-only. A register row is kept exactly as received (fields_json). Identifiers are stored as written: no
-- case folding or trimming beyond the importer's outer whitespace strip, so historical research IDs survive intact.

CREATE TABLE register_resources (
  project_id TEXT NOT NULL,
  resource_id TEXT NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 128),
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json)),
  fields_sha256 TEXT NOT NULL CHECK (length(fields_sha256) = 64 AND fields_sha256 NOT GLOB '*[^0-9a-f]*'),
  first_batch_id TEXT NOT NULL,
  last_batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, resource_id),
  FOREIGN KEY (project_id, first_batch_id) REFERENCES batches (project_id, batch_id),
  FOREIGN KEY (project_id, last_batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- Evidence always names a resource of the same project: an orphan cannot be stored.
CREATE TABLE register_evidence (
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL CHECK (length(evidence_id) BETWEEN 1 AND 128),
  resource_id TEXT NOT NULL,
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json)),
  fields_sha256 TEXT NOT NULL CHECK (length(fields_sha256) = 64 AND fields_sha256 NOT GLOB '*[^0-9a-f]*'),
  first_batch_id TEXT NOT NULL,
  last_batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, evidence_id),
  FOREIGN KEY (project_id, resource_id) REFERENCES register_resources (project_id, resource_id),
  FOREIGN KEY (project_id, first_batch_id) REFERENCES batches (project_id, batch_id),
  FOREIGN KEY (project_id, last_batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

CREATE INDEX register_evidence_by_resource ON register_evidence (project_id, resource_id);

-- Every distinct content a record has had, with the batch that first brought it. Append-only.
CREATE TABLE register_versions (
  project_id TEXT NOT NULL,
  record_kind TEXT NOT NULL CHECK (record_kind IN ('resource', 'evidence')),
  record_id TEXT NOT NULL,
  fields_sha256 TEXT NOT NULL CHECK (length(fields_sha256) = 64 AND fields_sha256 NOT GLOB '*[^0-9a-f]*'),
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json)),
  batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, record_kind, record_id, fields_sha256),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- Historical identifier -> current record. Immutable once written: a historical ID never moves to another record.
CREATE TABLE register_crosswalk (
  project_id TEXT NOT NULL,
  namespace TEXT NOT NULL CHECK (length(namespace) BETWEEN 1 AND 64),
  historical_id TEXT NOT NULL CHECK (length(historical_id) BETWEEN 1 AND 128),
  record_kind TEXT NOT NULL CHECK (record_kind IN ('resource', 'evidence')),
  record_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, namespace, historical_id),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- Rows the importer would not admit, kept verbatim with the reason, so nothing is dropped silently.
CREATE TABLE register_staging (
  project_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  tab TEXT NOT NULL CHECK (tab IN ('resources', 'evidence')),
  row_number INTEGER NOT NULL CHECK (row_number >= 2),
  reason TEXT NOT NULL CHECK (reason IN ('column_count', 'formula_injection', 'cell_too_long', 'required_missing',
    'identifier_invalid', 'duplicate_in_batch', 'historical_id_conflict', 'orphan_evidence')),
  detail TEXT NOT NULL,
  raw_json TEXT NOT NULL CHECK (json_valid(raw_json)),
  PRIMARY KEY (project_id, batch_id, tab, row_number),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

CREATE TRIGGER register_crosswalk_target_exists BEFORE INSERT ON register_crosswalk
WHEN NOT EXISTS (SELECT 1 FROM register_resources r WHERE NEW.record_kind = 'resource'
                   AND r.project_id = NEW.project_id AND r.resource_id = NEW.record_id)
 AND NOT EXISTS (SELECT 1 FROM register_evidence e WHERE NEW.record_kind = 'evidence'
                   AND e.project_id = NEW.project_id AND e.evidence_id = NEW.record_id)
BEGIN SELECT RAISE(ABORT, 'crosswalk_target_missing'); END;

CREATE TRIGGER register_crosswalk_immutable BEFORE UPDATE ON register_crosswalk
BEGIN SELECT RAISE(ABORT, 'crosswalk_immutable'); END;

CREATE TRIGGER register_crosswalk_no_delete BEFORE DELETE ON register_crosswalk
BEGIN SELECT RAISE(ABORT, 'crosswalk_immutable'); END;

CREATE TRIGGER register_versions_no_update BEFORE UPDATE ON register_versions
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;

CREATE TRIGGER register_versions_no_delete BEFORE DELETE ON register_versions
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;

CREATE TRIGGER register_resources_no_delete BEFORE DELETE ON register_resources
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;

CREATE TRIGGER register_evidence_no_delete BEFORE DELETE ON register_evidence
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;

CREATE TRIGGER register_staging_no_update BEFORE UPDATE ON register_staging
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;

CREATE TRIGGER register_staging_no_delete BEFORE DELETE ON register_staging
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;
