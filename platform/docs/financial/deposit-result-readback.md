# GF-M83 retained deposit results (#195)

Refs #195. This covers retrieval of retained GF-M83 outputs by an authorized
project. It is not GF-M83's registered experiment, a calibrated forecast or a
registry activation. The `deposit-behavior-1.0.0` and
`deposit-retention-grouped-1.0.0` producers, declarations and frozen studies are
unchanged.

## Two versions, two targets

GF-M83 has two declared versions under one model definition:

| Version id | Target | Money |
|---|---|---|
| `deposit-retention-grouped-1_0_0` | Account-count retention by cohort and segment (`account_count_retention_not_balance_runoff`) | none |
| `deposit-behavior-1_0_0` | Rate pass-through, retention and balances (`balance_and_rate_forecast`) | `currency`, minor units |

A retained result is read only as the version its manifest binds. A cohort is
never presented as a balance forecast, and a balance forecast never as a cohort.

## Reader

`apps/api/src/model-results/deposit-readback.ts` follows the ECL reader
(`ecl-readback.md`). It takes three server-composed ports bound to the existing
authorized `evidence.get`, `runs.run` and `runs.retrieve`, which enforce current
membership and project grants on every call. It does not admit, grant or activate
anything.

`readDepositResult(ports, { scope, resultId, modelVersionId, cohortId? })` checks:

- **Result:** passed computation; result, run, attempt, receipt and manifest
  identities and lineage in the selected project.
- **Model:** model definition, selected version and producer engine digest from
  the declaration; the declaration's bytes as the manifest `configuration`.
- **Provenance:** source revision, environment, configuration digest and dataset
  snapshots agree with the manifest.
- **Bytes:** size, SHA-256 and media type of the single
  `deposit-model-output` receipt.
- **Output:** the bytes' `modelVersion` is the selected version's. Their
  `configurationSha256` is the SHA-256 of the manifest's exact input. The cutoff,
  segments and cohort/source ids (retention) or currency and minor digits
  (balances) match that input. Retention output that carries `currency` or
  `minorDigits` is refused.
- **Selected cohort:** when the caller names `cohortId`, the retained output
  must be that cohort. A balance forecast has no cohort, so naming one is refused.
- **Access after the byte read:** the result is re-read through the authorized
  port.

| Refusal | Cause |
|---|---|
| `deposit_model_identity` | The result's manifest binds the other version or another engine |
| `deposit_output_version` | Digest-valid bytes are the other version's output |
| `deposit_configuration_mismatch` | Bytes from another input, for example another cohort or cutoff |
| `deposit_cohort_selection` | The result is another cohort than the one selected, or a cohort was named for a balance forecast |
| `deposit_retention_carries_money` | A retention output carries currency fields |
| `deposit_receipt_identity`, `deposit_artifact_identity` | Receipt or bytes do not belong to the result's attempt |

The shared run store accepts any permitted bytes whose digest the receipt names.
It does not know a producer's output format. This reader is what refuses a
digest-valid cohort output filed under a balance-forecast run.

## Evidence

- `apps/api/src/model-results/deposit-readback.test.ts` runs in pull-request
  CI. Both producers execute now; the shared in-memory manifest and evidence
  stores hold the results.
- `packages/db/tests/deposit-retention-evidence.test.ts`, run with
  `bash scripts/test-deposit-evidence.sh` on PostgreSQL 17, covers:
  1. two cohorts and one balance forecast produced from pinned code, then
     admitted through the durable run-manifest and evidence stores;
  2. every connection closed and the API recomposed;
  3. through the authenticated routes:
     - run, result, receipt and the exact artifact bytes (`X-Content-SHA256`);
     - the manifest input reproduces those bytes;
     - each result is readable only as its own version;
     - the crossed upload is refused;
     - another project gets 404;
     - grant removal gives 404 and the reader refuses;
     - restoring the grant returns the same bytes;
     - membership removal stops access.
- `packages/db/tests/deposit-readback-restart.test.ts` runs in the same script
  after `docker restart` of the PostgreSQL server, in a fresh process. The first
  phase hands it the retained identities. It checks:
  - `pg_postmaster_start_time()` changed, so the server really restarted;
  - the membership removal from before the restart still holds. Restoring the
    membership alone is not enough, because removing it cascaded to the grants;
  - each of cohort A, cohort B and the balance forecast returns exactly its
    retained run, attempt, manifest, receipt, artifact digest, version and cohort;
  - a mismatched cohort or version selection is refused, and so is the crossed upload;
  - an unknown result id, a run or receipt id given as a result id, another
    project, another tenant and another subject all resolve to nothing;
  - revoking the grant after the restart stops the next read; restoring it
    returns the same receipt.

  It is not in `ci/run.py`, like the GF-M92 sibling test, because that
  harness belongs to Session 02.

## Restore target per phase (S09, 15 Dec 2026)

`scripts/test-deposit-evidence.sh` sets `TEST_DEPOSIT_EXPECTED_DATABASE` for each
reader phase: `gefi_deposit_evidence_test` for the restart phase and
`gefi_deposit_evidence_restored_test` for the restored phase. Before any other
check, the reader case asserts that `current_database()` equals that name, that
the handoff's origin is `gefi_deposit_evidence_test`, and that the restored phase
does not read the origin. A missing or unknown value fails the case. A restored
phase aimed at the origin database now fails with
`{ phase: gefi_deposit_evidence_restored_test, read: gefi_deposit_evidence_test }`.
Before this change it failed only because the restart phase had already restored
the membership (`promise resolved ... instead of rejecting`). The case titles are
unchanged, so `POSTGRES_LIVE_CASES` in `ci/run.py` needs no edit.

The vitest report still names the database only through the asserting case, not
in its title or a receipt. Showing it there needs a CI-owner change to
`POSTGRES_LIVE_CASES`.

Model-side checks added in `services/quant-engine/tests/test_deposit_behavior_decay_runoff.py`
(standard library, exact `Fraction` recomputation written apart from the producer):
- retention decay: Kaplan-Meier survival, with the migration-as-exit curve never above it;
- balance runoff: an exited account carries zero balance, and the change from the
  reference date to the cutoff decomposes exactly into exited and open accounts;
- rate-scenario boundaries: rising, falling, round-trip and flat regimes; 2 versus
  3 rate changes; the cutoff day is included and the next day excluded.

`deposit-behavior-1.0.0`, its declaration and the registered results are unchanged.
The pre-opening snapshot finding from the 13 Dec research still needs an owner
decision on a new version.

## Remaining for #195

Permitted institutional cohorts, empirical validation, an authorized execution
dispatcher for these producers and workspace presentation are still open. This
change records no forecast accuracy.
