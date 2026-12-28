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

## Authorized provider metadata API

Use the canonical authenticated TypeScript API with migrated PostgreSQL, a
current organization membership, and `datasets:read` on the project. Start
with `GET /v1/projects` for the caller's project IDs.

| Request | Response |
| --- | --- |
| `GET /v1/projects/portfolio/datasets` | `datasets` with provider IDs, field names, types, units and storage boundaries, plus a `next` cursor |
| `GET /v1/projects/portfolio/datasets/ledger` | `dataset`, current `policy` with its digest, `snapshots` and `next` |
| `GET /v1/projects/portfolio/datasets/ledger?snapshotId=vintage-2` | `dataset`, current `policy`, the selected `snapshot` and a null `decision` |
| `GET /v1/projects/portfolio/datasets/ledger?snapshotId=vintage-2&use=evaluation&output=aggregate_metrics` | The selected snapshot and a current use `decision` |

Pass a non-null `next` as `after` to page through dataset or snapshot IDs.
Each page has at most 50 IDs. Use `snapshotId` with both `use` and `output` to
evaluate one exact output. A permitted decision contains `boundary`,
`permittedOutput` and a `binding` with dataset, snapshot, schema and current
policy identities. A blocked decision contains `reason` and, when supplied
by the policy, `existingArtifactAction`. An evaluation is advisory. Run
admission and artifact retrieval check current rights in their own
transactions.

Snapshot metadata includes the source interval, availability cutoff, record
count, correction lineage, quality check IDs and status, and the historical
policy digest. The API omits record IDs, per-record timestamps, raw values,
quality annotations and raw content. On `participant_local`, a `raw_records`
request stays blocked even if the declared policy lists it. Current project
access controls visibility of metadata, including revoked vintages. Missing
resources and out-of-scope projects both return 404. Invalid query combinations
return 400. Responses use `Cache-Control: private, no-store`.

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
handoff's own `snapshotDigest`. The binding below relates the two. Event and availability
times follow the generator's simulated calendar. For ENG-28, `asOf` is
2027-01-01, which is after the admission date.

### Handoff ↔ platform snapshot binding (#87, #432)

One handoff is named by four digests. They are related by one explicit, verifiable function,
`generatedSnapshotBinding(snapshot, manifest)` (`packages/schemas/src/domain/generated-snapshots.ts`), which the API
and the financial tier (`ci/`) can both import. Values below are from the actual ENG-28 handoff (22,969 records):

