-- GEFI-INT-04.03 (#1622): the live Master Register's Evidence Log has no resource column (read-only audit,
-- 22 Dec 2026), so register evidence may be stored without a resource link. A link that is present must still name
-- a resource of the same project. SQLite cannot relax NOT NULL in place: the table is rebuilt, rows copied as they
-- are, and the triggers that name it are dropped first and re-created after. Forward-only.

DROP TRIGGER register_crosswalk_target_exists;
DROP TRIGGER register_evidence_no_delete;

CREATE TABLE register_evidence_next (
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL CHECK (length(evidence_id) BETWEEN 1 AND 128),
  resource_id TEXT CHECK (resource_id IS NULL OR length(resource_id) BETWEEN 1 AND 128),
  fields_json TEXT NOT NULL CHECK (json_valid(fields_json)),
  fields_sha256 TEXT NOT NULL CHECK (length(fields_sha256) = 64 AND fields_sha256 NOT GLOB '*[^0-9a-f]*'),
  first_batch_id TEXT NOT NULL,
  last_batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, evidence_id),
  FOREIGN KEY (project_id, resource_id) REFERENCES register_resources (project_id, resource_id),
  FOREIGN KEY (project_id, first_batch_id) REFERENCES batches (project_id, batch_id),
  FOREIGN KEY (project_id, last_batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

INSERT INTO register_evidence_next (project_id, evidence_id, resource_id, fields_json, fields_sha256, first_batch_id,
                                    last_batch_id)
SELECT project_id, evidence_id, resource_id, fields_json, fields_sha256, first_batch_id, last_batch_id
FROM register_evidence;

DROP TABLE register_evidence;

ALTER TABLE register_evidence_next RENAME TO register_evidence;

CREATE INDEX register_evidence_by_resource ON register_evidence (project_id, resource_id);

CREATE TRIGGER register_crosswalk_target_exists BEFORE INSERT ON register_crosswalk
WHEN NOT EXISTS (SELECT 1 FROM register_resources r WHERE NEW.record_kind = 'resource'
                   AND r.project_id = NEW.project_id AND r.resource_id = NEW.record_id)
 AND NOT EXISTS (SELECT 1 FROM register_evidence e WHERE NEW.record_kind = 'evidence'
                   AND e.project_id = NEW.project_id AND e.evidence_id = NEW.record_id)
BEGIN SELECT RAISE(ABORT, 'crosswalk_target_missing'); END;

CREATE TRIGGER register_evidence_no_delete BEFORE DELETE ON register_evidence
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;
