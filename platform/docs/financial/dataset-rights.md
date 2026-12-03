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
