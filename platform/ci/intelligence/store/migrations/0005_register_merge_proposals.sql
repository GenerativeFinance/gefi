-- GEFI-INT-04.03 (#1622): merge proposals from the Master Register's 'Canonical Reconciliation' tab.
-- A row whose 'Canonical candidate' names a different record than its own Agent:Wave:Original ID proposes that the two
-- are the same work. It is a proposal, not a merge: it waits for a named person to decide, the decision is final, and
-- nothing here moves an identifier or writes a crosswalk entry. Both records must be register resources of the same
-- project. Forward-only.

CREATE TABLE register_merge_proposals (
  project_id TEXT NOT NULL,
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (length(disposition) BETWEEN 1 AND 500),
  source_row INTEGER NOT NULL CHECK (source_row >= 2),
  batch_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'same_work', 'distinct')),
  decided_by TEXT,
  decided_at TEXT,
  PRIMARY KEY (project_id, from_id, to_id),
  CHECK (from_id <> to_id),
  CHECK ((status = 'pending') = (decided_by IS NULL AND decided_at IS NULL)),
  CHECK (decided_by IS NULL OR length(trim(decided_by)) > 0),
  FOREIGN KEY (project_id, from_id) REFERENCES register_resources (project_id, resource_id),
  FOREIGN KEY (project_id, to_id) REFERENCES register_resources (project_id, resource_id),
  FOREIGN KEY (project_id, batch_id) REFERENCES batches (project_id, batch_id)
) STRICT;

-- Only a pending proposal may change, and only its decision columns.
CREATE TRIGGER register_merge_decision_final BEFORE UPDATE ON register_merge_proposals
WHEN OLD.status <> 'pending' OR NEW.from_id IS NOT OLD.from_id OR NEW.to_id IS NOT OLD.to_id
  OR NEW.project_id IS NOT OLD.project_id OR NEW.disposition IS NOT OLD.disposition
  OR NEW.source_row IS NOT OLD.source_row OR NEW.batch_id IS NOT OLD.batch_id
BEGIN SELECT RAISE(ABORT, 'merge_decision_final'); END;

CREATE TRIGGER register_merge_proposals_no_delete BEFORE DELETE ON register_merge_proposals
BEGIN SELECT RAISE(ABORT, 'register_history_preserved'); END;
