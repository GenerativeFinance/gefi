ALTER TABLE grounded_records DROP CONSTRAINT grounded_record_kind;
ALTER TABLE grounded_records ADD CONSTRAINT grounded_record_kind CHECK(kind IN ('attempt','draft','review','cash_run'));
ALTER TABLE grounded_records ADD CONSTRAINT cash_run_request_identity CHECK(kind<>'cash_run' OR (body->>'idempotencyKey' ~ '^[A-Za-z0-9:_-]{1,128}$' AND body->>'inputHash' ~ '^[a-f0-9]{64}$' AND body->'wire'->>'status' IN ('passed','failed','blocked')));
CREATE UNIQUE INDEX cash_run_idempotency ON grounded_records(organization_id,(body->>'idempotencyKey')) WHERE kind='cash_run';

ALTER TABLE artifacts DROP CONSTRAINT artifact_bytes_digest;
ALTER TABLE artifacts ADD CONSTRAINT artifact_bytes_digest CHECK(sha256=encode(sha256(convert_to(content,'UTF8')),'hex') AND octet_length(content)<=4194304 AND model_version>0 AND media_type='application/json' AND kind IN ('export','version_snapshot','cash_flow_v1'));
