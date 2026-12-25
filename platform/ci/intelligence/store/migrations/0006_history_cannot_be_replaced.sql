-- GEFI-INT-04 (#1620, #1622, #1623): close the ways recorded history could still be rewritten. Forward-only.
--
-- 1. INSERT OR REPLACE deletes the old row without firing a BEFORE DELETE trigger, so every "immutable" table could be
--    rewritten by one statement. An insert over an existing key is now refused as a duplicate, whatever its conflict
--    clause. ON CONFLICT DO NOTHING is refused too: callers look first.
-- 2. The same bytes seen at a second revision, and different bytes seen at one revision, are both evidence. The source
--    table and the candidate reasons are rebuilt to hold them.
-- 3. A dedup candidate, a target of an alias, and a register identifier can no longer be deleted or renamed.
-- 4. A withdrawn artifact stays withdrawn.

DROP INDEX artifact_sources_by_url;

CREATE TABLE artifact_sources_next (
  project_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  canonical_url TEXT NOT NULL CHECK (length(canonical_url) BETWEEN 1 AND 2048),
  revision TEXT NOT NULL CHECK (length(revision) BETWEEN 1 AND 256),
  PRIMARY KEY (project_id, artifact_id, canonical_url, revision),
  FOREIGN KEY (project_id, artifact_id) REFERENCES artifacts (project_id, artifact_id)
) STRICT;

INSERT INTO artifact_sources_next (project_id, artifact_id, canonical_url, revision)
SELECT project_id, artifact_id, canonical_url, revision FROM artifact_sources;

DROP TABLE artifact_sources;

ALTER TABLE artifact_sources_next RENAME TO artifact_sources;

CREATE INDEX artifact_sources_by_url ON artifact_sources (project_id, canonical_url);

DROP TRIGGER dedup_decision_final;

CREATE TABLE dedup_candidates_next (
  project_id TEXT NOT NULL,
  left_id TEXT NOT NULL,
  right_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('same_url_new_revision', 'same_revision_conflict', 'similar_content')),
  score REAL NOT NULL CHECK (score >= 0 AND score <= 1),
  status TEXT NOT NULL CHECK (status IN ('pending', 'same_work', 'distinct', 'newer_revision')),
  decided_by TEXT,
  decided_at TEXT,
  PRIMARY KEY (project_id, left_id, right_id),
  CHECK (left_id < right_id),
  CHECK ((status = 'pending') = (decided_by IS NULL AND decided_at IS NULL)),
  FOREIGN KEY (project_id, left_id) REFERENCES artifacts (project_id, artifact_id),
  FOREIGN KEY (project_id, right_id) REFERENCES artifacts (project_id, artifact_id)
) STRICT;

INSERT INTO dedup_candidates_next (project_id, left_id, right_id, reason, score, status, decided_by, decided_at)
SELECT project_id, left_id, right_id, reason, score, status, decided_by, decided_at FROM dedup_candidates;

DROP TABLE dedup_candidates;

ALTER TABLE dedup_candidates_next RENAME TO dedup_candidates;

-- Only a pending candidate may change, and only its decision columns.
CREATE TRIGGER dedup_decision_final BEFORE UPDATE ON dedup_candidates
WHEN OLD.status <> 'pending' OR NEW.project_id IS NOT OLD.project_id OR NEW.left_id IS NOT OLD.left_id
  OR NEW.right_id IS NOT OLD.right_id OR NEW.reason IS NOT OLD.reason OR NEW.score IS NOT OLD.score
BEGIN SELECT RAISE(ABORT, 'dedup_decision_final'); END;

CREATE TRIGGER dedup_candidates_no_delete BEFORE DELETE ON dedup_candidates
BEGIN SELECT RAISE(ABORT, 'dedup_decision_final'); END;

CREATE TRIGGER artifact_sources_no_update BEFORE UPDATE ON artifact_sources
BEGIN SELECT RAISE(ABORT, 'source_history_preserved'); END;

CREATE TRIGGER artifact_sources_no_delete BEFORE DELETE ON artifact_sources
BEGIN SELECT RAISE(ABORT, 'source_history_preserved'); END;

CREATE TRIGGER artifacts_withdrawal_final BEFORE UPDATE OF storage_state ON artifacts
WHEN OLD.storage_state = 'withdrawn' AND NEW.storage_state IS NOT OLD.storage_state
BEGIN SELECT RAISE(ABORT, 'artifact_withdrawn_final'); END;

CREATE TRIGGER artifacts_alias_target_kept BEFORE DELETE ON artifacts
WHEN EXISTS (SELECT 1 FROM aliases a WHERE a.project_id = OLD.project_id AND a.entity_kind = 'artifact'
             AND a.entity_id = OLD.artifact_id)
BEGIN SELECT RAISE(ABORT, 'alias_immutable'); END;

CREATE TRIGGER claims_alias_target_kept BEFORE DELETE ON claims
WHEN EXISTS (SELECT 1 FROM aliases a WHERE a.project_id = OLD.project_id AND a.entity_kind = 'claim'
             AND a.entity_id = OLD.claim_id)
BEGIN SELECT RAISE(ABORT, 'alias_immutable'); END;

CREATE TRIGGER claims_identity_immutable BEFORE UPDATE OF project_id, claim_id ON claims
WHEN EXISTS (SELECT 1 FROM aliases a WHERE a.project_id = OLD.project_id AND a.entity_kind = 'claim'
             AND a.entity_id = OLD.claim_id)
BEGIN SELECT RAISE(ABORT, 'alias_immutable'); END;

