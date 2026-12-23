-- GEFI-INT-04.04 (#1623): rights history, URL/revision identity and human deduplication decisions.
-- Forward migration on top of 0001. Same rules as 0001: no transaction statements, and every key carries project_id.

-- Every rights decision ever made, in order. `rights` keeps the current decision; this table keeps them all.
CREATE TABLE rights_history (
  project_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  right_kind TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  decision TEXT NOT NULL CHECK (decision IN ('granted', 'denied', 'unknown')),
  basis TEXT NOT NULL,
  decided_by TEXT NOT NULL,
  decided_at TEXT NOT NULL,
  PRIMARY KEY (project_id, artifact_id, right_kind, seq),
  FOREIGN KEY (project_id, artifact_id) REFERENCES artifacts (project_id, artifact_id)
) STRICT;

CREATE TRIGGER rights_history_on_insert AFTER INSERT ON rights
BEGIN
  INSERT INTO rights_history VALUES (NEW.project_id, NEW.artifact_id, NEW.right_kind,
    1 + (SELECT count(*) FROM rights_history h WHERE h.project_id = NEW.project_id AND h.artifact_id = NEW.artifact_id
         AND h.right_kind = NEW.right_kind),
    NEW.decision, NEW.basis, NEW.decided_by, NEW.decided_at);
END;

CREATE TRIGGER rights_history_on_update AFTER UPDATE ON rights
BEGIN
  INSERT INTO rights_history VALUES (NEW.project_id, NEW.artifact_id, NEW.right_kind,
    1 + (SELECT count(*) FROM rights_history h WHERE h.project_id = NEW.project_id AND h.artifact_id = NEW.artifact_id
         AND h.right_kind = NEW.right_kind),
    NEW.decision, NEW.basis, NEW.decided_by, NEW.decided_at);
END;

CREATE TRIGGER rights_no_delete BEFORE DELETE ON rights
BEGIN
  SELECT RAISE(ABORT, 'rights_history_preserved');
END;

CREATE TRIGGER rights_history_append_only_update BEFORE UPDATE ON rights_history
BEGIN
  SELECT RAISE(ABORT, 'rights_history_preserved');
END;

CREATE TRIGGER rights_history_append_only_delete BEFORE DELETE ON rights_history
BEGIN
  SELECT RAISE(ABORT, 'rights_history_preserved');
END;

-- Where an artifact came from: a normalized URL and the revision observed there. Two revisions of one URL are two
-- artifacts with two rows here, and neither replaces the other.
CREATE TABLE artifact_sources (
  project_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  canonical_url TEXT NOT NULL CHECK (length(canonical_url) BETWEEN 1 AND 2048),
  revision TEXT NOT NULL CHECK (length(revision) BETWEEN 1 AND 256),
  PRIMARY KEY (project_id, artifact_id),
  UNIQUE (project_id, canonical_url, revision),
  FOREIGN KEY (project_id, artifact_id) REFERENCES artifacts (project_id, artifact_id)
) STRICT;

-- A possible duplicate pair, waiting for a person. Nothing is merged automatically: only a recorded human decision
-- resolves a candidate, and a recorded decision cannot be changed.
CREATE TABLE dedup_candidates (
  project_id TEXT NOT NULL,
  left_id TEXT NOT NULL,
  right_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('same_url_new_revision', 'similar_content')),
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

CREATE TRIGGER dedup_decision_final BEFORE UPDATE ON dedup_candidates
WHEN OLD.status <> 'pending'
BEGIN
  SELECT RAISE(ABORT, 'dedup_decision_final');
END;

CREATE INDEX artifact_sources_by_url ON artifact_sources (project_id, canonical_url);
