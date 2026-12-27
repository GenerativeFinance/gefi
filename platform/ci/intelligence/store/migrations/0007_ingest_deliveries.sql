-- GEFI-INT-03 (#1618, #1619): what the indexer Worker records about each queue delivery. Forward-only.
--
-- The nonce and the delivery are written in one batch, so a nonce is spent only for a delivery that is kept. The bytes stay in
-- R2 quarantine: a recorded delivery is attributed evidence, and nothing here approves it.

CREATE TABLE ingest_deliveries (
  project_id TEXT NOT NULL REFERENCES projects (project_id),
  message_id TEXT NOT NULL CHECK (length(message_id) = 71 AND substr(message_id, 1, 7) = 'intake:' AND substr(message_id, 8) NOT GLOB '*[^0-9a-f]*'),
  repository TEXT NOT NULL CHECK (length(repository) BETWEEN 3 AND 201),
  revision TEXT NOT NULL CHECK (length(revision) = 40 AND revision NOT GLOB '*[^0-9a-f]*'),
  run_id INTEGER NOT NULL CHECK (run_id > 0),
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64 AND payload_sha256 NOT GLOB '*[^0-9a-f]*'),
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  key_id TEXT NOT NULL CHECK (length(key_id) BETWEEN 1 AND 64),
  recorded_at INTEGER NOT NULL CHECK (recorded_at > 0),
  PRIMARY KEY (project_id, message_id)
) STRICT;

CREATE TABLE ingest_nonces (
  project_id TEXT NOT NULL,
  nonce TEXT NOT NULL CHECK (length(nonce) BETWEEN 22 AND 64),
  message_id TEXT NOT NULL,
  key_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > 0),
  PRIMARY KEY (project_id, nonce),
  FOREIGN KEY (project_id, message_id) REFERENCES ingest_deliveries (project_id, message_id)
) STRICT;

-- A message that was given up. It names no project, because nothing in a refused message is proven.
CREATE TABLE ingest_dead_letters (
  queue_message_id TEXT PRIMARY KEY CHECK (length(queue_message_id) BETWEEN 1 AND 128),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 64 AND reason NOT GLOB '*[^a-z0-9_]*'),
  attempts INTEGER NOT NULL CHECK (attempts > 0),
  body_sha256 TEXT NOT NULL CHECK (length(body_sha256) = 64 AND body_sha256 NOT GLOB '*[^0-9a-f]*'),
  dead_at INTEGER NOT NULL CHECK (dead_at > 0)
) STRICT;

CREATE TRIGGER ingest_deliveries_no_replace BEFORE INSERT ON ingest_deliveries
WHEN EXISTS (SELECT 1 FROM ingest_deliveries x WHERE x.project_id = NEW.project_id AND x.message_id = NEW.message_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER ingest_nonces_no_replace BEFORE INSERT ON ingest_nonces
WHEN EXISTS (SELECT 1 FROM ingest_nonces x WHERE x.project_id = NEW.project_id AND x.nonce = NEW.nonce)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER ingest_dead_letters_no_replace BEFORE INSERT ON ingest_dead_letters
WHEN EXISTS (SELECT 1 FROM ingest_dead_letters x WHERE x.queue_message_id = NEW.queue_message_id)
BEGIN SELECT RAISE(ABORT, 'duplicate_key'); END;

CREATE TRIGGER ingest_deliveries_no_update BEFORE UPDATE ON ingest_deliveries
BEGIN SELECT RAISE(ABORT, 'delivery_immutable'); END;

-- 90 days is the metadata age proposed in limits.v1.json. Its purge may remove a row after that, and nothing may before.
CREATE TRIGGER ingest_deliveries_kept BEFORE DELETE ON ingest_deliveries
WHEN OLD.recorded_at + 7776000 > unixepoch()
BEGIN SELECT RAISE(ABORT, 'delivery_kept'); END;

CREATE TRIGGER ingest_nonces_no_update BEFORE UPDATE ON ingest_nonces
BEGIN SELECT RAISE(ABORT, 'nonce_immutable'); END;

-- The queue keeps a message for at most one day, so a nonce may go two days after its envelope expired.
CREATE TRIGGER ingest_nonces_kept BEFORE DELETE ON ingest_nonces
WHEN OLD.expires_at + 172800 > unixepoch()
BEGIN SELECT RAISE(ABORT, 'nonce_in_use'); END;

CREATE TRIGGER ingest_dead_letters_no_update BEFORE UPDATE ON ingest_dead_letters
BEGIN SELECT RAISE(ABORT, 'dead_letter_immutable'); END;

CREATE TRIGGER ingest_dead_letters_kept BEFORE DELETE ON ingest_dead_letters
WHEN OLD.dead_at + 7776000 > unixepoch()
BEGIN SELECT RAISE(ABORT, 'dead_letter_kept'); END;
