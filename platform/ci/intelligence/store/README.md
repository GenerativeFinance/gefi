# Intelligence metadata store (`gefi.intel-store.v1`)

GEFI-INT-04 (#1596). This directory holds the schema, the migration runner and the project-scoped data layer for the
intelligence metadata database. That database is separate from every product database. Its intended target is the
`gefi-intel-metadata` D1 database declared in `infrastructure/cloudflare/intelligence/isolation.v1.json` (#1667). It is
not provisioned. Nothing here calls Cloudflare: SQLite stands in for D1 locally and in CI.

| File | Issue | Purpose |
|---|---|---|
| `migrations/0001_intelligence_metadata.sql` | #1620 | Tables, checks, composite foreign keys and integrity triggers |
| `migrate.py` | #1620 | Forward-only, checksum-pinned migration runner; `schema_digest` for replay and restore checks |
| `metadata.py` | #1620 | `ProjectStore` / `Writer`: every write in one batch transaction, every read scoped to one project |
| `migrations/0002_rights_history_and_dedup.sql` | #1623 | Rights history, URL/revision sources, deduplication candidates |
| `rights.py` | #1623 | Deny-by-default admission per use, with separate rights and history |
| `dedup.py` | #1623 | URL canonicalization, same-URL revision pairing, similarity candidates, human decisions, contradictions |
| `blobstore.py` | #1621 | Content-addressed private blob storage over an R2-binding interface, with an in-memory mock |

Tests: `platform/ci/tests/test_intelligence_store_schema.py`, `test_intelligence_store_blobs.py` and
`test_intelligence_store_rights.py`. Run them from `platform/ci`:

```bash
python3 -m unittest tests.test_intelligence_store_schema tests.test_intelligence_store_blobs tests.test_intelligence_store_rights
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

## D1 compatibility assumptions (to confirm at the INT-01 dry run, #1607)

- D1 enforces foreign keys by default. Locally, `migrate.connect()` turns them on.
- `STRICT` tables, `CHECK`, `GLOB` and triggers with `RAISE(ABORT, …)` are SQLite features D1 supports. No live D1 has
  confirmed them here, because none is provisioned.
- Migration files contain no `BEGIN`/`COMMIT`/`PRAGMA`. D1 applies a migration file as one batch, and the local runner
  wraps each file in one transaction. A test checks this.
- `wrangler d1 migrations apply` keeps its own `d1_migrations` table. This runner's `intel_schema_migrations` ledger
  also records file digests, so an edited migration is detected either way. Wiring `migrations_dir` into a wrangler
  config belongs to the INT-01 infrastructure owner. This PR does not touch any wrangler config.

## Operational limits, recovery and rollback

- Forward-only. A schema change is a new numbered file, and an applied file must never be edited: the runner refuses
  with `migration_edited`. A database recording a version this code lacks is refused with `migration_unknown`.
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
  (`created: false` on the second write). An existing object of a different length is reported
  (`existing_object_mismatch`), never overwritten.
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
codes `right_absent:<kind>`, `right_unknown:<kind>` and `right_denied:<kind>`. A decision needs a basis and a
decider. Every decision is appended to `rights_history`, which cannot be edited, and a rights row cannot be deleted.

**Deduplication** never merges or deletes:

- Identical bytes are already one artifact, through content addressing.
- The same canonical URL at a different revision gives two artifacts. Each has an `artifact_sources` row, and a
  `same_url_new_revision` candidate pairs them. Canonicalization changes only the case of scheme and host, default
  ports, fragments, tracking parameters, query order and trailing slashes. Path case is kept.
- Word 3-shingle Jaccard similarity at or above the threshold (default 0.8) gives a `similar_content` candidate.
- A candidate resolves only by a named person's decision: `same_work`, `distinct` or `newer_revision`. The decision
  is final, and both artifacts remain.

**Contradictions** stay as separate claims with their own evidence. `contradictions()` lists claims that have both
supporting and contradicting evidence.

## Not in this slice

Master Register import (#1622), rights policy and deduplication (#1623), backup and restore (#1624),
any binding, deployment, or CI-lane wiring.
