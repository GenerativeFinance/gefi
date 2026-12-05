# Dataset rights and correction history

Migration 0016 appends the accepted dataset metadata, immutable source policy
versions and snapshot correction lineage after the exact cash migration.
The API repository consumes Session02's unchanged dataset schemas. Verified
tenant membership, project grants and a current provider enrollment are
required for metadata mutation. Tenant, project, dataset, provider and
historical-policy bindings are also enforced in PostgreSQL. New policy
versions must advance, and an accepted correction retains the original
snapshot and its historical policy digest.

`createDatasetRepository` is the operator-side entry point for registration,
policy append, snapshot/correction append, historical metadata reads and
current use evaluation. `matchesCurrentDatasetBindings` is available inside
an existing tenant transaction for cash, review or job admission. It checks
the exact authorized snapshot and current policy in the requested scope.
The exact cash service requires current derived-artifact rights at admission,
commit and retrieval. Revocation, expiry, missing rights and participant-local
raw-output requests are distinct from permissions to inspect authorized
historical metadata. Participant records and monetary source values are not
persisted by this repository. Commitments and declared quality checks do not
establish data truth.

## Tests

With a disposable PostgreSQL 17 database, set
`TEST_DATASET_DATABASE_URL` and run
`pnpm --dir platform --filter @gefi/db exec vitest run tests/dataset-rights.test.ts`.
Two independent repository instances exercise concurrent policy versions,
provider/project denial, chronological correction lineage, current-use
evaluation, expiry, participant-local output restrictions and revocation.
The cash integration fixture also exercises four real Python/PostgreSQL
execution and restore cases with durable dataset rights.

## Durable project authority

Migration 0017 adds tenant-scoped project identities, per-member project
permissions, provider enrollment and approved cash scenario bindings. An
operator provisions these rows with the database provisioning role. The
application unit of work rejects writes to authority rows. Project and
provider grants reference a current organization membership. Expiration,
revocation, project archival and membership removal take effect on the next
transaction. Project permissions are evaluated separately for each project. Migration 0018 adds `results:review`, which lets a member decide on an exact cash result review. See [cash-api.md](cash-api.md). Migration 0019 adds `models:activate`, which lets an owner or admin activate an admitted model capability for one project. See [model-capabilities.md](model-capabilities.md).

Provision the project, member grant and provider grant first. Use
`createProvisionedDatasetRepository` for provider-owned metadata admission,
policy versions and snapshot corrections. A provider identifier must match its
active enrollment in the selected project. To approve a cash context, provision
a `domain_cash_policies` row for the owned scenario and exact persisted model
version, with currency, minor digits and the scoped snapshot IDs. New writes
check that the model, scenario and data snapshots belong to the provisioned
scope. Existing receipts keep the digest of their original policy binding.
Changing or revoking the current scope can block retrieval while preserving the
historical attempt and receipt.

The canonical server enables the existing financial routes when
`GEFI_CASH_PYTHON` is set to the approved absolute Python path and the tenant's
private identity verifier and migrated PostgreSQL are configured. There is no
implicit project membership, provider enrollment or scenario policy. The
operator provisions the initially approved model version and its evidence
through the existing version repository.

## Generated (synthetic) snapshots

`admitGeneratedSnapshot` (`apps/api/src/generated-snapshots.ts`) admits a
generated population through the same durable repository, with no schema
change. Its input is a producer handoff: the `manifest.json` and
`snapshot-records.jsonl` written by `evaluation/eng28_handoff.py`, for example.
Nothing is stored until the handoff checks out against its own bytes:

- the records file matches the manifest's SHA-256;
- the content digest (every record field except `eventTime`, `availableAt`
  and `vintageId`, as canonical JSON) and the handoff snapshot digest are
  recomputed from the records;
- the record count matches, and every producer check has `passed`;
- a `synthetic-population` quality entry is present;
- the suggested rights are only `training` and/or `evaluation`, with
  `aggregate_metrics` output.

Each failure is `generated_snapshot_rejected:<reason>`.

The generator is the provider. Its ID is the generator version with dots
replaced (`synthetic-cashflow-dgp-1.0.0` → `synthetic-cashflow-dgp-1_0_0`), and
the operator enrolls it for the project in `domain_dataset_provider_grants`
like any provider. A project without that enrollment gets
`dataset_provider_permission_required`. The admitted policy permits only
training and evaluation, as aggregate metrics. Uses `derived_artifact` (which
cash policies require), `synthetic_release`, `marketplace_redistribution` and
`raw_records` output are blocked, so a synthetic population cannot feed a cash
calculation or be released.

Generation provenance is a second quality entry, `generation-provenance`, in
the snapshot body. It records the generator version and digest, seed, handoff
version and digest, records-file SHA-256 and protocol SHA-256. The platform
snapshot digest therefore binds it. That digest is project-scoped, because
scope, provider and policy digest are in the body, so it differs from the
handoff's own `snapshotDigest`. A research split that binds the platform
snapshot must use the digest the admission returns. Event and availability
times follow the generator's simulated calendar. For ENG-28, `asOf` is
2027-01-01, which is after the admission date.

The whole body, record metadata included, is stored in one
`domain_dataset_snapshots` row. The repository loads it in every transaction of
the organization. With the ENG-28 population (22,969 records, a 3.06 MB body),
a transaction rose from about 17 ms to 56 ms on the PostgreSQL 17 fixture.

`scripts/test-dataset-rights.sh` runs `tests/generated-snapshots.test.ts` live
and after `pg_dump`/restore. By default it uses a small handoff built in the
test with the same digest rules. With `TEST_GENERATED_HANDOFF_DIR` set to the
ENG-28 handoff directory, the same test admits the actual records.
