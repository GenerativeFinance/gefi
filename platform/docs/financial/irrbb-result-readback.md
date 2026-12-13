# Reading back a retained IRRBB result (#194)

`apps/api/src/model-results/irrbb-readback.ts` reads one retained, authorized `irrbb-1_0_0` valuation
result. That is a run from the valuation entry point added in `irrbb-authorized-attempts.md`. The
reader follows the ECL reader (`ecl-readback.md`). It takes three server-composed ports bound to the
existing authorized `evidence.get`, `runs.run` and `evidence.retrieveArtifact`. Those ports enforce
current membership and project grants on every call. The reader grants, admits and activates nothing.

`readIrrbbResult(ports, { scope, resultId, modelVersionId: "irrbb-1_0_0" })` checks:

- **Lineage and model:**
  - the result has passed;
  - the run, attempt, manifest and receipt identities match in the selected project;
  - the definition, version and engine digest are those of `irrbb-1.0.0.json`;
  - the declaration's bytes are the manifest `configuration`;
  - the source revision, environment and configuration digest agree.
- **Bytes:** the size, SHA-256 and media type of the `valuation_result` receipt, and its envelope
  ids.
- **Output:** the declared output schema, computed branch only.
  - `configurationSha256` is the SHA-256 of the manifest's exact input.
  - The currency, minor digits, NII treatment and NII measure match that input.
- **Curve:** results are `base`, then each declared shock in order.
  - Each shocked curve is the manifest's `baseCurvePpm` plus 100 × bps per tenor (parallel or tenor),
    floored at `floorPpm` for non-base shocks.
  - A reordered, altered or missing curve is refused.
- **EVE and NII, reconciled independently:** for each shock:
  - the measure's exact ratio equals the sum of its instrument rows;
  - the posted minor amount is the half-even rounding of that ratio;
  - the delta is the half-even rounding of the exact difference from base.
  - Behavioural sensitivity deltas equal those deltas, and base contractual deltas are zero.
- **Repricing gap:** buckets are the declared `gapBucketsPeriods` plus an open bucket. Each gap is
  assets minus liabilities, and the cumulative gap is the running total.
- **Access after the byte read:** the result is re-read through the authorized port.

The result returns `eve`, `nii` and `repricingGap` as separate sections. Each carries only its own
measure, and nothing is added across them. `unevaluated` records that the supervisory outlier test
and the behavioural assumptions are not evaluated.

| Refusal | Cause |
|---|---|
| `irrbb_model_identity` | Another engine, definition or version |
| `irrbb_configuration_mismatch` | Output from another input or treatment, including another case's output |
| `irrbb_curve_binding` | A shocked curve or shock order that does not follow from the manifest |
| `irrbb_eve_reconciliation`, `irrbb_nii_reconciliation` | A posted amount, delta or instrument sum that does not reconcile |
| `irrbb_sensitivity_reconciliation`, `irrbb_gap_reconciliation` | Sensitivity or gap rows that do not reconcile |
| `irrbb_output_schema` | Not the declared computed output |

## Evidence

- **`apps/api/src/model-results/irrbb-readback.test.ts`** runs in pull-request CI.
  - It reads every computed frozen reference case.
  - It refuses tampered curve, order, EVE, NII, sensitivity, gap, treatment, configuration and
    version fields, and refuses another case's output.
  - It refuses another engine and a reader without `evidence:read`.
- **`packages/db/tests/irrbb-runs.test.ts`**, run with `bash scripts/test-irrbb-runs.sh`, uses the
  reader in its restart phase.
  - All three retained attempts read back through the restarted authorized stores, each with its own
    receipt, curve and bytes.
  - The admitted curve's EVE, NII and gap equal the frozen observation.
  - The retry agrees, and the steeper curve stays its own result.
  - Removing `evidence:read` refuses the next read.

## Not established here

- ALM policy, behavioural assumptions and supervisory outlier tests.
- `irrbb-gap-ledger-1.0.0` (#750), which has no admitted evidence and is not dispatched.
- A web view (Session 04) and hosted acceptance.
