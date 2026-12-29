# Intelligence metadata store (`gefi.intel-store.v1`)

GEFI-INT-04 (#1596). This directory holds the schema, the migration runner and the project-scoped data layer for the
intelligence metadata database. That database is separate from every product database. Its intended target is the
`gefi-intel-metadata` D1 database declared in `infrastructure/cloudflare/intelligence/isolation.v1.json` (#1667). It is
not provisioned. Nothing here calls Cloudflare. SQLite stands in for D1 in the tests, and `local_engine.py` repeats the work on
the D1 and R2 code of the local Workers runtime.

| File | Issue | Purpose |
|---|---|---|
| `migrations/0001_intelligence_metadata.sql` | #1620 | Tables, checks, composite foreign keys and integrity triggers |
| `migrate.py` | #1620 | Forward-only, checksum-pinned migration runner; `schema_digest` for replay and restore checks |
| `metadata.py` | #1620 | `ProjectStore` / `Writer`: every write in one batch transaction, every read scoped to one project |
| `migrations/0002_rights_history_and_dedup.sql` | #1623 | Rights history, URL/revision sources, deduplication candidates |
| `rights.py` | #1623 | Deny-by-default admission per use, with separate rights and history |
| `dedup.py` | #1623 | URL canonicalization, same-URL revision pairing, similarity candidates, human decisions, contradictions |
| `backup.py` | #1624 | Sealed snapshots with a digest manifest, offline verification, isolated restore drill |
| `migrations/0003_master_register.sql` | #1622 | Register records, append-only versions, immutable historical-ID crosswalk, staging |
| `migrations/0004_register_evidence_unlinked.sql` | #1622 | Register evidence may be stored without a resource link |
| `migrations/0005_register_merge_proposals.sql` | #1622 | Merge proposals from 'Canonical Reconciliation', each waiting for a person's final decision |
| `migrations/0006_history_cannot_be_replaced.sql` | #1620, #1622, #1623 | Recorded history cannot be replaced, deleted or renamed; one artifact can have several sources |
| `migrations/0007_ingest_deliveries.sql` | #1618, #1619 | Queue deliveries, spent nonces and dead letters that the indexer Worker records |
| `register.py`, `register_contract.v2.json` | #1622 | Master Register import: header contract, staging, reconciliation by readback |
| `blobstore.py` | #1621 | Content-addressed private blob storage over an R2-binding interface, with an in-memory mock |

Tests: `platform/ci/tests/test_intelligence_store_schema.py`, `test_intelligence_store_blobs.py` and
`test_intelligence_store_rights.py`, `test_intelligence_store_backup.py` and `test_intelligence_store_register.py`. Run them from `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_store_schema tests.test_intelligence_store_blobs tests.test_intelligence_store_rights tests.test_intelligence_store_backup tests.test_intelligence_store_register
```

## Schema

| Table | Key | Holds |
|---|---|---|
| `projects` | `project_id` (`[a-z0-9-]{1,64}`) | The isolation boundary |
| `batches` | `(project_id, batch_id)`; unique `(project_id, input_sha256)` | One import or ingestion run: source, source revision, input digest, `staged`/`committed`/`failed` |
| `artifacts` | `(project_id, artifact_id)`; unique `(project_id, sha256)` | Immutable bytes by SHA-256 and length; `quarantine`/`approved`/`withdrawn` |
| `claims` | `(project_id, claim_id)` | Statements; contradictory claims are separate rows |
| `evidence` | `(project_id, evidence_id)` | Claim ↔ artifact with locator and stance (`supports`/`contradicts`/`context`) |
| `rights` | `(project_id, artifact_id, right_kind)` | `storage`, `index`, `rag`, `commercial`, `training`, `redistribution` → `granted`/`denied`/`unknown`, with basis and decider |
| `aliases` | `(project_id, namespace, alias)` | Historical identifiers (register IDs, earlier research IDs) → entity |
| `receipts` | `(project_id, receipt_id)` | Append-only record of each committed batch, with the digest of what it wrote |
| `intel_schema_migrations` | `version` | Applied migrations and their file SHA-256 |

### Invariants and where they are enforced

- **Project isolation.** Every reference is a composite foreign key that includes `project_id`, so a row cannot point
  into another project even through raw SQL. The data layer also filters every read by project.
- **No orphans.** Evidence needs its claim and artifact. Rights need their artifact. Every row needs its batch. These
  are foreign keys. An alias target is polymorphic, so a trigger (`alias_target_missing`) enforces it instead.
- **History is not rewritten.** Aliases cannot be updated or deleted (`alias_immutable`). Receipts are append-only
  (`receipt_append_only`). An artifact's `sha256` and `bytes` never change (`artifact_identity_immutable`).
- **All-or-nothing batches.** `ProjectStore.batch()` is one transaction. An exception rolls back every row and writes
  no receipt. The same input bytes cannot be committed twice into one project (`batch_duplicate`).
- **Unknown is recorded.** A right can be explicitly `unknown`. The admission policy (#1623) denies both `unknown` and
  an absent row.

## Local D1 and R2 check

`python3 ci/intelligence/store/local_engine.py`, run from `platform/` after `pnpm install`, takes about five seconds. It uses no
account or network and keeps nothing on disk. It applies every migration to the runtime's D1, runs the hand-written statements in
`fixtures/store/engine-probes.json` on D1 and SQLite, and compares the schema and every row. It then runs `BlobStore` over the
runtime's R2, with 16 writers racing for one key. `fixtures/store/local-engine-receipt.json` holds the last run. A test refuses the
receipt when a migration, a probe or the code has changed since.

A provisioned database or bucket can still differ in its access policy, size limits, replication and concurrency.

## D1 compatibility assumptions (to confirm at the INT-01 dry run, #1607)

- D1 enforces foreign keys by default. Locally, `migrate.connect()` turns them on.
- `STRICT` tables, `CHECK`, `GLOB` and triggers with `RAISE(ABORT, …)` work in the local runtime's D1 (see above). No live D1
  has confirmed them, because none is provisioned.
- Migration files contain no `BEGIN`/`COMMIT`/`PRAGMA`. D1 applies a migration file as one batch, and the local runner
  wraps each file in one transaction. A test checks this.
- `wrangler d1 migrations apply` keeps its own `d1_migrations` table. This runner's `intel_schema_migrations` ledger
  also records file digests, so an edited migration is detected either way. Wiring `migrations_dir` into a wrangler
  config belongs to the INT-01 infrastructure owner. This PR does not touch any wrangler config.

## Operational limits, recovery and rollback

- Forward-only. A schema change is a new numbered file, and an applied file must never be edited: the runner refuses
  with `migration_edited`. A database recording a version this code lacks is refused with `migration_unknown`.
- Recorded history cannot be replaced (`0006`). `INSERT OR REPLACE` would delete a row without firing its delete
  trigger, so an insert over an existing key is refused as `duplicate` in every table, whatever its conflict clause.
- A batch receipt binds the values each statement wrote, not only the row names.
- There are no down migrations. Rollback means restoring the last snapshot taken before the migration (backup and
  restore drill: #1624), then fixing forward.
- A failed migration leaves the database at the previous version, with no partial tables and no ledger row.
- Identifier lengths are bounded (IDs ≤ 128, aliases ≤ 512, namespaces ≤ 64). D1 row and database size limits apply
  when it is provisioned. They are not measured here.

## Blob storage (#1621)

Key: `v1/<project_id>/<zone>/sha256/<aa>/<sha256>`, where `zone` is `quarantine` or `approved`. The target is the
private `gefi-intel-artifacts` R2 bucket (#1667). It is not provisioned; `MemoryBucket` is the mock.

- **Content addressing and deduplication.** The key is the SHA-256 of the bytes. Writes are create-only (R2 `onlyIf`
  `etagDoesNotMatch: "*"`) and carry the SHA-256 so the store rejects altered bytes. Identical bytes give one object
  (`created: false` on the second write) only after the existing object's length and SHA-256 match.
  The store reports `existing_object_mismatch` and leaves the object in place when either differs.
- **Manifest-bound reads.** `read(entry)` needs the project, zone, exact length and SHA-256, and re-hashes the returned
  bytes. Failure codes: `digest_mismatch`, `object_missing`, `cross_project_read`, `quarantined`.
- **Quarantine is not approved.** Received bytes land in `quarantine`. `approve()` re-verifies them and copies them to
  `approved`, and only with a named admission decision receipt. Which decisions are valid is #1625's admission state
  machine. Approved reads never fall back to quarantine.
- **No public path.** The interface has no URL, presign, public-domain or list method. `check_private()` refuses a
  bucket declaration with public access, an `r2.dev` URL, custom domains, CORS origins or presigned URLs. Applying
  that declaration belongs to the INT-01 dry run (#1607).
- **Ordering with metadata.** `record_artifact()` stores the bytes first, then writes the row in the caller's batch.
  A rolled-back batch can leave an unreferenced quarantine object, which a retry deduplicates onto. A metadata row
  never names missing bytes.
- **Limits.** 100 MiB per object by default (`MAX_OBJECT_BYTES`). R2's own limits apply when provisioned.

## Rights and deduplication (#1623)

**Rights.** Storage, index, RAG, commercial, training and redistribution are decided separately. Granting one never
implies another. Each use needs its chain of rights:

| Use | Needs granted |
|---|---|
| storage | storage |
| index | storage, index |
| rag | storage, index, rag |
| commercial | storage, commercial |
| training | storage, training |
| redistribution | storage, redistribution |

Admission is deny-by-default. An absent row, an `unknown` decision and a `denied` decision each deny, with reason
codes `right_absent:<kind>`, `right_unknown:<kind>` and `right_denied:<kind>`. The artifact's own state is checked too:
a withdrawn artifact is denied for every use and a quarantined one for every use but storage
(`artifact_not_approved:<state>`). A withdrawal is final. A decision needs a basis and a
decider. Every decision is appended to `rights_history`, which cannot be edited, and a rights row cannot be deleted.

**Deduplication** never merges or deletes:

- Identical bytes are already one artifact, through content addressing.
- The same canonical URL at a different revision gives two artifacts. Each has an `artifact_sources` row, and a
  `same_url_new_revision` candidate pairs them. Different bytes at one revision contradict each other and are paired
  as `same_revision_conflict`. The same bytes at several revisions or URLs are one artifact with several source rows. Canonicalization folds scheme and host case, removes explicit
  default ports and treats an empty path as `/`. The remaining path, query order, encoding and fragment stay
  exact because they may refer to distinct revisions or citations. This can leave equivalent locators for
  semantic or human review. Existing stored identities are kept as recorded.
- Word 3-shingle Jaccard similarity at or above the threshold (default 0.8) gives a `similar_content` candidate.
- A candidate resolves only by a named person's decision: `same_work`, `distinct` or `newer_revision`. The decision
  is final, and both artifacts remain.

**Contradictions** stay as separate claims with their own evidence. `contradictions()` lists claims that have both
supporting and contradicting evidence.

## Backup and restore drill (#1624)

**Snapshot** (`backup.snapshot`): one read transaction over every table, plus the bytes of every artifact in every
zone where they exist. It produces:

- `manifest`: plain JSON holding the schema digest, the migration ledger, each table's row count and SHA-256, each
  blob's key, digest and length, and the payload and sealed digests. It contains no row data.
- `sealed`: the payload under authenticated encryption (`Cipher`; `AesGcmCipher` is AES-256-GCM with a random nonce).
  The key is supplied by the caller and is never stored.
- `manifest_sha256`: the snapshot identity. Record it outside the archive store, for example in a receipt or the
  operator log. Then a party that can rewrite the archive cannot also rewrite what it is checked against.

A snapshot is refused when a referenced blob is missing (`source_blob_missing`) or does not match its digest
(`source_blob_corrupt`). Active artifacts need their exact project and storage zone. Offline verification also
reconciles the archive's blob index against the artifact rows, including the zone and byte count.

**Verify and restore** (`backup.verify`, `backup.restore`) check in this order: the manifest identity, the sealed
digest and length, authenticated decryption, the payload digest, each table's count and digest, and each blob's
digest. Only then do they write. Restore:

1. Requires an empty, isolated database and bucket. It checks every destination key for collisions before
   writing and uses a create-only write for each object (`target_not_empty`).
2. Requires the code revision whose migrations match the manifest (`schema_version_mismatch`).
3. Inserts every row in foreign-key order in one transaction. The append-only and history triggers are dropped and
   re-created inside that transaction, so history isn't duplicated and the store is never visible without them.
4. Re-derives each table digest, the schema digest and the foreign-key check, and reads every blob back
   before committing the database transaction.
5. Returns a drill record with row counts, blob count and `recovery_seconds`.

On failure the database transaction rolls back the schema and rows. The blob interface has no shared transaction
with the database. If a failure occurs after a blob write, discard that isolated bucket before retrying or switching
traffic. Keep a successful drill record before any operator promotes the restore target.

**Isolated restore procedure (operator):**

1. Create an empty target database and bucket, never the live ones. Their names and provisioning belong to INT-01
   and need separate authorization.
2. Check out the code revision whose migrations match the manifest.
3. Restore with the recorded `manifest_sha256` and compare the drill record with the manifest.
4. Replay every withdrawal, rights decision, contradiction, claim status and source recorded after `snapshot_created_at` (in the drill record), in the
   original order and with the original basis and decider. The snapshot does not know about them, so a right denied since
   then reads as `granted` again, and a withdrawn artifact as approved. Restore does not do this step and cannot detect
   that it was missed. Admission can: `knowledge/store_evidence.py` compares the store with the decision heads recorded
   outside it and refuses with `rights_history_rollback` or `decision_history_rollback` until the replay is complete.
5. Only after comparison and replay does an owner decide whether to switch readers to the restored store.

**Proposed targets (not approved; owner decision in #1608):** RPO 24 h (daily snapshot), RTO 4 h, retention of 7
daily, 4 weekly and 12 monthly snapshots (`backup.PROPOSED_POLICY`). The synthetic drill restores in well under a
second. That says nothing about a production-sized store.

**Limits:**

- A snapshot covers the whole store, not a single project.
- Blob bytes are inside the sealed payload, so its size grows with stored bytes. Large stores will need chunked
  archives, which are not implemented.
- A party holding both the key and the place where `manifest_sha256` is recorded could forge a consistent snapshot.
- **The hosted Python lane never runs the AES-256-GCM cipher.** The lane has no `cryptography` package
  (`ci/requirements.lock` does not pin it) and refuses skipped tests, so its backup tests use a test-only
  authenticated cipher. The AES-GCM tests live in `tests/manual_intelligence_store_aes.py`, which the lane does not
  collect. Run them by hand where `cryptography` is installed:
  `python3 -m unittest tests.manual_intelligence_store_aes`. Without the package they fail; they never skip.
  Pinning `cryptography` in CI is the CI owner's decision.

## Master Register import (#1622)

`register.import_register(store, resources=..., evidence=..., batch_id, source_revision, now)` takes the register's
'Resource Register' tab (22 columns) and 'Evidence Log' tab (13 columns) as rows of cells, header row first. Use
`read_csv` for a CSV export. The importer only reads. Nothing in this package writes to the register.

**The header contract is confirmed; the identity rule is inferred.** `register_contract.v2.json` holds the exact row-1
headers of both tabs, from a read-only audit of all 163 tabs on 22 Dec 2026 (`status: headers_confirmed`). Three
things in that audit shape the import:

- **Entry IDs are not unique on their own.** `Entry ID` is scoped to the agent and wave that wrote it (`R001` recurs
  across agents), so a record's ID is `Agent:Wave:Entry ID`, e.g. `C02:1:R001`. That is the form the sheet itself
  uses in the 'Canonical Reconciliation' tab's `Canonical candidate` column, but the sheet does not declare it as a
  key. A part that is empty is staged `required_missing`; a part containing `:` is staged `identifier_invalid`,
  because the joined ID would be ambiguous. The original `Entry ID` and `Source file` stay in `fields_json`.
  Entry IDs are kept as written, bracketed notes included: `RES-071 [PENDING_REGISTER_LOOKUP]` is a different ID
  from `RES-071`. A second audit (23 Dec 2026) found 457 of the 463 'Canonical Reconciliation' rows equal their own
  `Agent:Wave:Original ID`. The other 6 point at another row's ID and are marked "Exact metadata match — review
  before merge", so they are merge proposals, not merges, and the importer does not treat them as aliases.
- **Evidence is not linked to resources.** The Evidence Log has no resource column. The audit warns that
  `Official URL` is not a reliable join, so the importer does not guess: evidence is stored with `resource_id`
  NULL (migration 0004). Linking needs a verified reconciliation, which is not in this slice.
- **Neither tab has a historical-ID column**, so a live import writes no crosswalk entries. Historical and duplicate
  IDs live in other tabs ('Canonical Reconciliation', the Gemini deduplication tabs, 'Connection Test
  Reconciliation'), with separators that differ by tab. Importing them is a follow-up.

The single-ID, historical-ID and reference paths are still in the importer, driven by the contract's `id_fields`,
`historical_ids_field` and `reference`. Tests exercise them with
`platform/ci/tests/fixtures/intelligence_register_synthetic_contract.json`. Every report carries `contract_status`.

A contract whose `status` is neither `headers_confirmed` nor `synthetic_fixture` is refused with
`contract_unconfirmed` before anything is written, even when the submitted headers match it.

| Situation | Result |
|---|---|
| Header row differs (renamed, reordered, missing, extra column) | `header_mismatch`; nothing written |
| Same input bytes imported again | `already_imported` with the original batch id; nothing written |
| Same records in a new export (reordered, blank rows) | New batch; every record `unchanged`; crosswalk and counts kept |
| Record content changed | Record `updated`; every earlier content kept in `register_versions` |
| Cell starting `=` `+` `-` `@` tab or CR (also after leading spaces) | Row staged `formula_injection`; plain numbers and `-` placeholders admitted |
| Wrong cell count, missing required field, invalid identifier, over-long cell | Row staged with that reason |
| Same ID twice in one batch | Identical: collapsed and counted. Different: every occurrence staged `duplicate_in_batch` |
| Same `Agent:Wave:Entry ID` from two source files with different content | Both rows staged `duplicate_in_batch` |
| Evidence citing an unknown resource, or one from another project (contracts with a reference) | Staged `orphan_evidence` |
| Evidence citing a historical resource ID (contracts with a reference) | Linked to the current resource; the cited ID is kept in `fields_json` |
| Historical ID already mapped elsewhere, equal to a current ID, or claimed twice | Row staged `historical_id_conflict` |
| Interrupted import, or any readback difference before commit | Whole batch rolled back (`reconcile_mismatch` for readback) |

- **Identifiers are stored as written**: no case folding, and the allowed pattern is in the contract.
- **Crosswalk.** When the contract names a historical-ID column, its IDs (split on `;`, `|` or a newline) go into
  `register_crosswalk`, one namespace per tab. An entry can never be updated or deleted, so a historical ID always
  resolves to the same record. `register.resolve(store, tab, id)` accepts a current or a historical ID.
- **Staged rows are kept verbatim** in `register_staging`, formula text included. Anything that exports them back
  to a spreadsheet must escape them again.
- **Reconciliation.** The importer resolves stored IDs under the batch's write transaction. It compares the
  stored fields and their digest, the retained version, the evidence or crosswalk target, and every staged row.
  A licence or rights status copied from a row describes that historical source. It grants no use rights.
- **Limits:** 50,000 rows per tab and 50,000 characters per cell (the contract's values).
- **Register records are a separate table from `artifacts`.** A register resource is a citation, not stored bytes.
  Linking a resource to a fetched artifact belongs to the collector slices.

### Merge proposals ('Canonical Reconciliation')

`register.import_reconciliation(store, rows=..., batch_id, source_revision, now)` reads the 'Canonical Reconciliation'
tab (8 columns; headers in the contract's `reconciliation` section). Import the Resource Register first.

- A row whose `Canonical candidate` equals its own `Agent:Wave:Original ID` is counted as a self-match and nothing is
  written. In the 23 Dec 2026 audit that was 457 of 463 rows.
- A row whose candidate names another record becomes a **pending proposal** in `register_merge_proposals`:
  `from_id` (the row's own record), `to_id` (the candidate), the disposition text as written and the sheet row. The
  audit found 6 such rows, all "Exact metadata match — review before merge". The sheet defines neither disposition
  value, so the text is kept, not interpreted.
- **A proposal is not a merge.** Nothing moves an ID, changes a record or writes a crosswalk entry, before or after
  a decision. Acting on a `same_work` decision is a separate, later step.
- `register.decide_merge(writer, from_id, to_id, "same_work" | "distinct", decided_by=...)` records a named
  person's decision inside a batch. A decision is final (`merge_decision_final`). A pending proposal's text, row and
  target cannot be rewritten, and no proposal can be deleted. `register.pending_merges(store)` lists what is waiting.
- **Fails closed.** One unusable row (formula, missing cell, ambiguous ID, the same pair with two dispositions)
  stops the batch with `reconciliation_row_invalid`. A proposal naming a record that is not a register resource of
  this project stops it with `reconciliation_unresolved`. Either way nothing is written.
- Re-importing the same bytes returns `already_imported`. A later export never duplicates a proposal or reopens a
  decided one (`proposals_existing`).

## Not in this slice

Any binding, deployment or CI-lane wiring. For the register: linking evidence to resources, acting on `same_work`
merge decisions, importing the Gemini deduplication and 'Connection Test Reconciliation' tabs, and mapping the register's five rights columns
(storage/indexing, RAG, commercial reuse, training, redistribution) into `rights.py`.