| Identity | Defined by | ENG-28 |
|---|---|---|
| Records file sha256 (#432's `rowsSha256`) | the producer, over `snapshot-records.jsonl` | `0906214c676d8eba02427b40e7a3b0ad54c2e0188ab362ba0ab2e12fd45486c2` |
| Handoff content digest | the producer, canonical records without timing fields | `84723cf45f90065a8320aedf0fd649ce8e25bd7bbf72bc1e40ecbcd8c1441b9d` |
| Handoff snapshot digest | the producer: ids, version, record metadata, content digest | `5d0cce134b535db2f5392c1735f6d07def67627fa9f4f142d5b206fc6f0016a5` |
| Platform snapshot digest | `digest("dataset-snapshot", body)`, which also binds scope, provider and policy | project `research`: `9619ef59…`; project `research-replica`: `3d7ee137…` |

From the stored snapshot and the manifest alone, without the record content, the function checks the following. Each
failure throws `generated_binding_<reason>`.

- `platform_digest`: the platform digest is the digest of the stored body.
- `snapshot_identity`, `provider`: the body names the handoff's dataset and snapshot, and the generator as provider.
- `content_digest`: the body's content digest is the handoff's.
- `handoff_snapshot_digest`: the handoff snapshot digest recomputes from the body's record metadata and content digest.
- `provenance`: the body carries exactly the `generation-provenance` entry the manifest implies, which names the
  records file sha256.

It returns both identities and a `bindingDigest` over the pair (ENG-28 in `research`:
`e9bbc0bf4bd5cf1698692cc4cdb8bb5afab4b864aebc060a0c712e96d18b6e90`, identical after restore).

`resolveGeneratedSnapshotBinding(datasets, scope, manifest, use)` (`apps/api/src/generated-snapshots.ts`) resolves the
snapshot in one project, verifies the binding and adds the current `rights` for `training` or `evaluation`. A revoked
research policy leaves the identity relationship verified and reports `rights.status: "blocked"`. A project that never
admitted the snapshot gets `not_found`. The same handoff admitted in another project binds to that project's own platform digest.

For research admission (#432), a split over a generated population cites the platform digest. The study's declared
`rowsSha256` must equal `binding.handoff.recordsSha256`, and its `snapshotDigest` must equal
`binding.platform.snapshotDigest` for the project, with `rights.status` `permitted`.

The whole body, record metadata included, is stored in one
`domain_dataset_snapshots` row. The repository loads it in every transaction of
the organization. With the ENG-28 population (22,969 records, a 3.06 MB body),
a transaction rose from about 17 ms to 56 ms on the PostgreSQL 17 fixture.

`scripts/test-dataset-rights.sh` runs `tests/generated-snapshots.test.ts` live
and after `pg_dump`/restore. By default it uses a small handoff built in the
test with the same digest rules. With `TEST_GENERATED_HANDOFF_DIR` set to the
ENG-28 handoff directory, the same test admits the actual records. Both phases
also verify the binding:
- in the admitted project and in a second project;
- against a changed record re-handed-off with consistent digests (`generated_binding_content_digest`);
- against a tampered platform digest and a forged provenance entry;
- after the research policy is revoked.

## Python consumers (#85)

A Python worker that receives a run's `DatasetBinding` checks it with
`gefi_contracts.dataset_rights` (`services/contracts`) before it reads any
record. The module does not read the database or call the API. The caller
supplies the dataset, the policy version named in the snapshot, the current
policy and the snapshot body.

- `canonical` and `digest` reproduce domain canonical JSON v1. They refuse the
  same numbers as TypeScript.
- `parse_dataset`, `parse_data_policy` and `parse_snapshot_body` apply the zod
  shapes and refinements. Timestamps compare at `Date.parse` millisecond
  precision.
- `verify_binding` recomputes the snapshot, schema and admitted-policy digests.
- `verify_correction` checks one correction step.
- `admit_snapshot_for_use` returns the same decision as `admitUse`. Raised
  errors:
  - `not_found` for another scope;
  - `snapshot_binding_mismatch` for a current policy of another dataset or a
    version below the admitted one.
- `require_central_records_allowed` refuses participant-local records in a
  central worker. It also refuses any snapshot without a permitted decision.

`packages/schemas/src/domain/dataset-rights-python-parity.test.ts` generates
`services/contracts/tests/fixtures/dataset-rights-vectors.json` from the
TypeScript implementation. It fails when the committed file differs; rewrite
the file with `vitest run -u`. The Python suite checks the following against
those vectors:
- canonical JSON;
- 34 shape cases;
- the digests of three synthetic scenarios: a tenant dataset, a
  participant-local dataset, and the same identifiers in a second tenant;
- 1,350 `admitUse` decisions over every use, output, snapshot and policy stage.

A matching digest shows only that the metadata is consistent. It does not
show truthful records, representativeness or a lawful data right.

## Existing cash artifacts after rights lapse (#85)

Sometimes an authorized reader opens a cash run after one of its snapshots' current dataset policy has lapsed: revoked, expired, past retention, or not yet valid. The read is still refused with 403 `cash_use_not_authorized`. In addition, the API appends one row to `domain_dataset_artifact_handling` (migration 0030) for each lapsed policy version. The row names:
- the run and its receipt;
- the dataset and snapshot;
- the policy version and digest;
- the policy's own `existingArtifactAction`;
- the reason.

The refusal body returns those rows as `artifactHandling`. A later successful read of the run returns them too.

This covers the run read, its artifact, historical retrieval, explanations and reviews in `apps/api/src/cash-runs.ts`:
- **Second transaction:** the refused read rolls back, so the rows are written in a second transaction under the same tenant lock. That transaction re-checks the reader's grants and the lapse.
- **Once only:** a run, dataset and policy digest get at most one row. Repeated or concurrent reads add nothing.
- **Not recorded:** the cash run list skips refused runs without recording anything. The generic `/v1/projects/:projectId/receipts/:receiptId/artifact` route refuses but does not record.
- **Database guarantees:** the database makes rows append-only and unique, ties each row to the run's own receipt, and requires the action to equal the recorded policy version's `existingArtifactAction`.

A row records that the action is due. It does not show that bytes were quarantined, deleted or reviewed. Carrying out the action stays an operator decision.

`packages/db/tests/cash-runs.test.ts` covers `quarantine` (revocation) and `require_review` (an expired successor version):
- concurrent and repeated reads;
- a scoped read-only reviewer;
- database refusals of an update, a delete, a duplicate, another run's row and a mismatched action;
- the restored database after a container restart and `pg_restore`, which returns the same rows and adds none.

Valuation-run dataset binding (#736) and the client (#814) are separate.

## Source-terms register and snapshot source binding (#1252)

`platform/data-sources/` holds one register entry per source: kind, terms
(URL or agreement reference, version, date, and the terms-text SHA-256 or why
it is missing), permitted uses and outputs, redistribution flag, legal-review
status and reference, the owner decision it cites, and a withdrawal time. See
its README for the current entries. No entry records a legal review, and #1257
is unanswered, so the committed ECB, USDA and NOAA records permit nothing.

`snapshot(body, source)` takes the source binding with the body:
`{ sourceId, termsVersion, retrieval: { retrievedAt, retrievedBy, locator, sha256 } }`.
It is recorded in `domain_dataset_snapshot_sources` (migration `0033`,
append-only), keyed to the snapshot. `SnapshotBody`, `DOMAIN_VERSION` and
every snapshot digest are unchanged.

Refusals, each before anything is written:

| Code | When |
|---|---|
| `dataset_source_unregistered` | no binding, or a source id the register does not list |
| `dataset_retrieval_required` | no valid retrieval record (time, actor, locator, byte SHA-256), or one dated after admission |
| `dataset_source_withdrawn` | the entry has a `withdrawnAt` at or before now, or the binding names a terms version other than the entry's current one |
| `dataset_policy_exceeds_source` | the dataset's current policy permits a use or output the entry does not, or redistribution (`marketplace_redistribution`, `raw_records`) the entry does not allow |

`resolveSource(scope, snapshotId)` and the snapshot metadata in `describe`
return the binding, or `{ status: "source_not_recorded" }` for snapshots
admitted before this change. Existing snapshots are not rebound.

**Lapsed terms.** Withdrawing an entry, or changing its terms version, refuses
new snapshots from it. For existing ones, the operator lists the datasets and
current policies bound to the source:

```bash
DATABASE_URL=... node --import tsx apps/api/scripts/data-source-lapse.mts <tenant-uuid> <source-id>
```

The listing is read-only. Revoking each listed policy (a new version with
`revoked: true`) makes the next read of each affected cash run record that
version's `existingArtifactAction` as due (#1050, above). Carrying out the
action stays an operator step; #1253 carries out `delete`. #1050 does not
record valuation runs, and this adds no second action.

## Corrections and what leaves the participant environment (#85 criteria 2 and 4)

**Corrections.** A correction is a new snapshot with `parentSnapshotId` and
`correctionReason`, a later `asOf`, and its own source binding and retrieval
record. The parent snapshot, its digest, its historical policy digest and its
source binding are unchanged and still readable (tested in
`tests/dataset-rights.test.ts`, "binds a correction to its own retrieval").
A correction with no binding is refused like any new snapshot.

**What GeFi stores per snapshot** (PostgreSQL, tenant-scoped):
- the snapshot body: dataset, provider, `contentDigest`, schema and policy
  digests, `asOf`, interval, quality check IDs, status and limitation text,
  and the correction parent and reason;
- per record: its ID, `eventTime`, `availableAt` and `vintageId`. Record
  values are not stored; `contentDigest` commits to them;
- the source binding: source ID, terms version, retrieval time, retrieving
  actor, locator and the SHA-256 of the retrieved bytes.

**What the provider metadata API returns** to a `datasets:read` caller:
- snapshot ID and digest;
- schema and policy digests, `asOf`, interval and record count;
- correction lineage;
- quality check IDs and status;
- source ID, terms version, retrieval time and retrieved-byte SHA-256.

It omits record IDs, per-record timestamps, quality limitation text, the
locator and the retrieving actor.

**What a run records:** each bound snapshot's `DatasetBinding` (dataset,
snapshot, snapshot digest, schema digest, policy digest) in its manifest.

**What stays with the participant:** record values, raw content and any
witness. A `raw_records` output on a `participant_local` dataset is refused
whatever the policy lists. Nothing here makes a commitment evidence that the
records are true, representative or lawfully held.

This is a repository description. The provider UI that shows it is S13's,
and #85 criterion 4 stays open until that UI exists.

## An institution's own datasets

`/data/setup` and these routes let an institution set up datasets for files about its own business. Their provider is always `own-data`, and the source is `tenant-supplied`. An operator still sets up the datasets of any other provider.

| Step | Route | Who |
|---|---|---|
| Read | `GET /v1/projects/:projectId/dataset-setup` | `datasets:read` |
| Say who may send files, or stop them | `POST …/dataset-setup/senders` | an owner or admin with a current grant on the project |
| Create a dataset with its first terms | `POST …/dataset-setup/datasets` | a named sender with `datasets:write` |
| Change the terms | `POST …/dataset-setup/datasets/:datasetId/terms` | a named sender with `datasets:write` |
| End the permission | the same route with `terms: null` | a named sender, or an owner or admin with a grant on the project |
| Ask what may be done with a file | `GET …/dataset-setup/datasets/:datasetId/uses` | `datasets:read` |

Being named as a sender adds to `datasets:write` and never replaces it. When a change of access takes `datasets:write` away, being named ends too, and does not come back with the access (`docs/canonical-authorization.md`). Terms wider than the source register allows are refused before anything is stored. They last at most five years.

A result names the exact version of the terms it was made under. Any new version, also a longer expiry, withholds the results made under the earlier one. The page says so before the change.

### What may be done with a file

For each accepted file the page says whether the terms allow four things now, and what stops the rest (`dataset-uses.ts`).

| Purpose | Decisions it asks for |
|---|---|
| Calculate and show results in the project | `derived_artifact` / `derived_artifact` |
| Test models and show totals | `evaluation` / `aggregate_metrics` |
| Send figures to someone else, in a report copy or a funder's file | the first one, and `marketplace_redistribution` / `aggregate_metrics` |
| Give it to an AI service | none. No term names this use and no service is approved, so the answer is always no |

- The calculation, the report copy and the funder's file ask the same function. `withheld-figures.test.ts` compares the answer with real attempts while the terms are in force and after they were withdrawn.
- The answer names the terms version, the time and the reason. If the source itself excludes a use, it says that new terms would not help.
- It is about the data only. A model, a review or a role can still stop somebody. Asking records nothing.
- Figures for someone outside are covered as a whole. The terms cannot name a recipient, a territory or a kind of total. `source-permissions.ts` has rules for those, and no route uses them.
