-- GEFI-INT-04.01 (#1620): intelligence metadata and provenance, schema gefi.intel-store.v1.
-- Target: the isolated `gefi-intel-metadata` D1 database declared in
-- infrastructure/cloudflare/intelligence/isolation.v1.json (#1667). It is never applied to a product database.
-- D1 and SQLite share this dialect. The file holds no BEGIN or COMMIT: the runner, or D1's own migration batch,
-- applies it as one transaction. Forward-only: a change is a new numbered file, never an edit to this one.
--
-- Isolation rule: every row carries project_id, and every reference is a composite foreign key that includes
-- project_id. A row can therefore never point at an entity in another project.

CREATE TABLE projects (
  project_id TEXT PRIMARY KEY
    CHECK (length(project_id) BETWEEN 1 AND 64 AND project_id NOT GLOB '*[^a-z0-9-]*'),
  created_at TEXT NOT NULL
) STRICT;

-- One import or ingestion run. Rows written by a batch name it, so every row traces to the input that produced it.
CREATE TABLE batches (
  project_id TEXT NOT NULL REFERENCES projects (project_id),
  batch_id TEXT NOT NULL CHECK (length(batch_id) BETWEEN 1 AND 128),
  source TEXT NOT NULL CHECK (length(source) > 0),
  source_revision TEXT NOT NULL CHECK (length(source_revision) > 0),
  input_sha256 TEXT NOT NULL CHECK (length(input_sha256) = 64 AND input_sha256 NOT GLOB '*[^0-9a-f]*'),
  state TEXT NOT NULL CHECK (state IN ('staged', 'committed', 'failed')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, batch_id),
  -- The same input bytes imported twice into one project is the same batch, never a second copy.
  UNIQUE (project_id, input_sha256)
) STRICT;

-- An immutable byte sequence, identified by its SHA-256. The bytes live in content-addressed R2 (#1621).
CREATE TABLE artifacts (
  project_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL CHECK (length(artifact_id) BETWEEN 1 AND 128),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  media_type TEXT NOT NULL CHECK (length(media_type) > 0),
  storage_state TEXT NOT NULL CHECK (storage_state IN ('quarantine', 'approved', 'withdrawn')),
  batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, artifact_id),
  UNIQUE (project_id, sha256),
  FOREIGN KEY (project_id) REFERENCES projects (project_id),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- A statement under research. Contradictory claims are separate rows, and neither is overwritten.
CREATE TABLE claims (
  project_id TEXT NOT NULL,
  claim_id TEXT NOT NULL CHECK (length(claim_id) BETWEEN 1 AND 128),
  statement TEXT NOT NULL CHECK (length(statement) > 0),
  status TEXT NOT NULL CHECK (status IN ('asserted', 'contested', 'retracted')),
  batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, claim_id),
  FOREIGN KEY (project_id) REFERENCES projects (project_id),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- Links a claim to the artifact that bears on it. Both references are mandatory, so orphan evidence cannot exist.
CREATE TABLE evidence (
  project_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL CHECK (length(evidence_id) BETWEEN 1 AND 128),
  claim_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  locator TEXT NOT NULL CHECK (length(locator) > 0),
  stance TEXT NOT NULL CHECK (stance IN ('supports', 'contradicts', 'context')),
  batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, evidence_id),
  FOREIGN KEY (project_id, claim_id) REFERENCES claims (project_id, claim_id),
  FOREIGN KEY (project_id, artifact_id) REFERENCES artifacts (project_id, artifact_id),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- One decision per artifact and right. `unknown` is a recorded state, not a missing row. Policy (#1623) treats
-- both an `unknown` decision and an absent row as a denial.
CREATE TABLE rights (
  project_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  right_kind TEXT NOT NULL
    CHECK (right_kind IN ('storage', 'index', 'rag', 'commercial', 'training', 'redistribution')),
  decision TEXT NOT NULL CHECK (decision IN ('granted', 'denied', 'unknown')),
  basis TEXT NOT NULL CHECK (length(basis) > 0),
  decided_by TEXT NOT NULL CHECK (length(decided_by) > 0),
  decided_at TEXT NOT NULL,
  PRIMARY KEY (project_id, artifact_id, right_kind),
  FOREIGN KEY (project_id, artifact_id) REFERENCES artifacts (project_id, artifact_id)
) STRICT;

-- Historical identifiers (Master Register IDs, earlier research IDs, URLs) mapped to the current entity.
-- An alias is never reassigned: once a namespace and alias pair is written, it keeps its target.
CREATE TABLE aliases (
  project_id TEXT NOT NULL,
  namespace TEXT NOT NULL CHECK (length(namespace) BETWEEN 1 AND 64),
  alias TEXT NOT NULL CHECK (length(alias) BETWEEN 1 AND 512),
  entity_kind TEXT NOT NULL CHECK (entity_kind IN ('artifact', 'claim', 'evidence')),
  entity_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  PRIMARY KEY (project_id, namespace, alias),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- Append-only record of each write: what was written, by which batch, and the digest of the payload.
CREATE TABLE receipts (
  project_id TEXT NOT NULL,
  receipt_id TEXT NOT NULL CHECK (length(receipt_id) BETWEEN 1 AND 128),
  batch_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('batch_committed', 'artifact_stored', 'rights_decided', 'alias_recorded')),
  subject_id TEXT NOT NULL CHECK (length(subject_id) > 0),
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64 AND payload_sha256 NOT GLOB '*[^0-9a-f]*'),
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, receipt_id),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- An alias target is polymorphic, so a foreign key cannot express it. These triggers require the target to exist
-- in the same project. They also refuse to reassign an alias.
CREATE TRIGGER aliases_target_exists BEFORE INSERT ON aliases
WHEN NOT (
  (NEW.entity_kind = 'artifact' AND EXISTS (SELECT 1 FROM artifacts a WHERE a.project_id = NEW.project_id AND a.artifact_id = NEW.entity_id))
  OR (NEW.entity_kind = 'claim' AND EXISTS (SELECT 1 FROM claims c WHERE c.project_id = NEW.project_id AND c.claim_id = NEW.entity_id))
  OR (NEW.entity_kind = 'evidence' AND EXISTS (SELECT 1 FROM evidence e WHERE e.project_id = NEW.project_id AND e.evidence_id = NEW.entity_id))
)
BEGIN
  SELECT RAISE(ABORT, 'alias_target_missing');
END;

CREATE TRIGGER aliases_immutable BEFORE UPDATE ON aliases
BEGIN
  SELECT RAISE(ABORT, 'alias_immutable');
END;

CREATE TRIGGER aliases_no_delete BEFORE DELETE ON aliases
BEGIN
  SELECT RAISE(ABORT, 'alias_immutable');
END;

CREATE TRIGGER receipts_append_only_update BEFORE UPDATE ON receipts
BEGIN
  SELECT RAISE(ABORT, 'receipt_append_only');
END;

CREATE TRIGGER receipts_append_only_delete BEFORE DELETE ON receipts
BEGIN
  SELECT RAISE(ABORT, 'receipt_append_only');
END;

-- An artifact's identity is its bytes: the digest and length never change after insert.
CREATE TRIGGER artifacts_bytes_immutable BEFORE UPDATE OF sha256, bytes, project_id, artifact_id ON artifacts
BEGIN
  SELECT RAISE(ABORT, 'artifact_identity_immutable');
END;

CREATE INDEX evidence_by_claim ON evidence (project_id, claim_id);
CREATE INDEX evidence_by_artifact ON evidence (project_id, artifact_id);
CREATE INDEX aliases_by_entity ON aliases (project_id, entity_kind, entity_id);
CREATE INDEX receipts_by_batch ON receipts (project_id, batch_id);