CREATE TRIGGER evidence_alias_target_kept BEFORE DELETE ON evidence
WHEN EXISTS (SELECT 1 FROM aliases a WHERE a.project_id = OLD.project_id AND a.entity_kind = 'evidence'
             AND a.entity_id = OLD.evidence_id)
BEGIN SELECT RAISE(ABORT, 'alias_immutable'); END;

CREATE TRIGGER evidence_identity_immutable BEFORE UPDATE OF project_id, evidence_id ON evidence
WHEN EXISTS (SELECT 1 FROM aliases a WHERE a.project_id = OLD.project_id AND a.entity_kind = 'evidence'
             AND a.entity_id = OLD.evidence_id)
BEGIN SELECT RAISE(ABORT, 'alias_immutable'); END;

CREATE TRIGGER register_resources_identity_immutable BEFORE UPDATE OF project_id, resource_id ON register_resources
WHEN NEW.project_id IS NOT OLD.project_id OR NEW.resource_id IS NOT OLD.resource_id
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;

CREATE TRIGGER register_evidence_identity_immutable BEFORE UPDATE OF project_id, evidence_id ON register_evidence
WHEN NEW.project_id IS NOT OLD.project_id OR NEW.evidence_id IS NOT OLD.evidence_id
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;

-- One guard per table, over its primary key and any other unique key.
CREATE TRIGGER projects_no_replace BEFORE INSERT ON projects
WHEN EXISTS (SELECT 1 FROM projects x WHERE x.project_id = NEW.project_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER projects_immutable BEFORE UPDATE ON projects
BEGIN SELECT RAISE(ABORT, 'project_immutable'); END;

CREATE TRIGGER batches_no_replace BEFORE INSERT ON batches
WHEN EXISTS (SELECT 1 FROM batches x WHERE x.project_id = NEW.project_id AND (x.batch_id = NEW.batch_id OR x.input_sha256 = NEW.input_sha256))
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER artifacts_no_replace BEFORE INSERT ON artifacts
WHEN EXISTS (SELECT 1 FROM artifacts x WHERE x.project_id = NEW.project_id AND (x.artifact_id = NEW.artifact_id OR x.sha256 = NEW.sha256))
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER claims_no_replace BEFORE INSERT ON claims
WHEN EXISTS (SELECT 1 FROM claims x WHERE x.project_id = NEW.project_id AND x.claim_id = NEW.claim_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER evidence_no_replace BEFORE INSERT ON evidence
WHEN EXISTS (SELECT 1 FROM evidence x WHERE x.project_id = NEW.project_id AND x.evidence_id = NEW.evidence_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER rights_no_replace BEFORE INSERT ON rights
WHEN EXISTS (SELECT 1 FROM rights x WHERE x.project_id = NEW.project_id AND x.artifact_id = NEW.artifact_id AND x.right_kind = NEW.right_kind)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER rights_history_no_replace BEFORE INSERT ON rights_history
WHEN EXISTS (SELECT 1 FROM rights_history x WHERE x.project_id = NEW.project_id AND x.artifact_id = NEW.artifact_id AND x.right_kind = NEW.right_kind AND x.seq = NEW.seq)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER aliases_no_replace BEFORE INSERT ON aliases
WHEN EXISTS (SELECT 1 FROM aliases x WHERE x.project_id = NEW.project_id AND x.namespace = NEW.namespace AND x.alias = NEW.alias)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER receipts_no_replace BEFORE INSERT ON receipts
WHEN EXISTS (SELECT 1 FROM receipts x WHERE x.project_id = NEW.project_id AND x.receipt_id = NEW.receipt_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER artifact_sources_no_replace BEFORE INSERT ON artifact_sources
WHEN EXISTS (SELECT 1 FROM artifact_sources x WHERE x.project_id = NEW.project_id AND x.artifact_id = NEW.artifact_id AND x.canonical_url = NEW.canonical_url AND x.revision = NEW.revision)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER dedup_candidates_no_replace BEFORE INSERT ON dedup_candidates
WHEN EXISTS (SELECT 1 FROM dedup_candidates x WHERE x.project_id = NEW.project_id AND x.left_id = NEW.left_id AND x.right_id = NEW.right_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER register_resources_no_replace BEFORE INSERT ON register_resources
WHEN EXISTS (SELECT 1 FROM register_resources x WHERE x.project_id = NEW.project_id AND x.resource_id = NEW.resource_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER register_evidence_no_replace BEFORE INSERT ON register_evidence
WHEN EXISTS (SELECT 1 FROM register_evidence x WHERE x.project_id = NEW.project_id AND x.evidence_id = NEW.evidence_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER register_versions_no_replace BEFORE INSERT ON register_versions
WHEN EXISTS (SELECT 1 FROM register_versions x WHERE x.project_id = NEW.project_id AND x.record_kind = NEW.record_kind AND x.record_id = NEW.record_id AND x.fields_sha256 = NEW.fields_sha256)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER register_crosswalk_no_replace BEFORE INSERT ON register_crosswalk
WHEN EXISTS (SELECT 1 FROM register_crosswalk x WHERE x.project_id = NEW.project_id AND x.namespace = NEW.namespace AND x.historical_id = NEW.historical_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER register_staging_no_replace BEFORE INSERT ON register_staging
WHEN EXISTS (SELECT 1 FROM register_staging x WHERE x.project_id = NEW.project_id AND x.batch_id = NEW.batch_id AND x.tab = NEW.tab AND x.row_number = NEW.row_number)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER register_merge_proposals_no_replace BEFORE INSERT ON register_merge_proposals
WHEN EXISTS (SELECT 1 FROM register_merge_proposals x WHERE x.project_id = NEW.project_id AND x.from_id = NEW.from_id AND x.to_id = NEW.to_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;
