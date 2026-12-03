-- Upload intent precedes R2 writes. Accepted contribution receipts never mutate.
CREATE TABLE contribution_artifacts (
 r2_key TEXT PRIMARY KEY, round_id TEXT NOT NULL REFERENCES federation_rounds(id),
 participant_id TEXT NOT NULL REFERENCES federation_participants(id), tenant_id TEXT NOT NULL REFERENCES tenants(id),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
 payload_size INTEGER NOT NULL CHECK(payload_size>0), state TEXT NOT NULL CHECK(state IN ('staging','accepted','deleting','tombstone')),
 lease_token TEXT, lease_until INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
INSERT INTO contribution_artifacts(r2_key,round_id,participant_id,tenant_id,sha256,payload_size,state,created_at,updated_at)
 SELECT r2_key,round_id,participant_id,tenant_id,payload_sha256,payload_size,'accepted',created_at,created_at FROM federation_updates;
CREATE INDEX contribution_artifact_recovery ON contribution_artifacts(state,lease_until,updated_at);
CREATE TRIGGER immutable_contribution_receipt_update BEFORE UPDATE ON federation_updates BEGIN SELECT RAISE(ABORT,'immutable_contribution_receipt'); END;
CREATE TRIGGER immutable_contribution_receipt_delete BEFORE DELETE ON federation_updates BEGIN SELECT RAISE(ABORT,'immutable_contribution_receipt'); END;
CREATE TRIGGER protected_contribution_artifact BEFORE UPDATE ON contribution_artifacts WHEN OLD.state='accepted' OR NEW.r2_key<>OLD.r2_key OR NEW.round_id<>OLD.round_id OR NEW.participant_id<>OLD.participant_id OR NEW.tenant_id<>OLD.tenant_id OR NEW.sha256<>OLD.sha256 OR NEW.payload_size<>OLD.payload_size BEGIN SELECT RAISE(ABORT,'immutable_contribution_artifact'); END;
CREATE TRIGGER retained_contribution_artifact BEFORE DELETE ON contribution_artifacts BEGIN SELECT RAISE(ABORT,'retained_contribution_artifact_journal'); END;
